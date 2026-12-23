import { useCallback, useEffect, useRef, useState } from 'react';
import AsyncStorage from '@react-native-async-storage/async-storage';

const storageKey = (userId: string) => `@tempofy:pinned-playlists:${userId}`;

const parseIds = (saved: string | null): string[] => {
    if (saved === null) return [];
    try {
        const ids: unknown = JSON.parse(saved);
        return Array.isArray(ids) ? ids.filter((id): id is string => typeof id === 'string') : [];
    } catch {
        return [];
    }
};

const toggled = (ids: string[], id: string): string[] => (
    ids.includes(id) ? ids.filter(other => other !== id) : [...ids, id]
);

/**
 * The user's pinned playlists, kept on the phone per Spotify user. The user is
 * not known until the profile has loaded; what is pinned before that is added
 * to the saved pins once they are read, instead of overwriting them.
 */
export const usePinnedPlaylists = (userId: string | undefined) => {
    const [pinnedIds, setPinnedIds] = useState<string[]>([]);
    const pinnedRef = useRef<string[]>([]);
    // Whose pins are loaded. Nothing is saved until they are.
    const loadedForRef = useRef<string | undefined>(undefined);
    const waitingRef = useRef<string[]>([]);

    const show = useCallback((ids: string[]) => {
        pinnedRef.current = ids;
        setPinnedIds(ids);
    }, []);

    const save = useCallback((id: string, ids: string[]) => {
        // A failed save keeps the change for as long as the app is open.
        AsyncStorage.setItem(storageKey(id), JSON.stringify(ids)).catch(() => {});
    }, []);

    useEffect(() => {
        if (userId === undefined) return;
        let current = true;
        AsyncStorage.getItem(storageKey(userId)).then((saved) => {
            if (!current) return;
            const waiting = waitingRef.current;
            waitingRef.current = [];
            const ids = waiting.reduce(toggled, parseIds(saved));
            loadedForRef.current = userId;
            show(ids);
            if (waiting.length > 0) save(userId, ids);
        }, () => {
            // Unreadable: pins work until the app closes, and are not saved
            // over the ones that could not be read.
        });
        return () => {
            current = false;
            // Another user, or signed out: these pins are not theirs.
            loadedForRef.current = undefined;
            waitingRef.current = [];
            show([]);
        };
    }, [userId, show, save]);

    const togglePin = useCallback((id: string) => {
        const ids = toggled(pinnedRef.current, id);
        show(ids);
        if (loadedForRef.current === undefined) {
            waitingRef.current = [...waitingRef.current, id];
        } else {
            save(loadedForRef.current, ids);
        }
    }, [show, save]);

    return { pinnedIds, togglePin };
};
