import AsyncStorage from '@react-native-async-storage/async-storage';

// Which tracks of ours Spotify's own queue may still hold, kept between
// sessions. Up to fifteen wait there while the phone is locked with the timer
// off, and they stay when the app is closed meanwhile. Spotify does not tell
// what is in its queue, and only plays it or skips past it.

const KEY = '@tempofy:spotify-queue';
/** Older than this, they have been played or are gone. */
const KEEP_MS = 12 * 60 * 60 * 1000;

export function rememberQueued(uris: readonly string[]): void {
    AsyncStorage.setItem(KEY, JSON.stringify({ uris, at: Date.now() }))
        .catch(err => console.log('could not remember the queue', err));
}

export async function readQueued(): Promise<string[]> {
    try {
        const stored: unknown = JSON.parse(await AsyncStorage.getItem(KEY) ?? 'null');
        if (typeof stored !== 'object' || stored === null || !('uris' in stored) || !('at' in stored)) {
            return [];
        }
        const { uris, at } = stored;
        if (!Array.isArray(uris) || typeof at !== 'number' || Math.abs(Date.now() - at) > KEEP_MS) {
            return [];
        }
        return uris.filter((uri): uri is string => typeof uri === 'string');
    } catch {
        return [];
    }
}
