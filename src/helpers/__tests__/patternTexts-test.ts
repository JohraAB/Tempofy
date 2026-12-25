import { PatternStep } from '../../engine/patterns';
import { cutTag, placeText, shortPlaceText, spokenStep, stepAfter, stepAhead, stepTagNames, stepWindow } from '../patternTexts';

const step = (count: number, tempo: number | null, tag: string | null = null): PatternStep => ({ count, tempo, tag });
const names = stepTagNames(id => ({ h: 'Hard', b: 'Blues', x: 'Swing' })[id] ?? null, id => id === 'x' || id === 'unknown');

describe('the name of a tag', () => {
    it('is cut before the slash first', () => {
        expect(cutTag('Blues/Jazz', 16)).toBe('Blues/Jazz');
        expect(cutTag('Slow blues for later/Jazz', 12)).toBe('Slow b…/Jazz');
        expect(cutTag('Slow blues for later/Jazzy things at nine', 16)).toBe('…/Jazzy things…');
        expect(cutTag('Warm-up for everybody', 10)).toBe('Warm-up f…');
        ['Slow blues for later/Jazzy things at nine', 'A/Jazzy things at nine', 'Warm-up for everybody'].forEach((name) => {
            for (let max = 4; max < 45; max++) expect([...cutTag(name, max)].length).toBeLessThanOrEqual(max);
        });
    });

    it('never leaves half of a picture', () => {
        expect(cutTag('🎷🎷🎷🎷🎷🎷', 4)).toBe('🎷🎷🎷…');
    });

    it('says when it is deleted, and is no deleted one while the tags are being read', () => {
        expect(['h', 'x', 'unknown', 'late'].map(names)).toEqual(['Hard', 'Swing (deleted)', 'deleted tag', '…']);
    });
});

it('says a step to a screen reader', () => {
    expect([step(2, 90, 'h'), step(1, null, 'b'), step(1, 110), step(3, null)].map(each => spokenStep(each, names))).toEqual([
        '2 tracks at 90 BPM, Hard', '1 track, Blues', '1 track at 110 BPM', 'any 3 tracks',
    ]);
});

it('says where the pattern is, and leaves out the track where every step is one', () => {
    const place = { index: 0, turn: 2, turns: 2, step: step(2, 90) };
    expect(placeText(place, 3, false)).toBe('Step 1 of 3 · track 2 of 2');
    expect(placeText({ ...place, turn: 1, turns: 1 }, 2, true)).toBe('Step 1 of 2');
    expect(shortPlaceText(place, false)).toBe('Step 1, 2 of 2');
    expect(shortPlaceText({ ...place, turn: 1, turns: 1 }, true)).toBe('Step 1');
});

it('says what a step plays', () => {
    expect([step(2, 115, 'h'), step(1, null, 'b'), step(1, 115), step(2, null), step(1, null)].map(each => stepAhead(each, names, false))).toEqual([
        '2 at 115, Hard', '1 Blues', '1 at 115', '2 at any tempo', 'any track',
    ]);
    expect([step(1, 115), step(1, null, 'b'), step(1, null)].map(each => stepAhead(each, names, true))).toEqual(['115', 'Blues', 'any track']);
    expect([step(2, 115, 'h'), step(1, 90), step(1, null, 'b'), step(1, null)].map(each => stepWindow(each, 5, names))).toEqual(['115 to 120, Hard', '90 to 95', 'Blues', null]);
});

it('finds the next step with tracks, round the end', () => {
    const steps = [step(2, 90), step(1, 115), step(1, null, 'b')];
    expect(stepAfter(steps, 0, () => true)).toBe(steps[1]);
    expect(stepAfter(steps, 0, ({ tempo }) => tempo !== 115)).toBe(steps[2]);
    expect(stepAfter(steps, 2, () => true)).toBe(steps[0]);
    expect(stepAfter(steps, 0, () => false)).toBeNull();
    expect(stepAfter([steps[0]], 0, () => true)).toBeNull();
});
