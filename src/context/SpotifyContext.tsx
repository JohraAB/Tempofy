import React, { createContext, useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Images, Player, SpotifyURI } from '@wwdrew/expo-spotify-sdk';
import { Platform } from 'react-native';
import AsyncStorage from '@react-native-async-storage/async-storage';
import SpotifyWebApi from 'spotify-web-api-node';
import { PlayerState, PlaybackControls } from '../helpers/types';
import {
    REFRESH_TOKEN_STORAGE_KEY,
    SPOTIFY_SCOPES,
    SPOTIFY_TOKEN_REFRESH_URL,
    SPOTIFY_TOKEN_SWAP_URL,
    SWITCH_ACCOUNT_STORAGE_KEY,
} from '../spotify/config';
import { ReconnectOutcome, useSpotifyConnection } from '../spotify/connection';
import { describeAuthError, describeRemoteRefusal, describeTokenError } from '../spotify/errors';
import { platformAuth } from '../spotify/platformAuth';
import { createPlayerFacade } from '../spotify/player';
import { spotifyRemote } from '../spotify/remote';
import { SpotifySessionManager } from '../spotify/session';
import { useSpotifySession } from '../spotify/useSpotifySession';
import { SpotifyDataApi, createSpotifyDataApi } from '../spotify/webApi';

// Spotify, in three parts with one owner each (all under src/spotify):
//
//   session     signing in and out, the stored refresh token, a fresh access
//               token, the user's profile and Premium flag
//               (session.ts, useSpotifySession.ts)
//   connection  the link to the Spotify app on the phone: connect, reconnect,
//               the player state while connected (connection.ts)
//   player      the playback commands, each with its way back to a suspended
//               Spotify (player.ts)
//
// This file wires them together and hands them to the screens as one context.

const spotifyWebApi = new SpotifyWebApi();

const sessionManager = new SpotifySessionManager({
    auth: platformAuth,
    storage: AsyncStorage,
    clock: {
        now: () => Date.now(),
        setTimeout: (callback, ms) => setTimeout(callback, ms),
        clearTimeout: (handle) => clearTimeout(handle as ReturnType<typeof setTimeout>),
    },
    config: {
        scopes: SPOTIFY_SCOPES,
        tokenSwapURL: SPOTIFY_TOKEN_SWAP_URL,
        tokenRefreshURL: SPOTIFY_TOKEN_REFRESH_URL,
        refreshTokenStorageKey: REFRESH_TOKEN_STORAGE_KEY,
        switchAccountStorageKey: SWITCH_ACCOUNT_STORAGE_KEY,
    },
});

const getAccessToken = () => sessionManager.getAccessToken();

const dataApi = createSpotifyDataApi(spotifyWebApi, sessionManager);

const playerFacade = createPlayerFacade({
    player: Player,
    remote: spotifyRemote,
    toUri: SpotifyURI.from,
    getAccessToken,
});

/** The cover of a track that Tempofy did not start, as a file on the phone. The Spotify app has to be connected. */
const loadCover = async (imageIdentifier: string): Promise<string> => (await Images.load({ imageIdentifier }, 'medium')).uri;

interface AuthOptions {
    showDialog?: boolean;
}

/** How a sign-in ended. A failure has also been reported through `error`. */
export type AuthOutcome = 'signedIn' | 'cancelled' | 'failed';

export type ErrorKind = "connection" | "auth" | "generic";

type Props = {
  children: React.ReactNode;
}

interface SpotifyContextValue {
    authenticate: (options?: AuthOptions) => Promise<AuthOutcome>;
    // True while Spotify's sign-in is open; false again however it ends.
    authenticating: boolean;
    // Gives up a sign-in that is still open.
    cancelAuthenticate: () => void;
    remote: PlaybackControls;
    isConnected: boolean;
    // True at launch, until it is known whether the user is still signed in.
    restoring: boolean;
    remoteConnected: boolean;
    userPressedConnected: boolean;
    setUserPressedConnected: (value: boolean) => void;
    error?: string;
    errorKind?: ErrorKind;
    clearError: () => void;
    /** The screens use the one of NowPlayingContext, which keeps the music as it was. */
    reconnect: () => Promise<ReconnectOutcome>;
    /** Tells the user that Spotify could not be reached when they asked for it, and what to do. */
    reportUnreachable: (failure: { message: string; offline?: boolean }) => void;
    disconnect: () => Promise<void>;
    playerState?: PlayerState;
    loadCover?: (imageIdentifier: string) => Promise<string>;
    api: SpotifyDataApi;
    user: SpotifyApi.UserObjectPrivate;
    // undefined = not yet known (profile pending).
    isPremium?: boolean;
}

