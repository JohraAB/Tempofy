import {
    hasTags,
    isPlainPattern,
    isSamePatternMoved,
    isTempoMode,
    isValidPatternSteps,
    isValidRestLength,
    isValidRestPattern,
    isValidTempoPattern,
    restPatternFromSingleLength,
    moveSteps,
    sameList,
    sameSteps,
    snapRestLength,
    stepsFromTempos,
    stepsUsing,
    temposOf,
    tracksPerRound,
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

describe('the steps of a pattern', () => {
    const steps = [{ count: 2, tempo: 90, tag: 'e' }, { count: 1, tempo: null, tag: 'b' }, { count: 1, tempo: 115, tag: null }];

    it('are 1 to 6, each with a count, a tempo or none, and a tag or none', () => {
        expect(isValidPatternSteps(steps)).toBe(true);
        expect(isValidPatternSteps([{ count: 9, tempo: null, tag: null }])).toBe(true);
        expect(isValidPatternSteps([])).toBe(false);
        expect(isValidPatternSteps(Array(7).fill(steps[0]))).toBe(false);
        expect(isValidPatternSteps([{ count: 0, tempo: 90, tag: null }])).toBe(false);
        expect(isValidPatternSteps([{ count: 1, tempo: 301, tag: null }])).toBe(false);
    });

    it('are made from tempos, and give them back', () => {
        expect(stepsFromTempos([150, 110])).toEqual([{ count: 1, tempo: 150, tag: null }, { count: 1, tempo: 110, tag: null }]);
        expect(temposOf(steps)).toEqual([90, 115]);
        expect(isPlainPattern(stepsFromTempos([150, 110]))).toBe(true);
        expect([isPlainPattern(steps), hasTags(steps), hasTags(stepsFromTempos([90]))]).toEqual([false, true, false]);
        expect(tracksPerRound(steps)).toBe(4);
        expect(stepsUsing(steps, ['b', 'x'])).toEqual([1]);
    });

    it('are moved where they have a tempo', () => {
        expect(temposOf(moveSteps(steps, 5))).toEqual([95, 120]);
        expect(isSamePatternMoved(steps, moveSteps(steps, 5))).toBe(true);
        expect(isSamePatternMoved(steps, steps.map(step => ({ ...step })))).toBe(true);
        expect(isSamePatternMoved([steps[1]], [steps[1]])).toBe(true);
    });

    it('are others when anything else changed', () => {
        const change = (index: number, by: object) => steps.map((step, at) => (at === index ? { ...step, ...by } : step));
        for (const other of [change(0, { count: 3 }), change(1, { tag: 'e' }), change(1, { tempo: 90 }), change(0, { tempo: null }), change(0, { tempo: 95 }), steps.slice(1)]) {
            expect(isSamePatternMoved(steps, other)).toBe(false);
            expect(sameSteps(steps, other)).toBe(false);
        }
    });
});
