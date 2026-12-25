import { BrowserSignIn, BrowserSignInError, NO_BROWSER } from './browserSignIn';
import { codeOf, isRefusedBySpotifyApp } from './errors';
import type { SessionAuth } from './session';

// Signing in on Android. The Spotify app is asked first, as always. When it
// refuses with its "unknown error", which no user can do anything about, the
// sign-in goes on in the browser. Every other ending, a cancel above all, is
// passed on as it is.

export interface AndroidAuthDeps {
    /** The SDK's own sign-in, through the Spotify app. */
    auth: SessionAuth;
    signInWithBrowser: BrowserSignIn;
    isSpotifyInstalled: () => Promise<boolean>;
}

export function createAndroidAuth({ auth, signInWithBrowser, isSpotifyInstalled }: AndroidAuthDeps): SessionAuth {
    // Goes up when a sign-in is given up, so one that is still waiting for
    // the Spotify app or the browser does not go on.
    let attempt = 0;

    return {
        authenticate: async (config) => {
            const mine = attempt;
            const stopIfGivenUp = () => {
                if (mine !== attempt) {
                    throw new BrowserSignInError('USER_CANCELLED', 'The sign-in was given up.');
                }
            };
            let refusal: unknown;
            // Without the Spotify app the SDK would open a browser itself, but
            // its own way back is taken out (plugins/withSpotifyAndroidManifest.js).
            if (await isSpotifyInstalled()) {
                try {
                    return await auth.authenticate(config);
                } catch (err) {
                    if (!isRefusedBySpotifyApp(err)) {
                        throw err;
                    }
                    refusal = err;
                }
            }
            stopIfGivenUp();
            try {
                const session = await signInWithBrowser(config);
                stopIfGivenUp();
                return session;
            } catch (err) {
                // With no browser to go on in, what the Spotify app said is
                // what the user should hear about.
                throw codeOf(err) === NO_BROWSER && refusal !== undefined ? refusal : err;
            }
        },
        refresh: (config) => auth.refresh(config),
        cancelPending: () => {
            attempt++;
            return auth.cancelPending();
        },
    };
}
