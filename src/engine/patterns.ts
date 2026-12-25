// The rules for the two patterns the engine plays by. No React, no Spotify.
//
//   rest pattern   the lengths of the rests, in order. The first rest uses the
//                  first length, the next rest the second, and after the last
//                  it starts over. One entry is a rest of the same length
//                  every time.
//   pattern        the steps, in order. Each plays a number of tracks at a
//                  tempo, with a tag, or both, and after the last step it
//                  starts over.

export type TempoMode = 'single' | 'pattern';

export const TEMPO_MODES: readonly TempoMode[] = ['single', 'pattern'];

export const REST_PATTERN_LIMITS = {
    minEntries: 1,
    maxEntries: 6,
    /** Shortest rest, in ms. */
    minLength: 5000,
    /** Longest rest, in ms. */
    maxLength: 300000,
    /** A rest is a whole number of these, in ms. */
    step: 5000,
} as const;

export const TEMPO_PATTERN_LIMITS = {
    minSteps: 2,
    maxSteps: 6,
    /** What the store accepts for a step, in BPM. */
    minTempo: 1,
    maxTempo: 300,
    /** What the pattern editor on the canvas offers: 60 to 240 in steps of 5. 240 is also the highest that can be saved for a track. */
    editorMinTempo: 60,
    editorMaxTempo: 240,
    editorStep: 5,
} as const;

/** One step of the pattern: `count` tracks in a row that fit it. */
export interface PatternStep {
    count: number;
    /** Where its tempo window starts, in BPM. Null: any tempo, also an unknown one. */
    tempo: number | null;
    /** The id of the tag its tracks have. Null: with any tag, or none. */
    tag: string | null;
}

export const PATTERN_STEP_LIMITS = {
    minSteps: 1,
    maxSteps: 6,
    /** Tracks in a row. */
    minCount: 1,
    maxCount: 9,
} as const;

export const DEFAULT_REST_PATTERN: readonly number[] = [5000];
export const DEFAULT_TEMPO_PATTERN: readonly number[] = [150, 110];

/** A pattern as version 5.0 stored it, one tempo for each track, as steps. */
export const stepsFromTempos = (tempos: readonly number[]): PatternStep[] => (
    tempos.map(tempo => ({ count: 1, tempo, tag: null }))
);

export const DEFAULT_PATTERN_STEPS: readonly PatternStep[] = stepsFromTempos(DEFAULT_TEMPO_PATTERN);

/** The tempos of the steps that have one. */
export const temposOf = (steps: readonly PatternStep[]): number[] => (
    steps.flatMap(({ tempo }) => (tempo === null ? [] : [tempo]))
);

/** Whether it is a pattern as version 5.0 had them. Such a one plays exactly as it did there. */
export const isPlainPattern = (steps: readonly PatternStep[]): boolean => (
    steps.every(({ count, tempo, tag }) => count === 1 && tempo !== null && tag === null)
);

export const hasTags = (steps: readonly PatternStep[]): boolean => steps.some(({ tag }) => tag !== null);

/** How many tracks are played before the pattern starts over, when every step has enough. */
export const tracksPerRound = (steps: readonly PatternStep[]): number => steps.reduce((sum, { count }) => sum + count, 0);

/** Every step that has a tempo, faster or slower by `by`. The others stay. */
export const moveSteps = (steps: readonly PatternStep[], by: number): PatternStep[] => (
    steps.map(step => (step.tempo === null ? step : { ...step, tempo: step.tempo + by }))
);

/** The steps, from 0, that ask for one of these tags. */
export const stepsUsing = (steps: readonly PatternStep[], tagIds: readonly string[]): number[] => (
    steps.flatMap(({ tag }, index) => (tag !== null && tagIds.includes(tag) ? [index] : []))
);

export const sameSteps = (a: readonly PatternStep[], b: readonly PatternStep[]): boolean => (
    a.length === b.length && a.every(({ count, tempo, tag }, index) => (
        count === b[index].count && tempo === b[index].tempo && tag === b[index].tag
    ))
);

