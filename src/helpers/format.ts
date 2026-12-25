import { PatternStep } from '../engine/patterns';

// Numbers as the screens show them.

/** 42000 becomes "0:42". A part of a second is left out. */
export const formatClock = (ms: number): string => {
    const seconds = Math.max(0, Math.floor(ms / 1000));
    return `${Math.floor(seconds / 60)}:${String(seconds % 60).padStart(2, '0')}`;
};

/** 20000 becomes "20", and 12500 "12.5". */
const secondsOf = (ms: number): string => String(Number((ms / 1000).toFixed(1)));

export const formatSeconds = (ms: number): string => `${secondsOf(ms)} s`;

/** [20000, 20000, 60000] becomes "20, 20, 60 s". */
export const formatRests = (lengths: readonly number[]): string => `${lengths.map(secondsOf).join(', ')} s`;

/** [150, 110] becomes "150, then 110". */
export const formatTempos = (tempos: readonly number[]): string => (
    tempos.length < 2 ? tempos.join('') : `${tempos.slice(0, -1).join(', ')}, then ${tempos[tempos.length - 1]}`
);

/** The full name of a tag by its id, also of a deleted one; null when nothing is known of it. */
export type TagNames = (tagId: string) => string | null;

/** "90 BPM Easy", "Blues" or "any track". */
export const formatStep = ({ tempo, tag }: Pick<PatternStep, 'tempo' | 'tag'>, nameOf: TagNames): string => {
    const words = [
        ...(tempo === null ? [] : [`${tempo} BPM`]),
        ...(tag === null ? [] : [nameOf(tag) ?? 'deleted tag']),
    ];
    return words.length === 0 ? 'any track' : words.join(' ');
};

/** "2 × 90 BPM Easy, 2 × 115 BPM Hard, then 1 × Blues". */
export const formatSteps = (steps: readonly PatternStep[], nameOf: TagNames): string => {
    const texts = steps.map(step => `${step.count} × ${formatStep(step, nameOf)}`);
    return texts.length < 2 ? texts.join('') : `${texts.slice(0, -1).join(', ')}, then ${texts[texts.length - 1]}`;
};

/** "1 track", "2 tracks". */
export const countOf = (count: number, noun: string): string => `${count} ${noun}${count === 1 ? '' : 's'}`;

export const artistsOf = (track: { artists?: { name: string }[] }): string => (
    (track.artists ?? []).map(artist => artist.name).join(', ')
);
