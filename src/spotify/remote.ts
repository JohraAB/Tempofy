import { AppState, Platform } from 'react-native';
import { AppRemote } from '@wwdrew/expo-spotify-sdk';
import { isAttemptInProgress } from './errors';
import { RemoteSdk } from './player';

// The one way to the SDK's App Remote. Every attempt to connect goes through
// here, because on iOS the SDK takes one at a time and never gives up on it by
// itself: an attempt that opened Spotify waits until Spotify sends the user
// back. When they come back on their own (the app switcher, the back link),
// that never happens, and from then on every attempt is refused at once with
// "already in progress", until the app is closed. So here an attempt that is
// not answered is ended, and the way is free for the next one.

/** The part of the SDK's `AppRemote` that is used here. */
export interface NativeRemote {
    isConnected: () => boolean;
    connect: (accessToken: string) => Promise<void>;
    authorizeAndPlay: (accessToken: string, uri?: string) => Promise<void>;
    disconnect: () => Promise<void>;
}

/** Whether this app is on the screen. */
export interface Presence {
    isInFront: () => boolean;
    subscribe: (listener: (inFront: boolean) => void) => () => void;
}

export interface RemoteLink extends RemoteSdk {
    disconnect: () => Promise<void>;
    /** The last time Spotify was woken led to no connection, and there has been none since. */
    hasFailedToWake: () => boolean;
}

/** How long an attempt may take while this app stays on the screen. iOS may ask whether Spotify may be opened. */
export const ATTEMPT_MS = 10000;
/** How long it may still take once the user is back from Spotify. When Spotify sent them back it takes a moment. */
export const BACK_MS = 4000;
/** What the SDK still has to say about an attempt that was ended must not end the next one. */
export const RELEASE_MS = 300;

class NoAnswerError extends Error {
    readonly code = 'CONNECTION_FAILED';
    constructor() {
        super('Spotify did not answer.');
        this.name = 'NoAnswerError';
    }
}

class NotWantedError extends Error {}

/** For iOS. */
export function createRemoteLink(remote: NativeRemote, presence: Presence): RemoteLink {
    let running: { promise: Promise<void>; wakes: string | null } | null = null;
    let failedToWake = false;

    /** Only the time on the screen counts: while the user is in Spotify there is nothing to give up on. */
    const answered = (call: Promise<void>) => new Promise<void>((resolve, reject) => {
        let timer: ReturnType<typeof setTimeout> | undefined;
        let unsubscribe = () => {};
        const end = (goOn: () => void) => {
            clearTimeout(timer);
            unsubscribe();
            goOn();
        };
        const giveUpAfter = (ms: number) => {
            clearTimeout(timer);
            timer = setTimeout(() => end(() => reject(new NoAnswerError())), ms);
        };
        unsubscribe = presence.subscribe((inFront) => {
            if (inFront) {
                giveUpAfter(BACK_MS);
            } else {
                clearTimeout(timer);
            }
        });
        if (presence.isInFront()) {
            giveUpAfter(ATTEMPT_MS);
        }
        call.then(() => end(resolve), err => end(() => reject(err)));
    });

    const release = async () => {
        await remote.disconnect().catch(() => {});
        await new Promise<void>((resolve) => {
            setTimeout(resolve, RELEASE_MS);
        });
    };

    const attempt = async (start: () => Promise<void>) => {
        try {
            try {
                await answered(start());
            } catch (err) {
                if (!isAttemptInProgress(err)) {
                    throw err;
                }
                // Not one of ours: those are waited for. It was left behind
                // when the JavaScript was loaded anew.
                await release();
                await answered(start());
            }
        } catch (err) {
            if (!(err instanceof NoAnswerError)) {
                throw err;
            }
            if (!remote.isConnected()) {
                await release();
                throw err;
            }
        }
        failedToWake = false;
    };

    const wake = async (accessToken: string, uri: string, isWanted: () => boolean) => {
        try {
            await attempt(() => remote.authorizeAndPlay(accessToken, uri));
        } catch (err) {
            failedToWake = true;
            if (!(err instanceof NoAnswerError)) {
                throw err;
            }
            // The user came back on their own. Spotify is awake now, so a plain
            // connect can reach it.
            await attempt(() => remote.connect(accessToken));
            if (!isWanted()) {
                throw new NotWantedError('Not wanted any more');
            }
            if (!remote.isConnected()) {
                // It would open Spotify once more.
                throw err;
            }
            await remote.authorizeAndPlay(accessToken, uri);
        }
    };

    const run = (wakes: string | null, body: () => Promise<void>): Promise<void> => {
        const promise = body().finally(() => {
            running = null;
        });
        running = { promise, wakes };
        return promise;
    };

    return {
        isConnected: () => remote.isConnected(),
        hasFailedToWake: () => failedToWake,
        disconnect: () => remote.disconnect(),
        connect: async (accessToken) => {
            while (running) {
                await running.promise.catch(() => {});
            }
            if (!remote.isConnected()) {
                await run(null, () => attempt(() => remote.connect(accessToken)));
            }
        },
        authorizeAndPlay: async (accessToken, uri = '', isWanted = () => true) => {
            while (running) {
                const { promise, wakes } = running;
                try {
                    await promise;
                    if (wakes === uri) {
                        return;
                    }
                } catch (err) {
                    if (wakes === uri && !(err instanceof NotWantedError)) {
                        // Pressed twice: Spotify is not opened twice.
                        throw err;
                    }
                }
                if (!isWanted()) {
                    throw new NotWantedError('Not wanted any more');
                }
            }
            if (remote.isConnected()) {
                await remote.authorizeAndPlay(accessToken, uri);
                return;
            }
            await run(uri, () => wake(accessToken, uri, isWanted));
        },
    };
}

const appState: Presence = {
    isInFront: () => AppState.currentState === 'active',
    subscribe: (listener) => {
        const subscription = AppState.addEventListener('change', state => listener(state === 'active'));
        return () => subscription.remove();
    },
};

/** On Android connecting wakes Spotify by itself, without leaving this app, and is always answered. */
const direct: RemoteLink = {
    isConnected: () => AppRemote.isConnected(),
    connect: accessToken => AppRemote.connect(accessToken),
    authorizeAndPlay: (accessToken, uri) => AppRemote.authorizeAndPlay(accessToken, uri),
    disconnect: () => AppRemote.disconnect(),
    hasFailedToWake: () => false,
};

export const spotifyRemote: RemoteLink = Platform.OS === 'ios' ? createRemoteLink(AppRemote, appState) : direct;
