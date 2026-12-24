import { ComponentType } from 'react';
import { ViewProps } from 'react-native';
import { requireNativeViewManager, requireOptionalNativeModule } from 'expo-modules-core';

// The buttons of a remote control that acts as a keyboard, and on Android also
// its media buttons. On iPhone and iPad the system gives media buttons to the
// app that makes the sound, so they never come here.
//
// Volume, Back and Home are never taken.

export interface RemoteKeyEvent {
    /** 'up', 'pageDown', 'next', 'a' … or 'code:N' for a key without a name here. */
    key: string;
    /** False when the button is let go. */
    down: boolean;
}

interface RemoteKeysNativeModule {
    /** The keys to take. Every other key does what it does without this module. */
    setKeys: (keys: string[]) => void;
    /** Takes every key, to find out what a remote sends. */
    setLearning: (learning: boolean) => void;
    addListener: (event: 'onKey', listener: (event: RemoteKeyEvent) => void) => { remove: () => void };
}

// Optional: the bundle keeps working on a binary from before this module.
export const RemoteKeys = requireOptionalNativeModule<RemoteKeysNativeModule>('RemoteKeys');

/**
 * Has to be on screen, once, for keyboard keys to come in. It takes no room and
 * holds the keyboard focus for as long as nothing else has it. So a text field
 * that is typed in gets its own keys, and so does a button that somebody went
 * to with a real keyboard.
 */
export const RemoteKeysView: ComponentType<ViewProps> | null = RemoteKeys ? requireNativeViewManager('RemoteKeys') : null;
