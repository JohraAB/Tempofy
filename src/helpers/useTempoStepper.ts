import { useCallback, useEffect, useRef, useState } from 'react';
import { TempoLimits } from './tempo';

/** How long after the last press a tempo is taken. */
export const TEMPO_SETTLE_MS = 400;

/** Takes the tempo that was pressed last, on whichever screen that was. */
let takeWaiting: (() => void) | null = null;

/** For Next: right after a press it has to go to a track at the new tempo. */
export const takeWaitingTempo = () => takeWaiting?.();

interface TempoStepperOptions extends TempoLimits {
    /** The tempo that applies now, or null for none. */
    tempo: number | null;
    /** Where to step from when none applies. Null: nowhere, so stepping does nothing. */
    fallback: number | null;
    /** Takes a tempo. The queue is built again, so this is not done for every press. */
    onChoose: (tempo: number) => void;
}

/**
 * The plus and minus buttons and the slider of a tempo. Each press shows at
 * once; the tempo is taken when the presses stop, so holding a button does not
 * build the queue again ten times a second.
 */
export const useTempoStepper = ({ tempo, fallback, min, max, onChoose }: TempoStepperOptions) => {
    const [draft, setDraft] = useState<number | null>(null);
    // Where the presses have got to. The next one can come before a render.
    const draftRef = useRef<number | null>(null);
    const timerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
    const latestRef = useRef({ tempo, onChoose });

    useEffect(() => {
        latestRef.current = { tempo, onChoose };
    });

    /** Drops what was not taken yet. */
    const cancel = useCallback(() => {
        if (timerRef.current !== null) clearTimeout(timerRef.current);
        timerRef.current = null;
        draftRef.current = null;
        setDraft(null);
    }, []);

    const choose = useCallback((next: number) => {
        cancel();
        if (next !== latestRef.current.tempo) latestRef.current.onChoose(next);
    }, [cancel]);

    /** Shows a tempo without taking it, while the slider is dragged. */
    const preview = useCallback((next: number) => {
        if (timerRef.current !== null) clearTimeout(timerRef.current);
        timerRef.current = null;
        draftRef.current = next;
        setDraft(next);
    }, []);

    /** Takes what is waiting to be taken now. */
    const flush = useCallback(() => {
        if (timerRef.current !== null && draftRef.current !== null) choose(draftRef.current);
    }, [choose]);

    // A tempo that was just pressed counts, also when the screen closes.
    useEffect(() => flush, [flush]);

    /** One press. False when it is at the limit. */
    const step = (delta: number): boolean => {
        const from = draftRef.current ?? tempo ?? fallback;
        if (from === null) return false;
        const next = Math.min(max, Math.max(min, from + delta));
        if (delta > 0 ? next <= from : next >= from) return false;
        // Pressed somewhere else a moment ago: taken first, so that it does not
        // come after this one.
        if (takeWaiting !== flush) takeWaiting?.();
        preview(next);
        timerRef.current = setTimeout(() => choose(next), TEMPO_SETTLE_MS);
        takeWaiting = flush;
        return true;
    };

    const shown = draft ?? tempo;
    const at = shown ?? fallback;
    return {
        /** The tempo on screen. */
        shown,
        /** Where a step starts from, also when no tempo is chosen. */
        at,
        /** It shows a tempo that is not taken yet. */
        pending: draft !== null,
        canLess: at !== null && at > min,
        canMore: at !== null && at < max,
        step,
        preview,
        choose,
        flush,
        cancel,
    };
};

export type TempoStepper = ReturnType<typeof useTempoStepper>;
