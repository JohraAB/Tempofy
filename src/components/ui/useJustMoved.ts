import { useEffect, useState } from 'react';

/** The second tap of a double tap comes well within this time. */
const SETTLE_MS = 500;

/**
 * Whether buttons came or moved a moment ago. The finger may still be where
 * something else was, so a press then is not meant for them: give the result
 * to `pointerEvents`.
 * @param place names where they are; null while there is nothing to press yet
 */
export const useJustMoved = (place: string | null): boolean => {
    const [last, setLast] = useState(place);
    const [moved, setMoved] = useState(false);
    if (place !== last) {
        setLast(place);
        setMoved(last !== null && place !== null);
    }
    useEffect(() => {
        const timer = setTimeout(() => setMoved(false), SETTLE_MS);
        return () => clearTimeout(timer);
    }, [place]);
    return moved;
};
