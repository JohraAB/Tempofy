import { useEffect, useRef, useState } from 'react';

/**
 * A copy of a setting to work on. It is kept when the screen closes, whichever
 * way that happens, and not for every step on the way: a change to a pattern
 * starts it over and builds the queue again.
 */
export const useKeptDraft = (saved: readonly number[], keep: (values: number[]) => void) => {
    const [draft, setDraft] = useState<number[]>(() => [...saved]);
    const latestRef = useRef({ draft, saved, keep });
    useEffect(() => {
        latestRef.current = { draft, saved, keep };
    });
    useEffect(() => () => {
        const { draft: values, saved: before, keep: store } = latestRef.current;
        if (values.length !== before.length || values.some((value, index) => value !== before[index])) store(values);
    }, []);
    return [draft, setDraft] as const;
};
