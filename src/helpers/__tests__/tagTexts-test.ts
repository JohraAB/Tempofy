import { deleteText, listOf, stepsText, tagCountText } from '../tagTexts';

const none = { trackCount: 0, steps: [], setups: [] };
const subs = (...names: string[]) => names.map(fullName => ({ fullName }));

it('puts words in a row', () => {
    expect(listOf([])).toBe('');
    expect(listOf(['a'])).toBe('a');
    expect(listOf(['a', 'b', 'c'])).toBe('a, b and c');
});

it('counts tracks and names steps', () => {
    expect(tagCountText(0, true)).toBe('No tracks yet');
    expect(tagCountText(1, false)).toBe('1 track');
    expect(tagCountText(6, true)).toBe('6 tracks, with those below');
    expect(stepsText([])).toBe('');
    expect(stepsText([2])).toBe('Step 3');
    expect(stepsText([0, 2])).toBe('Steps 1 and 3');
});

describe('the question before a tag is deleted', () => {
    it('is short for a tag that nothing uses', () => {
        expect(deleteText([], none)).toBe('It is not on any track.');
        expect(deleteText([], { ...none, trackCount: 1 })).toBe('It is taken off 1 track. The track stays in your playlists.');
    });

    it('names the sub tags, the tracks, the step and the setup', () => {
        expect(deleteText(subs('Blues/Jazz', 'Blues/blues'), { trackCount: 6, steps: [2], setups: ['Thursday 18:00'] })).toBe(
            'Its sub tags Blues/Jazz and Blues/blues are deleted too. They are taken off 6 tracks. The tracks stay in your playlists.'
            + '\n\nStep 3 of the pattern and the setup Thursday 18:00 use it. That step is passed over until you choose another tag. The music goes on.',
        );
    });

    it('has the right words for one and for more', () => {
        expect(deleteText(subs('Blues/Jazz'), none)).toBe('Its sub tag Blues/Jazz is deleted too. They are not on any track.');
        expect(deleteText([], { ...none, steps: [1] })).toContain('Step 2 of the pattern uses it. That step is passed over');
        expect(deleteText([], { ...none, steps: [0, 1] })).toContain('Steps 1 and 2 of the pattern use it. Those steps are passed over');
        expect(deleteText([], { ...none, setups: ['A', 'B'] })).toContain('The setups A and B use it. A step that asks for it is passed over');
    });
});
