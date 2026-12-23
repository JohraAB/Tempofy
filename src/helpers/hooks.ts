import { useCallback, useEffect, useRef, useState } from 'react';

type Delay = number | null;
type TimerHandler = (...args: any[]) => void;

/**
 * Provides a declarative useInterval
 *
 * @param callback - Function that will be called every `delay` ms.
 * @param delay - Number representing the delay in ms. Set to `null` to "pause" the interval.
 */

export const useInterval = (callback: TimerHandler, delay: Delay) => {
    const savedCallbackRef = useRef<TimerHandler | undefined>(undefined);

    useEffect(() => {
        savedCallbackRef.current = callback;
    }, [callback]);

    useEffect(() => {
        const handler = (...args: any[]) => savedCallbackRef.current!(...args);

        if (delay !== null) {
            const intervalId = setInterval(handler, delay);
            return () => clearInterval(intervalId);
        }
    }, [delay]);
};

export type DeferredPromise<DeferType> = {
  resolve: (value: DeferType) => void;
  reject: (value: unknown) => void;
  promise: Promise<DeferType>;
};

export function useDeferredPromise<DeferType>() {
  const deferRef = useRef<DeferredPromise<DeferType>|null>(null);

  const defer = () => {
    const deferred = {} as DeferredPromise<DeferType>;

    const promise = new Promise<DeferType>((resolve, reject) => {
      deferred.resolve = resolve;
      deferred.reject = reject;
    });

    deferred.promise = promise;
    deferRef.current = deferred;
    return deferRef.current;
  };

  return { defer, deferRef: deferRef.current };
}

/** A pause between taps longer than this starts a new count. */
export const TAP_PAUSE_MS = 2000;

/**
 * The tempo of a series of taps: the average over every tap since the first.
 * After a pause the next tap is the first of a new count, and the tempo stays
 * what it was until the tap after that.
 */
export const useTempoCounter = () => {
    const [bpm, setBpmValue] = useState(0);
    // How many taps the current count has. For telling the user what to do.
    const [taps, setTaps] = useState(0);
    // The count itself. A ref, because two quick taps can come before React
    // has rendered the first.
    const countRef = useRef({ taps: 0, first: 0, last: 0 });

    const tap = useCallback(() => {
        const now = Date.now();
        const count = countRef.current;
        if (count.taps === 0 || now - count.last > TAP_PAUSE_MS) {
            countRef.current = { taps: 1, first: now, last: now };
            setTaps(1);
            return;
        }
        const elapsed = now - count.first;
        if (elapsed <= 0) {
            // Two taps in the same millisecond, or the clock was set back.
            return;
        }
        countRef.current = { taps: count.taps + 1, first: count.first, last: now };
        setTaps(count.taps + 1);
        setBpmValue(Math.round((60000 * count.taps / elapsed) * 100) / 100);
    }, []);

    /** Sets the tempo by hand. The next tap then starts a new count. */
    const setBpm = useCallback((value: number) => {
        countRef.current = { taps: 0, first: 0, last: 0 };
        setTaps(0);
        setBpmValue(value);
    }, []);

    return { bpm, taps, tap, setBpm };
};
