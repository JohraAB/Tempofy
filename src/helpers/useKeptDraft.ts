import { useCallback, useEffect, useRef, useState } from 'react';

/**
 * A copy of a setting to work on. It is kept when the user leaves the screen,
 * whichever way that happens, and not for every step on the way: a change to a
 * pattern starts it over and builds the queue again. Until something is
 * changed here it follows the setting, which other screens change too.
 */
export const useKeptDraft = (saved: readonly number[], keep: (values: number[]) => void, navigation: any) => {
    const [draft, setDraft] = useState<number[] | null>(null);
    const latestRef = useRef({ draft, keep });
    useEffect(() => {
        latestRef.current = { draft, keep };
    });

    const store = useCallback(() => {
        const { draft: values, keep: keepValues } = latestRef.current;
        if (values === null) return;
        latestRef.current.draft = null;
        keepValues(values);
    }, []);
    // Another screen opened on top, such as the player.
    useEffect(() => navigation.addListener('blur', () => {
        store();
        setDraft(null);
    }), [navigation, store]);
    useEffect(() => store, [store]);

    return [draft ?? saved, setDraft as (values: number[]) => void] as const;
};
