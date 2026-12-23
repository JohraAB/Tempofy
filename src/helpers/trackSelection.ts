import { TrackObject } from './types';

// Which tracks of a playlist match the chosen tempo, and in which order they
// are played. No React and no Spotify in here: the Tracks screen calls it, and
// a tempo pattern (an ordered list of tempos, one track per step) can call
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

export interface TrackSelectionInput {
    tracks: readonly TrackObject[];
    /** The chosen tempo in BPM, or null for none. */
    tempo: number | null;
    /** Width of the tempo window in BPM. */
    range: number;
    shuffle: boolean;
    /** Stands in for Math.random when shuffling. */
    random?: () => number;
}

export interface TrackSelection {
    /** The matching tracks, in the order the screen lists them. */
    filtered: TrackObject[];
    /** The same tracks in playing order: what goes into the queue. */
    queue: TrackObject[];
}

/**
 * Filters the tracks by tempo and puts them in playing order. The listed order
 * and the playing order are the same, shuffled when `shuffle` is on. The input
 * is never changed.
 */
export function buildTrackSelection(input: TrackSelectionInput): TrackSelection {
    const matching = filterByTempo(input.tracks, input.tempo, input.range);
    const filtered = input.shuffle ? shuffle(matching, input.random) : matching;
    return { filtered, queue: [...filtered] };
}

/** What plays after the track at `index` of a list: everything below it. */
export function queueAfter(list: readonly TrackObject[], index: number): TrackObject[] {
    return list.slice(index + 1);
}

/** Slowest first; tracks with no known tempo come first of all. Returns a new array. */
export function sortByTempo(tracks: readonly TrackObject[]): TrackObject[] {
    return [...tracks].sort((a, b) => (a.tempo ?? 0) - (b.tempo ?? 0));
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

/** Keeps a tempo within the bounds. */
export function clampTempo(value: number, bounds: TempoBounds): number {
    return Math.min(Math.max(value, bounds.min), bounds.max);
}
