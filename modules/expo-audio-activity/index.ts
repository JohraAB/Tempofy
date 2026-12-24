import { requireOptionalNativeModule } from 'expo-modules-core';

// Optional so the JS bundle keeps working on a binary that predates this native
// module (e.g. before the next dev build): the require resolves to null instead
// of throwing, and isAudioPlaying() degrades to `false` (never auto-reconnect).
const AudioActivity = requireOptionalNativeModule<{
    isAudioPlaying: () => boolean;
}>('AudioActivity');

/** True when the native module is present in the running binary. */
export const isAudioActivityAvailable = AudioActivity != null;

/**
 * Whether *another* app (e.g. Spotify) is currently producing audio on the
 * device. iOS: `AVAudioSession.isOtherAudioPlaying`; Android:
 * `AudioManager.isMusicActive()`. Synchronous and cheap — safe to poll.
 *
 * NOT app-specific: any audio (podcast, video, game) reads true. And it can
 * briefly read false in the silent gap between tracks, so debounce before
 * acting on it.
 */
export function isAudioPlaying(): boolean {
    return AudioActivity?.isAudioPlaying() ?? false;
}

// Optional for the same reason: without it nothing is turned down, and the
// music stops and starts as abruptly as Spotify does it.
const AudioDucking = requireOptionalNativeModule<{
    isSupported: () => boolean;
    duck: (maxMs: number) => void;
    restore: () => void;
    playSound: (uri: string) => void;
}>('AudioDucking');

/** True when the running binary and the phone can turn other apps down. Android: from version 8. */
export const isDuckingAvailable = AudioDucking?.isSupported() ?? false;

/** The sound is given back after this long, whatever happens to the JS side. */
export const MAX_DUCK_MS = 10000;

/**
 * Asks the system to play other apps (Spotify) more quietly. The system makes
 * the ramp: half a second on Android; on iOS neither its length nor its depth
 * is documented. Returns at once. The phone's volume setting is not touched.
 *
 * Always followed by `restoreOthers()`. The native side also gives the sound
 * back after `maxMs`, when the app goes to the background, and when it dies.
 */
export function duckOthers(maxMs: number = MAX_DUCK_MS): void {
    AudioDucking?.duck(maxMs);
}

/** Turns other apps up again, also with a ramp. Does nothing when they are not down. */
export function restoreOthers(): void {
    AudioDucking?.restore();
}

/**
 * Plays a short sound file of our own (a `file://` URI, such as the `localUri`
 * of an expo-asset) with the music turned down under it.
 *
 * Every sound of the app goes through here, and nothing else may touch the
 * audio session (iOS) or the audio focus (Android): a second user would turn
 * the music up in the middle of a fade, or leave it low. A sound that plays
 * during a fade shares it, and the music comes back when both are over.
 */
export function playSound(uri: string): void {
    AudioDucking?.playSound(uri);
}
