import { AppState, Linking } from 'react-native';
import { Auth } from '@wwdrew/expo-spotify-sdk';
import { uuid } from 'expo';
import * as WebBrowser from 'expo-web-browser';
import { createAndroidAuth } from './androidAuth';
import { createBrowserSignIn } from './browserSignIn';
import { SPOTIFY_CLIENT_ID, SPOTIFY_REDIRECT_URI } from './config';
import type { SessionAuth } from './session';

// expo-web-browser is only built into the Android app (package.json,
// expo.autolinking.ios), so it may only be imported from this file.

// The browser counts as closed when Tempofy comes back to the front. The
// Spotify app's refusal arrives just before Tempofy is back from Spotify: wait
// for that, or this return is taken for the browser being closed.
const untilActive = () => new Promise<void>((resolve) => {
    if (AppState.currentState === 'active') {
        resolve();
        return;
    }
    const sub = AppState.addEventListener('change', (state) => {
        if (state === 'active') {
            sub.remove();
            resolve();
        }
    });
});

const openBrowser = async (url: string, redirectUri: string): Promise<string | null> => {
    await untilActive();
    const result = await WebBrowser.openAuthSessionAsync(url, redirectUri);
    return result.type === 'success' ? result.url : null;
};

// A content link the Spotify app is documented to open. When in doubt it is
// there: asking it is the way in for nearly everybody.
const SPOTIFY_LINK = 'spotify:album:0sNOF9WDwhWunNAHPD3Baj';
const isSpotifyInstalled = () => Linking.canOpenURL(SPOTIFY_LINK).catch(() => true);

/** How the session signs in on Android: the Spotify app, and the browser when that refuses. */
export const platformAuth: SessionAuth = createAndroidAuth({
    auth: Auth,
    signInWithBrowser: createBrowserSignIn({
        clientId: SPOTIFY_CLIENT_ID,
        redirectUri: SPOTIFY_REDIRECT_URI,
        openBrowser,
        createState: () => uuid.v4(),
        fetch: (url, init) => fetch(url, init),
        now: () => Date.now(),
    }),
    isSpotifyInstalled,
});
