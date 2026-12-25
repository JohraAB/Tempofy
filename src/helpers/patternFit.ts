import { PatternStep } from '../engine/patterns';
import { TagNames, countOf } from './format';
import { filterByStep } from './trackSelection';
import { TrackObject, TrackTags } from './types';

// How many tracks of a playlist fit a step of the pattern, and in words what
// that means for the class.

export interface StepFit {
    /** How many tracks fit; null when there is no playlist to look in. */
    count: number | null;
    /** The step plays fewer tracks than it asks for, or is passed over. */
    warning: boolean;
    /** Short, for the list of steps: "90 to 95 · 3 tracks fit". */
    note: string;
    /** A sentence or two, for the step itself. */
    long: string;
}

export interface StepFitOptions {
    /** The tracks of the playlist. Left out when the pattern is opened without one. */
    tracks?: readonly TrackObject[];
    range: number;
    /** From TagsContext, as the next two: with the parents of sub tags, as the engine has them. */
    trackTags: TrackTags;
    nameOf: TagNames;
    isDeleted: (tagId: string) => boolean;
}

const fitText = (count: number) => (count === 1 ? '1 track fits' : `${count} tracks fit`);

export const stepFit = (step: PatternStep, { tracks, range, trackTags, nameOf, isDeleted }: StepFitOptions): StepFit => {
    const { count: wanted, tempo, tag } = step;
    if (tag !== null && isDeleted(tag)) {
        const name = nameOf(tag);
        return {
            count: tracks ? 0 : null,
            warning: true,
            note: 'Tag deleted. Passed over',
            long: `${name === null ? 'The tag of this step' : `The tag ${name}`} is deleted. Choose another one, or this step is passed over.`,
        };
    }
    const window = tempo === null ? null : `${tempo} to ${tempo + range}`;
    if (!tracks) {
        const text = window === null ? 'Any tempo' : `${window} BPM`;
        return { count: null, warning: false, note: text, long: text };
    }
    const count = filterByStep(tracks, step, range, trackTags).length;
    if (count === 0) {
        const tagged = tag === null ? 0 : filterByStep(tracks, { tempo: null, tag }, range, trackTags).length;
        const why = tag === null || tagged === 0 || window === null
            ? 'No tracks'
            : `${countOf(tagged, `${nameOf(tag) ?? 'tagged'} track`)}, ${tagged === 1 ? 'not' : 'none'} at ${window}`;
        return { count, warning: true, note: `${why}. Passed over`, long: `${why}. This step is passed over, and the music goes on with the next step.` };
    }
    if (count < wanted) {
        return {
            count,
            warning: true,
            note: `Only ${fitText(count)}. Plays ${count}, then goes on`,
            long: `Only ${fitText(count)}. The step plays ${count} and goes on, so no track comes twice in a row.`,
        };
    }
    return {
        count,
        warning: false,
        note: window === null ? fitText(count) : `${window} · ${fitText(count)}`,
        long: `${fitText(count)} in this playlist. When all have been played, they start over.`,
    };
};
