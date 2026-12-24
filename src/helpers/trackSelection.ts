import { TrackObject } from './types';

// Which tracks of a playlist match the chosen tempo, and which follow a pick.
// No React and no Spotify in here: the Tracks screen calls it, and a tempo
// pattern (an ordered list of tempos, one track per step) can call
// filterByTempo once per step.

/** Shuffles the array in place (Fisher-Yates) and returns it. `random` stands in for Math.random. */
export function shuffle<T>(array: T[], random: () => number = Math.random): T[] {
    let currentIndex = array.length;

    while (currentIndex !== 0) {
        const randomIndex = Math.floor(random() * currentIndex);
        currentIndex--;
        [array[currentIndex], array[randomIndex]] = [array[randomIndex], array[currentIndex]];
    }

    return array;
}

/**
 * Whether a track falls in the tempo window. The window runs from `tempo` to
 * `tempo + range`, both ends included. With no tempo chosen every track
 * matches; with one chosen, a track whose tempo is unknown never does.
 */
export function matchesTempo(track: TrackObject, tempo: number | null, range: number): boolean {
    if (tempo === null) {
        return true;
    }
    if (track.tempo === null || track.tempo === undefined) {
        return false;
    }
    const width = Number.isFinite(range) && range > 0 ? range : 0;
    return track.tempo >= tempo && track.tempo <= tempo + width;
}

/** The tracks in the tempo window, in the order they came in. */
export function filterByTempo(tracks: readonly TrackObject[], tempo: number | null, range: number): TrackObject[] {
    return tracks.filter(track => matchesTempo(track, tempo, range));
}

/** Tempos from `min` to `max`, both ends included. */
export interface TempoWindow {
    min: number;
    max: number;
}

/** The tracks in any of the windows, in the order they came in. One without a tempo is in none. */
export function filterByWindows(tracks: readonly TrackObject[], windows: readonly TempoWindow[]): TrackObject[] {
    return tracks.filter(({ tempo }) => tempo !== null && tempo !== undefined
        && windows.some(({ min, max }) => tempo >= min && tempo <= max));
}

/** What plays after the track at `index` of a list: everything below it. */
export function queueAfter(list: readonly TrackObject[], index: number): TrackObject[] {
    return list.slice(index + 1);
}

export interface TempoBounds {
    min: number;
    max: number;
}

/** The slowest and fastest known tempo among the tracks, or null when none has one. */
export function tempoBounds(tracks: readonly TrackObject[]): TempoBounds | null {
    let bounds: TempoBounds | null = null;
    for (const track of tracks) {
        if (track.tempo === null || track.tempo === undefined || track.tempo <= 0) {
            continue;
        }
        bounds = bounds === null
            ? { min: track.tempo, max: track.tempo }
            : { min: Math.min(bounds.min, track.tempo), max: Math.max(bounds.max, track.tempo) };
    }
    return bounds;
}