const noopControls: PlaybackControls = {
    playUri: async () => undefined,
    pause: async () => undefined,
    resume: async () => undefined,
    skipToNext: async () => undefined,
    skipToPrevious: async () => undefined,
    seek: async () => undefined,
    getPlayerState: async () => undefined,
    queue: async () => undefined,
};

const defaultValue: SpotifyContextValue = {
    authenticate: async () => 'failed',
    authenticating: false,
    cancelAuthenticate: () => {},
    remote: noopControls,
    isConnected: false,
    restoring: false,
    remoteConnected: false,
    userPressedConnected: false,
    setUserPressedConnected: () => {},
    clearError: () => {},
    reconnect: async () => 'failed',
    reportUnreachable: () => {},
    disconnect: async () => {},
    api: dataApi,
    user: {} as SpotifyApi.UserObjectPrivate,
}

export const AppContext = createContext(defaultValue);

export const AppContextProvider = (props: Props) => {
    const [userPressedConnected, setUserPressedConnected] = useState(false);
    const [error, setError] = useState<{ message: string; kind: ErrorKind } | undefined>();
    const userPressedConnectedRef = useRef(false);

    useEffect(() => {
        userPressedConnectedRef.current = userPressedConnected;
    }, [userPressedConnected]);

    const clearError = useCallback(() => setError(undefined), []);
    const reportGenericError = useCallback((message: string) => setError({ message, kind: "generic" }), []);
    const reportConnectionError = useCallback((message: string) => {
        const refusal = Platform.OS === 'android' ? describeRemoteRefusal(message) : undefined;
        setError(refusal ? { message: refusal, kind: "generic" } : { message, kind: "connection" });
    }, []);
    const reportUnreachable = useCallback(({ message, offline }: { message: string; offline?: boolean }) => {
        if (offline) {
            reportGenericError(describeTokenError({ code: 'NETWORK_ERROR' }));
        } else {
            reportConnectionError(message);
        }
    }, [reportConnectionError, reportGenericError]);
    const shouldReportConnectError = useCallback(() => userPressedConnectedRef.current, []);

    const session = useSpotifySession({
        manager: sessionManager,
        api: dataApi,
        onProfileError: reportGenericError,
    });

    const connection = useSpotifyConnection({
        accessToken: session.accessToken,
        getAccessToken,
        shouldReportConnectError,
        reportConnectionError,
        reportTokenError: reportGenericError,
        clearError,
    });

    // The Web API client holds the token it was last given. Take it away when
    // the session ends, whoever ended it.
    useEffect(() => sessionManager.subscribe(() => {
        if (sessionManager.getSnapshot().status !== 'signedIn') {
            spotifyWebApi.resetAccessToken();
        }
    }), []);

    const { signIn, signOut } = session;
    const { disconnectRemote } = connection;

    const authenticate = useCallback(async (options?: AuthOptions): Promise<AuthOutcome> => {
        setError(undefined);
        const result = await signIn(options);
        if (result.outcome === 'failed') {
            setError({ message: describeAuthError(result.error), kind: "auth" });
        }
        return result.outcome;
    }, [signIn]);

    // Log out: tear down the App Remote connection and end the session. The
    // playback engine, with its queue, is reset when isConnected turns false
    // (NowPlayingContext). The sign-in screen is then shown, and because
    // the session remembers the sign-out, the next sign-in shows Spotify's
    // account dialog so another account can be chosen.
    const disconnect = useCallback(async () => {
        await disconnectRemote();
        await signOut();
        setError(undefined);
        setUserPressedConnected(true);
    }, [disconnectRemote, signOut]);

    const value = useMemo<SpotifyContextValue>(() => ({
        authenticate,
        authenticating: session.authenticating,
        cancelAuthenticate: session.cancelSignIn,
        remote: playerFacade,
        isConnected: session.isConnected,
        restoring: session.restoring,
        remoteConnected: connection.remoteConnected,
        userPressedConnected,
        setUserPressedConnected,
        playerState: connection.playerState,
        loadCover,
        error: error?.message,
        errorKind: error?.kind,
        clearError,
        reconnect: connection.reconnect,
        reportUnreachable,
        disconnect,
        api: dataApi,
        user: session.user,
        isPremium: session.isPremium,
    }), [
        authenticate,
        session.authenticating,
        session.cancelSignIn,
        session.isConnected,
        session.restoring,
        session.user,
        session.isPremium,
        connection.remoteConnected,
        connection.playerState,
        connection.reconnect,
        reportUnreachable,
        userPressedConnected,
        error,
        clearError,
        disconnect,
    ]);

    return (
        <AppContext.Provider value={value}>
            {props.children}
        </AppContext.Provider>
    );
};
