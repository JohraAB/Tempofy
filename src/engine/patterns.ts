// The rules for the two patterns the engine plays by. No React, no Spotify.
//
//   rest pattern   the lengths of the rests, in order. The first rest uses the
//                  first length, the next rest the second, and after the last
//                  it starts over. One entry is a rest of the same length
//                  every time.
//   tempo pattern  the tempo of each step, in order. One track is played per
//                  step, and after the last step it starts over.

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
    /** What the pattern editor on the canvas offers: 60 to 195 in steps of 5. */
    editorMinTempo: 60,
    editorMaxTempo: 195,
    editorStep: 5,
} as const;

export const DEFAULT_REST_PATTERN: readonly number[] = [5000];
export const DEFAULT_TEMPO_PATTERN: readonly number[] = [150, 110];

/** Whether `after` is `before` made faster or slower as a whole, or the same: each step is still the same step. */
export const isSamePatternMoved = (before: readonly number[], after: readonly number[]): boolean =>
    before.length === after.length && after.every((tempo, index) => tempo - before[index] === after[0] - before[0]);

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

/** Whether `value` is a tempo pattern: 2 to 6 steps, each a whole number of BPM. */
export function isValidTempoPattern(value: unknown): value is number[] {
    return Array.isArray(value)
        && value.length >= TEMPO_PATTERN_LIMITS.minSteps
        && value.length <= TEMPO_PATTERN_LIMITS.maxSteps
        && value.every(step => isWholeNumber(step)
            && step >= TEMPO_PATTERN_LIMITS.minTempo
            && step <= TEMPO_PATTERN_LIMITS.maxTempo);
}

export function isTempoMode(value: unknown): value is TempoMode {
    return value === 'single' || value === 'pattern';
}

export function sameList(a: readonly number[], b: readonly number[]): boolean {
    return a.length === b.length && a.every((value, index) => value === b[index]);
}
