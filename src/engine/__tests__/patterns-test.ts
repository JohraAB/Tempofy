import {
    isTempoMode,
    isValidRestLength,
    isValidRestPattern,
    isValidTempoPattern,
    restPatternFromSingleLength,
    sameList,
    snapRestLength,
} from '../patterns';

describe('rest pattern', () => {
    it('accepts 1 to 6 rests', () => {
        expect(isValidRestPattern([20000])).toBe(true);
        expect(isValidRestPattern([20000, 20000, 60000])).toBe(true);
        expect(isValidRestPattern([5000, 5000, 5000, 5000, 5000, 5000])).toBe(true);
        expect(isValidRestPattern([])).toBe(false);
        expect(isValidRestPattern([5000, 5000, 5000, 5000, 5000, 5000, 5000])).toBe(false);
    });

    it('accepts a rest of 5 to 300 seconds in steps of 5', () => {
        expect(isValidRestLength(5000)).toBe(true);
        expect(isValidRestLength(300000)).toBe(true);
        expect(isValidRestLength(45000)).toBe(true);
        expect(isValidRestLength(0)).toBe(false);
        expect(isValidRestLength(4000)).toBe(false);
        expect(isValidRestLength(305000)).toBe(false);
        expect(isValidRestLength(7000)).toBe(false);
        expect(isValidRestLength(5000.5)).toBe(false);
        expect(isValidRestLength(NaN)).toBe(false);
        expect(isValidRestLength('5000')).toBe(false);
    });

    it('refuses a list with one bad rest, and anything that is not a list', () => {
        expect(isValidRestPattern([20000, 7000])).toBe(false);
        expect(isValidRestPattern(20000)).toBe(false);
        expect(isValidRestPattern(null)).toBe(false);
        expect(isValidRestPattern('[20000]')).toBe(false);
    });

    it('takes any length to the nearest one a pattern accepts', () => {
        expect(snapRestLength(5000)).toBe(5000);
        expect(snapRestLength(12000)).toBe(10000);
        expect(snapRestLength(13000)).toBe(15000);
        expect(snapRestLength(0)).toBe(5000);
        expect(snapRestLength(-4000)).toBe(5000);
        expect(snapRestLength(900000)).toBe(300000);
        expect(snapRestLength(NaN)).toBe(5000);
    });

    it('turns the old single rest length into a pattern of that one rest', () => {
        expect(restPatternFromSingleLength(5000)).toEqual([5000]);
        expect(restPatternFromSingleLength(20000)).toEqual([20000]);
        expect(restPatternFromSingleLength(2000)).toEqual([5000]);
        expect(isValidRestPattern(restPatternFromSingleLength(123456))).toBe(true);
    });
});

describe('tempo pattern', () => {
    it('accepts 2 to 6 steps of whole BPM', () => {
        expect(isValidTempoPattern([150, 110])).toBe(true);
        expect(isValidTempoPattern([150, 110, 150])).toBe(true);
        expect(isValidTempoPattern([110, 125, 140, 155, 140, 125])).toBe(true);
        expect(isValidTempoPattern([150, 150])).toBe(true);
        expect(isValidTempoPattern([150])).toBe(false);
        expect(isValidTempoPattern([])).toBe(false);
        expect(isValidTempoPattern([1, 2, 3, 4, 5, 6, 7])).toBe(false);
    });

    it('refuses a step that is not a usable tempo', () => {
        expect(isValidTempoPattern([150, 0])).toBe(false);
        expect(isValidTempoPattern([150, -110])).toBe(false);
        expect(isValidTempoPattern([150, 110.5])).toBe(false);
        expect(isValidTempoPattern([150, NaN])).toBe(false);
        expect(isValidTempoPattern([150, 301])).toBe(false);
        expect(isValidTempoPattern('150,110')).toBe(false);
    });

    it('knows the two tempo modes', () => {
        expect(isTempoMode('single')).toBe(true);
        expect(isTempoMode('pattern')).toBe(true);
        expect(isTempoMode('both')).toBe(false);
        expect(isTempoMode(1)).toBe(false);
    });
});

describe('sameList', () => {
    it('compares two lists entry by entry', () => {
        expect(sameList([1, 2], [1, 2])).toBe(true);
        expect(sameList([1, 2], [2, 1])).toBe(false);
        expect(sameList([1, 2], [1, 2, 3])).toBe(false);
        expect(sameList([], [])).toBe(true);
    });
});
