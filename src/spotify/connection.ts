import { useCallback, useEffect, useRef, useState } from 'react';
import { AppState, Platform } from 'react-native';
import { AppRemote, Player } from '@wwdrew/expo-spotify-sdk';
import { PlayerState } from '../helpers/types';
import { isAudioPlaying, isAudioActivityAvailable } from '../../modules/expo-audio-activity';
import { codeOf, describeTokenError, messageOf } from './errors';
import { mapSdkPlayerState } from './player';
import { spotifyRemote } from './remote';

// The connection to the Spotify app on the phone (the App Remote): connecting
// when a session starts, noticing drops, reconnecting, and passing on the
// player state while connected. Owns no tokens (it asks the session for one)
// and sends no playback commands (that is the player facade).

interface ConnectionOptions {
    /** The session's access token, or null while there is none. */
    accessToken: string | null;
    /** An access token that is not about to expire. */
    getAccessToken: () => Promise<string>;
    /** Whether a failed connect should be shown to the user: only when they asked to connect. */
    shouldReportConnectError: () => boolean;
    reportConnectionError: (message: string) => void;
    /** For a reconnect that could not get a token: there is nothing to reconnect with. */
    reportTokenError: (message: string) => void;
    clearError: () => void;
}

/** `woken`: the music was started, as there is no other way to wake Spotify. */
export type ReconnectOutcome = 'connected' | 'woken' | 'failed';

export interface SpotifyConnection {
    remoteConnected: boolean;
    playerState?: PlayerState;
    /**
     * Reconnects on the user's request. A Spotify that is asleep is woken,
     * which starts the music. A failure has been reported. While one is under
     * way, another press waits for that one.
     */
    reconnect: () => Promise<ReconnectOutcome>;
    disconnectRemote: () => Promise<void>;
}

