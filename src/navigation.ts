import { useSyncExternalStore } from 'react';
import { createNavigationContainerRef } from '@react-navigation/native';

// The mini-player lies outside the navigator, under every screen. This is how
// it opens the player, and how it knows that the player is open.

export const navigationRef = createNavigationContainerRef<any>();

const subscribe = (listener: () => void) => {
    const unsubscribes = [navigationRef.addListener('state', listener), navigationRef.addListener('options', listener)];
    return () => unsubscribes.forEach(unsubscribe => unsubscribe());
};

const currentRoute = () => (navigationRef.isReady() ? navigationRef.getCurrentRoute()?.name : undefined);

/** The name of the screen in front. */
export const useCurrentRoute = (): string | undefined => useSyncExternalStore(subscribe, currentRoute);
