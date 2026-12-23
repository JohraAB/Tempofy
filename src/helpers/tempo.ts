// The tempos that can be saved for a track by hand.
export const MIN_TEMPO = 40;
export const MAX_TEMPO = 240;

export const isSavableTempo = (tempo: number): boolean => (
    Number.isInteger(tempo) && tempo >= MIN_TEMPO && tempo <= MAX_TEMPO
);

/**
 * `next` when it may replace `current`, otherwise null. A tempo outside the
 * limits (from Spotify, or tapped) can still be moved towards them.
 */
const within = (next: number, current: number): number | null => {
    const rounded = Math.round(next);
    if (current <= 0 || rounded === current) return null;
    const allowed = rounded > current ? rounded <= MAX_TEMPO : rounded >= MIN_TEMPO;
    return allowed ? rounded : null;
};

/** What each button under the tap circle would make of a tempo; null when it can't be used. */
export const tempoAdjustments = (tempo: number) => ({
    half: within(tempo / 2, tempo),
    down: within(tempo - 1, tempo),
    up: within(tempo + 1, tempo),
    double: within(tempo * 2, tempo),
});
