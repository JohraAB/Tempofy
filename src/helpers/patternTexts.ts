import { PatternPlace } from '../engine/engine';
import { PatternStep } from '../engine/patterns';
import { TagNames, countOf, formatStep } from './format';

// The pattern in words: where it is, and what comes next.

/** A name cut to `max` characters. What stands before the slash is cut first, so that the sub tag can be read. */
export const cutTag = (name: string, max: number): string => {
    const letters = [...name];
    if (letters.length <= max) return name;
    const cut = (text: string[], room: number) => `${text.slice(0, Math.max(0, room - 1)).join('').trimEnd()}…`;
    const slash = letters.indexOf('/');
    if (slash === -1) return cut(letters, max);
    const own = letters.slice(slash);
    const room = max - own.length;
    return room > 1 ? cut(letters.slice(0, slash), room) + own.join('') : `…${own.length < max ? own.join('') : cut(own, max - 1)}`;
};

/** The names of the tags as a step shows them: with a word when one is deleted. */
export const stepTagNames = (nameOf: TagNames, isDeleted: (tagId: string) => boolean) => (tagId: string): string => {
    const name = nameOf(tagId);
    if (isDeleted(tagId)) return name === null ? 'deleted tag' : `${name} (deleted)`;
    // The tags are still being read.
    return name ?? '…';
};

/** "2 tracks at 90 BPM, Easy", for screen readers. */
export const spokenStep = ({ count, tempo, tag }: PatternStep, nameOf: TagNames): string => {
    const tracks = countOf(count, 'track');
    if (tempo === null && tag === null) return `any ${tracks}`;
    return [tempo === null ? tracks : `${tracks} at ${tempo} BPM`, ...(tag === null ? [] : [formatStep({ tempo: null, tag }, nameOf)])].join(', ');
};

/** "Step 1 of 3 · track 2 of 2". Where every step is one track, that is not said. */
export const placeText = ({ index, turn, turns }: PatternPlace, stepCount: number, oneEach: boolean): string => (
    `Step ${index + 1} of ${stepCount}${oneEach ? '' : ` · track ${turn} of ${turns}`}`
);

/** "Step 1, 1 of 2", where there is little room. Where every step is one track, only the step. */
export const shortPlaceText = ({ index, turn, turns }: PatternPlace, oneEach: boolean): string => (
    `Step ${index + 1}${oneEach ? '' : `, ${turn} of ${turns}`}`
);

/** What a step plays, after "then": "2 at 115, Hard", "1 Blues", or "115" where every step is one track. */
export const stepAhead = ({ count, tempo, tag }: PatternStep, nameOf: TagNames, oneEach: boolean): string => {
    const name = tag === null ? null : formatStep({ tempo: null, tag }, nameOf);
    if (tempo === null && name === null) return count === 1 ? 'any track' : `${count} at any tempo`;
    const number = oneEach ? '' : `${count} ${tempo === null ? '' : 'at '}`;
    return `${number}${tempo === null ? name : [tempo, ...(name === null ? [] : [name])].join(', ')}`;
};

/** What a step asks of a track: "115 to 120, Hard" or "Blues". Null for any track. */
export const stepWindow = ({ tempo, tag }: Pick<PatternStep, 'tempo' | 'tag'>, range: number, nameOf: TagNames): string | null => (
    [
        ...(tempo === null ? [] : [`${tempo} to ${tempo + range}`]),
        ...(tag === null ? [] : [formatStep({ tempo: null, tag }, nameOf)]),
    ].join(', ') || null
);

/** The first step after the one at `index` that has a track. Null when it is the only one. */
export const stepAfter = (steps: readonly PatternStep[], index: number, hasTracks: (step: PatternStep) => boolean): PatternStep | null => {
    for (let ahead = 1; ahead < steps.length; ahead++) {
        const step = steps[(index + ahead) % steps.length];
        if (hasTracks(step)) return step;
    }
    return null;
};
