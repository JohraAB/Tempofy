import { DEFAULT_REMOTE, assignButton, buttonName, buttonsFor, parseRemote, patternRoom } from '../remote';

it('has faster and slower on every common pair of buttons, and leaves Play/Pause to Spotify', () => {
    expect(buttonsFor(DEFAULT_REMOTE.buttons, 'faster')).toEqual(['up', 'right', 'pageDown', 'next']);
    expect(buttonsFor(DEFAULT_REMOTE.buttons, 'slower')).toEqual(['down', 'left', 'pageUp', 'previous']);
    expect(DEFAULT_REMOTE.buttons.playPause).toBeUndefined();
});

it('gives an action to one button, which then does nothing else', () => {
    const buttons = assignButton(DEFAULT_REMOTE.buttons, 'faster', 'down');
    expect(buttonsFor(buttons, 'faster')).toEqual(['down']);
    expect(buttonsFor(buttons, 'slower')).toEqual(['left', 'pageUp', 'previous']);
});

it('names buttons for people', () => {
    expect(['pageDown', 'b', 'code:62'].map(buttonName)).toEqual(['Page Down', 'B', 'Button 62']);
});

describe('what was stored', () => {
    it('comes back', () => {
        const changed = { step: 5, buttons: { a: 'faster', b: 'next' } } as const;
        expect(parseRemote(JSON.stringify(changed))).toEqual(changed);
    });

    it.each([null, '', 'nonsense', '[]x', 'null', '7'])('is the default when it is %p', (raw) => {
        expect(parseRemote(raw)).toEqual(DEFAULT_REMOTE);
    });

    it('loses only what cannot be used', () => {
        expect(parseRemote('{"step":3,"buttons":{"up":"faster","down":"explode"}}')).toEqual({ step: 2, buttons: { up: 'faster' } });
        expect(parseRemote('{"step":10,"buttons":[1]}')).toEqual({ step: 10, buttons: DEFAULT_REMOTE.buttons });
    });
});

const editor = { min: 60, max: 240 };

it('moves a pattern until one of its tempos is at the end of the playlist', () => {
    expect(patternRoom([150, 110], { min: 90, max: 172 }, editor, 5)).toEqual({ down: 20, up: 20 });
});

it('lets a pattern that reaches past the playlist come in, from both sides', () => {
    expect(patternRoom([150, 110], { min: 128, max: 148 }, editor, 5)).toEqual({ down: 5, up: 20 });
    expect(patternRoom([180, 170], { min: 120, max: 150 }, editor, 5)).toEqual({ down: 50, up: 0 });
});

it('lets a pattern as wide as the playlist go one step each way', () => {
    expect(patternRoom([150, 110], { min: 108, max: 153 }, editor, 5)).toEqual({ down: 5, up: 5 });
    expect(patternRoom([150, 110], { min: 110, max: 150 }, editor, 5)).toEqual({ down: 5, up: 5 });
});

it('never moves a pattern past what its editor offers', () => {
    expect(patternRoom([230, 65], { min: 40, max: 260 }, editor, 5)).toEqual({ down: 5, up: 10 });
});

it('has no room for a pattern without a tempo', () => {
    expect(patternRoom([], { min: 90, max: 150 }, editor, 5)).toEqual({ down: 0, up: 0 });
});