/** Whether `after` is `before` made faster or slower as a whole, or the same: each step is still the same step. */
export const isSamePatternMoved = (before: readonly PatternStep[], after: readonly PatternStep[]): boolean => {
    const at = before.findIndex(({ tempo }) => tempo !== null);
    const by = (after[at]?.tempo ?? 0) - (before[at]?.tempo ?? 0);
    return sameSteps(moveSteps(before, by), after);
};

const isWholeNumber = (value: unknown): value is number =>
    typeof value === 'number' && Number.isInteger(value);

/** Whether `value` is a rest length the pattern accepts: 5 to 300 seconds in steps of 5, in ms. */
export function isValidRestLength(value: unknown): value is number {
    return isWholeNumber(value)
        && value >= REST_PATTERN_LIMITS.minLength
        && value <= REST_PATTERN_LIMITS.maxLength
        && value % REST_PATTERN_LIMITS.step === 0;
}

/** Whether `value` is a rest pattern: 1 to 6 rest lengths. */
export function isValidRestPattern(value: unknown): value is number[] {
    return Array.isArray(value)
        && value.length >= REST_PATTERN_LIMITS.minEntries
        && value.length <= REST_PATTERN_LIMITS.maxEntries
        && value.every(isValidRestLength);
}

/** The nearest rest length the pattern accepts. Anything unusable gives the shortest rest. */
export function snapRestLength(ms: number): number {
    if (!Number.isFinite(ms)) {
        return REST_PATTERN_LIMITS.minLength;
    }
    const snapped = Math.round(ms / REST_PATTERN_LIMITS.step) * REST_PATTERN_LIMITS.step;
    return Math.min(Math.max(snapped, REST_PATTERN_LIMITS.minLength), REST_PATTERN_LIMITS.maxLength);
}

/** The pattern that stands for the single rest length the app had before: that rest, every time. */
export function restPatternFromSingleLength(ms: number): number[] {
    return [snapRestLength(ms)];
}

/** Whether `value` is a tempo pattern as version 5.0 had them: 2 to 6 steps, each a whole number of BPM. */
export function isValidTempoPattern(value: unknown): value is number[] {
    return Array.isArray(value)
        && value.length >= TEMPO_PATTERN_LIMITS.minSteps
        && value.length <= TEMPO_PATTERN_LIMITS.maxSteps
        && value.every(step => isWholeNumber(step)
            && step >= TEMPO_PATTERN_LIMITS.minTempo
            && step <= TEMPO_PATTERN_LIMITS.maxTempo);
}

export function isValidPatternStep(value: unknown): value is PatternStep {
    if (typeof value !== 'object' || value === null) return false;
    const { count, tempo, tag } = value as Record<string, unknown>;
    return isWholeNumber(count) && count >= PATTERN_STEP_LIMITS.minCount && count <= PATTERN_STEP_LIMITS.maxCount
        && (tempo === null || (isWholeNumber(tempo) && tempo >= TEMPO_PATTERN_LIMITS.minTempo && tempo <= TEMPO_PATTERN_LIMITS.maxTempo))
        && (tag === null || (typeof tag === 'string' && tag !== ''));
}

/** Whether `value` is a pattern: 1 to 6 steps. */
export function isValidPatternSteps(value: unknown): value is PatternStep[] {
    return Array.isArray(value)
        && value.length >= PATTERN_STEP_LIMITS.minSteps
        && value.length <= PATTERN_STEP_LIMITS.maxSteps
        && value.every(isValidPatternStep);
}

/** Copies with these three fields only, always in this order. */
export const plainSteps = (steps: readonly PatternStep[]): PatternStep[] => (
    steps.map(({ count, tempo, tag }) => ({ count, tempo, tag }))
);

export function isTempoMode(value: unknown): value is TempoMode {
    return value === 'single' || value === 'pattern';
}

export function sameList(a: readonly number[], b: readonly number[]): boolean {
    return a.length === b.length && a.every((value, index) => value === b[index]);
}
