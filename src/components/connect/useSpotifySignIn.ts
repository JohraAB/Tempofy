import { useCallback, useContext, useRef, useState } from 'react';
import { Platform } from 'react-native';
import { getAnalytics, logEvent } from '@react-native-firebase/analytics';
import { AppContext, AuthOutcome } from '../../context/SpotifyContext';

/** Signing in from a screen: connect, open Spotify once more, or give up. */
export const useSpotifySignIn = () => {
    const { authenticate, authenticating, cancelAuthenticate, setUserPressedConnected } = useContext(AppContext);
    const [reopening, setReopening] = useState(false);
    const openRef = useRef<Promise<AuthOutcome> | null>(null);
    // Goes up with every way out, so an "open again" that is under way stops.
    const attemptRef = useRef(0);

    const start = useCallback(async () => {
        const open = authenticate();
        openRef.current = open;
        const outcome = await open;
        if (outcome === 'signedIn') {
            // The user asked to be connected, so a connection to the Spotify
            // app that fails now is worth telling them about.
            setUserPressedConnected(true);
        }
    }, [authenticate, setUserPressedConnected]);

    const connect = useCallback(() => {
        attemptRef.current += 1;
        start();
        logEvent(getAnalytics(), 'connect_spotify');
    }, [start]);

    // Starts the sign-in once more, which brings Spotify's question back. The
    // one that is open has to end first: when it ends it also reports that
    // nobody is signing in any more.
    const openAgain = useCallback(async () => {
        attemptRef.current += 1;
        const attempt = attemptRef.current;
        setReopening(true);
        cancelAuthenticate();
        const ended = await openRef.current;
        if (attempt === attemptRef.current) {
            setReopening(false);
            if (ended !== 'signedIn') {
                await start();
            }
        }
    }, [cancelAuthenticate, start]);

    const cancel = useCallback(() => {
        attemptRef.current += 1;
        setReopening(false);
        cancelAuthenticate();
    }, [cancelAuthenticate]);

    // Only iOS can end a sign-in that is open; on Android the SDK refuses a
    // second one until Spotify has answered the first.
    const canOpenAgain = Platform.OS === 'ios';

    return {
        connecting: authenticating || reopening,
        connect,
        openAgain: canOpenAgain ? openAgain : undefined,
        cancel,
    };
};
