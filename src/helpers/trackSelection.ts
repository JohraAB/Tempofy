import { PatternStep } from '../engine/patterns';
import { TrackObject, TrackTags } from './types';

// Which tracks of a playlist match the chosen tempo, and which follow a pick.
// No React and no Spotify in here: the screens call it, and so does the
// pattern, for each of its steps.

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

/** Whether a track fits a step of the pattern: its tempo window, and its tag. `trackTags` has the parents of sub tags too. */
export function matchesStep(track: TrackObject, step: Pick<PatternStep, 'tempo' | 'tag'>, range: number, trackTags: TrackTags): boolean {
    return matchesTempo(track, step.tempo, range) && (step.tag === null || (trackTags[track.id]?.includes(step.tag) ?? false));
}

/** The tracks that fit a step, in the order they came in. */
export function filterByStep(
    tracks: readonly TrackObject[],
    step: Pick<PatternStep, 'tempo' | 'tag'>,
    range: number,
    trackTags: TrackTags,
): TrackObject[] {
    return tracks.filter(track => matchesStep(track, step, range, trackTags));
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
