import { useCallback, useEffect, useRef, useState } from 'react';
import { AppState } from 'react-native';
import { EngineError, PlaybackEngine } from '../engine/engine';

/** A press on "Reconnect" shows for at least this long, also when it fails at once. */
export const SHORTEST_MS = 800;
/** After this the button can be pressed again. The time in Spotify does not count. */
const GIVE_UP_MS = 15000;

/**
 * Follows a press on "Reconnect" from there to its end: the engine goes through
 * other phases on the way, and must not look as if nothing was lost, or as if
 * nothing had been pressed. `onFailed` is told when Spotify still could not be reached.
 */
export const useReconnecting = (engine: PlaybackEngine, onFailed: (error: EngineError) => void) => {
    const [press, setPress] = useState<{ error: EngineError; at: number } | null>(null);
    const [showing, setShowing] = useState(false);
    const busy = useRef(false);
    const tell = useRef(onFailed);
    useEffect(() => {
        tell.current = onFailed;
    }, [onFailed]);

    useEffect(() => {
        if (!press) return;
        let ending: ReturnType<typeof setTimeout> | undefined;
        let limit: ReturnType<typeof setTimeout> | undefined;
        const show = (value: boolean) => {
            busy.current = value;
            setShowing(value);
        };
        const startLimit = () => {
            clearTimeout(limit);
            limit = setTimeout(() => show(false), GIVE_UP_MS);
        };
        const end = (failure?: EngineError) => {
            show(false);
            setPress(null);
            if (failure) tell.current(failure);
        };
        const look = () => {
            clearTimeout(ending);
            const { phase, error } = engine.getSnapshot();
            if (phase === 'starting' || phase === 'introSkip' || (phase === 'error' && error === press.error)) return;
            if (phase === 'error' && error?.connection) {
                ending = setTimeout(() => end(error), Math.max(0, press.at + SHORTEST_MS - Date.now()));
            } else {
                end();
            }
        };
        const unsubscribe = engine.subscribe(look);
        const subscription = AppState.addEventListener('change', (state) => {
            if (state === 'active') {
                show(true);
                startLimit();
            } else {
                clearTimeout(limit);
            }
        });
        startLimit();
        look();
        return () => {
            clearTimeout(ending);
            clearTimeout(limit);
            unsubscribe();
            subscription.remove();
        };
    }, [engine, press]);

    /** Tries again what failed. Does nothing while that is going on. */
    const retry = useCallback(() => {
        if (busy.current) return;
        const { error } = engine.getSnapshot();
        if (error?.connection) {
            busy.current = true;
            setShowing(true);
            setPress({ error, at: Date.now() });
        }
        engine.retry();
    }, [engine]);

    return { reconnecting: showing, retry };
};
