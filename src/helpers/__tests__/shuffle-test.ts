import { shuffle } from '../data';

describe('shuffle', () => {
    afterEach(() => {
        jest.restoreAllMocks();
    });

    it('returns an empty array for an empty array', () => {
        expect(shuffle([])).toEqual([]);
    });

    it('leaves a single item where it is', () => {
        expect(shuffle(['a'])).toEqual(['a']);
    });

    it('keeps every item exactly once', () => {
        const items = Array.from({ length: 50 }, (_, i) => i);
        const result = shuffle([...items]);

        expect(result).toHaveLength(items.length);
        expect([...result].sort((a, b) => a - b)).toEqual(items);
    });

    it('keeps duplicates', () => {
        const result = shuffle(['a', 'a', 'b', 'b', 'b']);

        expect(result.filter(x => x === 'a')).toHaveLength(2);
        expect(result.filter(x => x === 'b')).toHaveLength(3);
    });

    it('shuffles in place and returns the same array', () => {
        const items = [1, 2, 3, 4];

        expect(shuffle(items)).toBe(items);
    });

    it('gives the order the random numbers dictate', () => {
        // Math.random() = 0 always picks index 0, so each step swaps the first
        // remaining item to the end: [1,2,3,4] -> [4,2,3,1] -> [3,2,4,1]
        // -> [2,3,4,1].
        jest.spyOn(Math, 'random').mockReturnValue(0);

        expect(shuffle([1, 2, 3, 4])).toEqual([2, 3, 4, 1]);
    });

    it('leaves the order alone when every pick is the last remaining item', () => {
        // Just under 1 always picks the item that is already in place.
        jest.spyOn(Math, 'random').mockReturnValue(0.999999);

        expect(shuffle([1, 2, 3, 4])).toEqual([1, 2, 3, 4]);
    });

    it('can put every item in every position', () => {
        const seen = [new Set<number>(), new Set<number>(), new Set<number>()];

        for (let i = 0; i < 200; i++) {
            shuffle([0, 1, 2]).forEach((item, position) => seen[position].add(item));
        }

        seen.forEach(items => expect(items.size).toBe(3));
    });
});
