import { isSavableTempo, tempoAdjustments } from '../tempo';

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
