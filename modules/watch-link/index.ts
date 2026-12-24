import { requireOptionalNativeModule } from 'expo-modules-core';

// The link to the Tempofy app on Apple Watch. There is none on Android, on the
// web, and in an iPhone build from before this module: everything here then
// does nothing.
const WatchLink = requireOptionalNativeModule<{
    publish: (state: string) => void;
    answer: (id: string, result: string) => void;
    addListener: (event: 'onCommand', listener: (event: { id: string; command: string }) => void) => { remove: () => void };
}>('WatchLink');

/** Whether this build can talk to a watch. Not whether there is one. */
export const isWatchLinkAvailable = WatchLink != null;

/** Sends the state to the watch. The latest one is kept for when the watch app opens. */
export const publishToWatch = (state: string): void => WatchLink?.publish(state);

/**
 * Listens for commands from the watch. Every command is answered with what
 * `onCommand` returns.
 */
export const listenToWatch = (onCommand: (command: string) => string): (() => void) => {
    const subscription = WatchLink?.addListener('onCommand', ({ id, command }) => {
        WatchLink.answer(id, onCommand(command));
    });
    return () => subscription?.remove();
};
