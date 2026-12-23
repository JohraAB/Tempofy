import { useCallback, useEffect, useRef, useState, useSyncExternalStore } from 'react';
import { AppState } from 'react-native';
import { messageOf } from './errors';
import { SignInOptions, SignInResult, SpotifySessionManager } from './session';
import { SpotifyDataApi } from './webApi';

// The session as React sees it: the manager's state, plus the two things that
// follow from being signed in, the user's profile and whether they have Premium.

const NO_USER = {} as SpotifyApi.UserObjectPrivate;

interface SessionOptions {
    manager: SpotifySessionManager;
    api: Pick<SpotifyDataApi, 'getMe'>;
    onProfileError: (message: string) => void;
}

export interface SpotifySessionState {
    /** There is a session. Stays true while a token is refreshed, and when the app started offline. */
    isConnected: boolean;
    /** The current access token, or null while there is none. */
    accessToken: string | null;
    /** True while Spotify's sign-in is open. */
    authenticating: boolean;
    user: SpotifyApi.UserObjectPrivate;
    // Spotify's App Remote only permits on-demand playback for Premium accounts
    // ("A Spotify Premium account is required to play a single track uri"). Free
    // users authenticate fine but Player.play(uri) silently no-ops. Derived from
    // the profile's `product` field. undefined = not yet known (profile pending).
    isPremium?: boolean;
    signIn: (options?: SignInOptions) => Promise<SignInResult>;
    signOut: () => Promise<void>;
}

export function useSpotifySession({ manager, api, onProfileError }: SessionOptions): SpotifySessionState {
    const snapshot = useSyncExternalStore(manager.subscribe, manager.getSnapshot);
    const [user, setUser] = useState<SpotifyApi.UserObjectPrivate>(NO_USER);
    const [isPremium, setIsPremium] = useState<boolean | undefined>(undefined);
    const [authenticating, setAuthenticating] = useState(false);
    // Goes up when the profile should be asked for again.
    const [profileAttempt, setProfileAttempt] = useState(0);
    const profileLoadedRef = useRef(false);
    const isConnected = snapshot.status === 'signedIn';
    const hasToken = snapshot.accessToken !== null;

    useEffect(() => {
        manager.restore();
    }, [manager]);

    // The profile belongs to the session: gone when the session is.
    useEffect(() => manager.subscribe(() => {
        if (manager.getSnapshot().status !== 'signedIn') {
            profileLoadedRef.current = false;
            setUser(NO_USER);
            setIsPremium(undefined);
        }
    }), [manager]);

    useEffect(() => {
        if (!hasToken) return;
        let current = true;
        api.getMe().then(
            (data) => {
                if (!current) return;
                const profile = data.body;
                profileLoadedRef.current = true;
                setUser(profile);
                // `product` is "premium" | "free" | "open". Only Premium can drive
                // App Remote playback, so a non-premium value is the definitive
                // cause of "pressed play but nothing happens".
                const premium = profile.product === "premium";
                setIsPremium(premium);
                if (!premium) {
                    console.log("Spotify account is not Premium — playback control unavailable", profile.product);
                }
            },
            (err) => {
                if (current) onProfileError(messageOf(err));
            },
        );
        return () => {
            current = false;
        };
    }, [hasToken, profileAttempt, api, onProfileError]);

    // Timers do not run while the app is in the background, so a token can be
    // past its refresh time when the app comes back: asking for it replaces
    // it. This is also when a session that started offline gets its token,
    // and when a profile that failed to load is asked for again.
    useEffect(() => {
        const sub = AppState.addEventListener("change", (state) => {
            const current = manager.getSnapshot();
            if (state !== "active" || current.status !== 'signedIn') return;
            manager.getAccessToken().catch(() => {});
            if (current.accessToken !== null && !profileLoadedRef.current) {
                setProfileAttempt(attempt => attempt + 1);
            }
        });
        return () => sub.remove();
    }, [manager]);

    const signIn = useCallback(async (options?: SignInOptions) => {
        setAuthenticating(true);
        try {
            return await manager.signIn(options);
        } finally {
            setAuthenticating(false);
        }
    }, [manager]);

    const signOut = useCallback(() => manager.signOut(), [manager]);

    return { isConnected, accessToken: snapshot.accessToken, authenticating, user, isPremium, signIn, signOut };
}