export function useSpotifyConnection(options: ConnectionOptions): SpotifyConnection {
    const {
        accessToken,
        getAccessToken,
        shouldReportConnectError,
        reportConnectionError,
        reportTokenError,
        clearError,
    } = options;
    const [remoteConnected, setRemoteConnected] = useState(() => AppRemote.isConnected());
    const [playerState, setPlayerState] = useState<PlayerState>();
    const hasToken = accessToken !== null;
    const tokenRef = useRef<string | null>(accessToken);

    useEffect(() => {
        tokenRef.current = accessToken;
    }, [accessToken]);

    // Connect when a session gets its token: after signing in, and after the
    // stored session is restored at launch.
    useEffect(() => {
        if (!hasToken) return;
        getAccessToken()
            .then(token => spotifyRemote.connect(token))
            .catch((err) => {
                // Only surface connection errors when the user actively asked to connect.
                // Silent background reconnects (e.g. on app reload while Spotify isn't
                // playing) fail expectedly and must not spam alerts.
                if (shouldReportConnectError()) {
                    reportConnectionError(messageOf(err) || "Failed to connect to Spotify app");
                }
            });
    }, [hasToken, getAccessToken, shouldReportConnectError, reportConnectionError]);

    useEffect(() => {
        const stateSub = AppRemote.addListener("connectionStateChange", ({state}) => {
            const connected = state === "connected";
            setRemoteConnected(connected);
            if (!connected) {
                // The player state belongs to the connection: gone with it.
                setPlayerState(undefined);
            }
        });
        const errSub = AppRemote.addListener("connectionError", ({code, message}) => {
            // App Remote emits this on every transient drop — the expected
            // ~30s post-pause teardown, and the initial connect() failure that
            // playUri recovers from via authorizeAndPlay. Surfacing a modal here
            // spams "Spotify isn't connected" even while playback is fine. We do
            // NOT alert from this ambient listener; a connection failure that
            // blocks a user action is reported by that action (playUri/reconnect).
            console.log('AppRemote connectionError', code, message);
        });
        return () => {
            stateSub.remove();
            errSub.remove();
        };
    }, []);

    useEffect(() => {
        if (!remoteConnected) return;
        let mounted = true;
        Player.getPlayerState().then(
            (s) => { if (mounted) setPlayerState(mapSdkPlayerState(s)); },
            () => {},
        );
        const sub = Player.addListener("playerStateChange", (s) => {
            setPlayerState(mapSdkPlayerState(s));
        });
        return () => {
            mounted = false;
            sub.remove();
        };
    }, [remoteConnected]);

    useEffect(() => {
        return () => {
            spotifyRemote.disconnect().catch(() => {});
        };
    }, []);

    // User-initiated recovery from a CONNECTION_FAILED: wake Spotify and
    // reconnect. authorizeAndPlay revives a suspended Spotify in one step.
    const startReconnect = useCallback(async (): Promise<ReconnectOutcome> => {
        let token: string;
        try {
            // Also the moment a session that started offline gets its token,
            // when the network is back.
            token = await getAccessToken();
        } catch (err) {
            // The user pressed a button, so say why nothing happened. The one
            // case with nothing to say is no session at all: the sign-in
            // screen covers that.
            if (codeOf(err) !== 'NOT_SIGNED_IN') {
                reportTokenError(describeTokenError(err));
            }
            return 'failed';
        }
        clearError();
        if (Platform.OS === 'ios') {
            try {
                // When Spotify is awake this does: it is not opened, and no
                // music is started. When it is asleep this fails at once.
                await spotifyRemote.connect(token);
                return 'connected';
            } catch (err) {
                console.log('could not reach Spotify, waking it', err);
            }
        }
        try {
            await spotifyRemote.authorizeAndPlay(token);
            return 'woken';
        } catch (err) {
            reportConnectionError(messageOf(err) || "Failed to reconnect to Spotify");
            return 'failed';
        }
    }, [getAccessToken, clearError, reportConnectionError, reportTokenError]);

    const reconnecting = useRef<Promise<ReconnectOutcome> | null>(null);
    const reconnect = useCallback(() => {
        reconnecting.current ??= startReconnect().finally(() => {
            reconnecting.current = null;
        });
        return reconnecting.current;
    }, [startReconnect]);

    const disconnectRemote = useCallback(async () => {
        try { await spotifyRemote.disconnect(); } catch {}
    }, []);

    // Silent reconnect when Tempofy returns to the foreground. Common flow:
    // user opens Spotify, starts playing, switches back here — connect() then
    // succeeds against a now-running Spotify. No playback started, no alert on
    // failure (the user can still trigger reconnect() explicitly). Asking the
    // session for the token also replaces one that expired while the app was
    // in the background, where the refresh timer does not run.
    useEffect(() => {
        const sub = AppState.addEventListener("change", (state) => {
            if (state !== "active") return;
            if (!tokenRef.current || AppRemote.isConnected()) return;
            getAccessToken()
                .then(token => spotifyRemote.connect(token))
                .catch(() => {});
        });
        return () => sub.remove();
    }, [getAccessToken]);

    // Playback-gated auto-reconnect (native flag, no Web API). While
    // authenticated, foreground, and disconnected, poll isAudioPlaying() — a
    // free, synchronous native read (AVAudioSession.isOtherAudioPlaying /
    // AudioManager.isMusicActive) — every 2s. While paused this is silent and
    // costs nothing (no network, no Web API spam). When audio is playing (e.g.
    // the user resumed via a Bluetooth remote, which Tempofy never sees
    // otherwise) we run the wake path (authorizeAndPlay, same as the Settings
    // button) to reattach.
    //
    // Gating on playback means a deliberate pause is never auto-resumed. The
    // 2-consecutive-read debounce avoids triggering on the brief silent gap
    // between tracks. The native flag is not Spotify-specific (any audio reads
    // true), which is acceptable here since Tempofy users only play Spotify.
    //
    // No-op until the native module ships in a dev build: isAudioActivityAvailable
    // is false on older binaries, so the effect returns immediately and nothing
    // polls or reconnects automatically (the manual reconnect button still works).
    useEffect(() => {
        if (!hasToken || remoteConnected || !isAudioActivityAvailable) return;
        let attempting = false;
        let playingStreak = 0;
        const POLL_INTERVAL_MS = 2000;
        const REQUIRED_STREAK = 2;
        const tick = async () => {
            if (attempting) return;
            const currentToken = tokenRef.current;
            if (!currentToken || AppState.currentState !== "active" || AppRemote.isConnected()) {
                return;
            }
            // On iOS this opens the Spotify app. When that did not help, only
            // the user's own press opens it again.
            if (spotifyRemote.hasFailedToWake()) return;
            playingStreak = isAudioPlaying() ? playingStreak + 1 : 0;
            if (playingStreak < REQUIRED_STREAK) return;
            attempting = true;
            try {
                await spotifyRemote.authorizeAndPlay(currentToken);
            } catch {
                // Wake failed — try again on a later tick.
            } finally {
                attempting = false;
                playingStreak = 0;
            }
        };
        const interval = setInterval(tick, POLL_INTERVAL_MS);
        return () => clearInterval(interval);
    }, [hasToken, remoteConnected]);

    return {
        remoteConnected,
        playerState: remoteConnected ? playerState : undefined,
        reconnect,
        disconnectRemote,
    };
}
