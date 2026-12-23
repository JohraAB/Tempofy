import { track } from '../../engine/testing/harness';
import { closestTempo, isSavableTempo, tempoAdjustments, tempoLimits, tempoOf, withSavedTempos } from '../tempo';
import { filterByTempo } from '../trackSelection';

describe('tempoAdjustments', () => {
    it('halves, steps and doubles', () => {
        expect(tempoAdjustments(120)).toEqual({ half: 60, down: 119, up: 121, double: 240 });
    });

    it('gives nothing to do without a tempo', () => {
        expect(tempoAdjustments(0)).toEqual({ half: null, down: null, up: null, double: null });
    });

    it('stays between 40 and 240', () => {
        expect(tempoAdjustments(65)).toMatchObject({ half: null, double: 130 });
        expect(tempoAdjustments(40)).toMatchObject({ down: null, up: 41 });
        expect(tempoAdjustments(240)).toMatchObject({ up: null, down: 239, double: null });
    });

    it('lets a tempo outside the limits move back towards them', () => {
        expect(tempoAdjustments(30)).toEqual({ half: null, down: null, up: 31, double: 60 });
        expect(tempoAdjustments(260)).toEqual({ half: 130, down: 259, up: null, double: null });
    });
});

describe('isSavableTempo', () => {
    it.each([[40, true], [240, true], [39, false], [241, false], [0, false], [120.5, false], [NaN, false]])('%p: %p', (tempo, expected) => {
        expect(isSavableTempo(tempo)).toBe(expected);
    });
});

describe('saved tempos', () => {
    const a = track('a', 120);
    const b = track('b', 130);

    it('come before the tempo the track was loaded with', () => {
        expect(tempoOf(a, { a: { tempo: 126.7 } } as never)).toBe(126);
        expect(tempoOf(a, { a: { tempo: 'nonsense' } } as never)).toBe(120);
        const [first, second] = withSavedTempos([a, b], { a: { tempo: 126 } } as never);
        expect(first).toEqual({ ...a, tempo: 126 });
        expect(second).toBe(b);
    });
});

describe('the tempo control', () => {
    it('runs from the slowest track of the playlist to the fastest', () => {
        expect(tempoLimits([track('a', 120), track('b', 76), track('c', 170), track('d', null)])).toEqual({ min: 76, max: 170 });
        expect(tempoLimits([track('a', 48), track('b', 214)])).toEqual({ min: 48, max: 214 });
        expect(tempoLimits([track('a', 120)])).toEqual({ min: 120, max: 120 });
    });

    it('takes in the tracks at both ends when their tempo is not a whole number', () => {
        const tracks = [track('a', 76.4), track('b', 170.4)];
        const { min, max } = tempoLimits(tracks);
        expect(filterByTempo(tracks, min, 5).map(({ id }) => id)).toEqual(['a']);
        expect(filterByTempo(tracks, max, 5).map(({ id }) => id)).toEqual(['b']);
    });

    it('runs from 60 to 200 while no track has a tempo', () => {
        expect(tempoLimits([])).toEqual({ min: 60, max: 200 });
        expect(tempoLimits([track('a', null)])).toEqual({ min: 60, max: 200 });
    });

    it('finds the tempo nearest to a window without tracks', () => {
        const tracks = [track('a', 120), track('b', 150), track('c', null)];
        expect(closestTempo(tracks, 130, 5)).toBe(120);
        expect(closestTempo(tracks, 141, 5)).toBe(150);
        expect(closestTempo([track('c', null)], 130, 5)).toBeNull();
    });
});
