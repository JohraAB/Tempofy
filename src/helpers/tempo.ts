import { tempoBounds } from './trackSelection';
import { TempoMap, TrackObject } from './types';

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

/** The tempo Tempofy has saved for a track, or null. */
const savedTempo = (saved: TempoMap, id: string): number | null => {
    const tempo = Math.trunc(Number(saved[id]?.tempo));
    return Number.isFinite(tempo) && tempo > 0 ? tempo : null;
};

/** The tempo to show for a track: a correction that was saved since it was loaded comes first. */
export const tempoOf = (track: Pick<TrackObject, 'id' | 'tempo'>, saved: TempoMap): number | null => (
    savedTempo(saved, track.id) ?? track.tempo
);

/** The tracks with the tempos that were saved since they were loaded. A track without one stays the same object. */
export const withSavedTempos = (tracks: readonly TrackObject[], saved: TempoMap): TrackObject[] => (
    tracks.map((track) => {
        const tempo = tempoOf(track, saved);
        return tempo === track.tempo ? track : { ...track, tempo };
    })
);

export interface TempoLimits {
    min: number;
    max: number;
}

/**
 * What the tempo control runs over: from the slowest track of the playlist to
 * the fastest. 60 to 200 while no track has a tempo.
 *
 * Both ends are rounded down. The window goes upwards from the tempo, so that
 * is what still takes in a track at 76.4 or 170.4.
 */
export const tempoLimits = (tracks: readonly TrackObject[]): TempoLimits => {
    const bounds = tempoBounds(tracks);
    if (!bounds) return { min: 60, max: 200 };
    return { min: Math.floor(bounds.min), max: Math.floor(bounds.max) };
};

/** The tempo in the middle of the playlist: where to start from when none is chosen. Null when no track has one. */
export const middleTempo = (tracks: readonly TrackObject[]): number | null => {
    const known = tracks.flatMap(({ tempo }) => (tempo !== null && tempo > 0 ? [tempo] : [])).sort((a, b) => a - b);
    return known.length > 0 ? known[Math.floor(known.length / 2)] : null;
};

/** The tempo of the track nearest to a window that holds none, or null when no track has a tempo. */
export const closestTempo = (tracks: readonly TrackObject[], tempo: number, range: number): number | null => {
    let closest: number | null = null;
    let distance = Infinity;
    for (const track of tracks) {
        if (track.tempo === null || track.tempo <= 0) continue;
        const away = track.tempo < tempo ? tempo - track.tempo : Math.max(0, track.tempo - (tempo + range));
        if (away < distance) {
            closest = track.tempo;
            distance = away;
        }
    }
    return closest;
};
