import { useCallback, useEffect, useRef } from 'react';

/** How long a press lasts before it starts repeating. */
export const HOLD_DELAY_MS = 400;
/** The time between repeats. */
export const HOLD_REPEAT_MS = 100;

/**
 * Handlers for a button that acts once when tapped, and again and again while
 * it is held. `action` says whether it can go on: false ends the repeating.
 */
export const usePressAndHold = (action: () => boolean) => {
    const actionRef = useRef(action);
    const timerRef = useRef<ReturnType<typeof setInterval> | null>(null);

    useEffect(() => {
        actionRef.current = action;
    });

    const stop = useCallback(() => {
        if (timerRef.current !== null) {
            clearInterval(timerRef.current);
            timerRef.current = null;
        }
    }, []);

    const start = useCallback(() => {
        stop();
        if (!actionRef.current()) return;
        timerRef.current = setInterval(() => {
            if (!actionRef.current()) stop();
        }, HOLD_REPEAT_MS);
    }, [stop]);

    const once = useCallback(() => {
        actionRef.current();
    }, []);

    useEffect(() => stop, [stop]);

    // Pressable does not call onPress after a long press, so a hold is not
    // counted one time too many when the finger lifts.
    return { onPress: once, onLongPress: start, onPressOut: stop, delayLongPress: HOLD_DELAY_MS };
};
