import { countOf } from './format';
import { TagInfo } from './tags';

// The user's tags in the words of the screens.

/** ["a", "b", "c"] becomes "a, b and c". */
export const listOf = (words: readonly string[]): string => (
    words.length < 2 ? words.join('') : `${words.slice(0, -1).join(', ')} and ${words[words.length - 1]}`
);

/** How many tracks have a tag. A tag with sub tags has those of them in its number. */
export const tagCountText = (count: number, hasSubTags: boolean): string => {
    if (count === 0) return 'No tracks yet';
    return hasSubTags ? `${countOf(count, 'track')}, with those below` : countOf(count, 'track');
};

/** [0] becomes "Step 1", and [0, 2] "Steps 1 and 3". Empty without steps. */
export const stepsText = (steps: readonly number[]): string => (
    steps.length === 0 ? '' : `Step${steps.length === 1 ? '' : 's'} ${listOf(steps.map(step => String(step + 1)))}`
);

export interface TagUse {
    /** How many tracks have the tag or a sub tag of it. */
    trackCount: number;
    /** The steps of the pattern of now, from 0. */
    steps: readonly number[];
    /** The names of the setups. */
    setups: readonly string[];
}

/** What is asked before a tag is deleted: what goes with it, and what will miss it. */
export const deleteText = (subTags: readonly Pick<TagInfo, 'fullName'>[], { trackCount, steps, setups }: TagUse): string => {
    const several = subTags.length > 0;
    const more = subTags.length > 1;
    const them = several ? 'They are' : 'It is';
    const gone = [
        ...(several ? [`Its sub tag${more ? 's' : ''} ${listOf(subTags.map(({ fullName }) => fullName))} ${more ? 'are' : 'is'} deleted too.`] : []),
        trackCount === 0
            ? `${them} not on any track.`
            : `${them} taken off ${countOf(trackCount, 'track')}. The track${trackCount === 1 ? ' stays' : 's stay'} in your playlists.`,
    ].join(' ');
    const users = [
        ...(steps.length > 0 ? [`${stepsText(steps)} of the pattern`] : []),
        ...(setups.length > 0 ? [`the setup${setups.length === 1 ? '' : 's'} ${listOf(setups)}`] : []),
    ];
    if (users.length === 0) return gone;
    const one = steps.length + setups.length === 1;
    const sentence = `${listOf(users)} ${one ? 'uses' : 'use'} it.`;
    const passed = steps.length === 1 ? 'That step is' : steps.length > 1 ? 'Those steps are' : 'A step that asks for it is';
    return `${gone}\n\n${sentence[0].toUpperCase()}${sentence.slice(1)} ${passed} passed over until you choose another tag. The music goes on.`;
};
