import {
    buildTrackSelection,
    clampTempo,
    filterByTempo,
    matchesTempo,
    queueAfter,
    shuffle,
    sortByTempo,
    tempoBounds,
} from '../trackSelection';
import { TrackObject } from '../types';

const track = (id: string, tempo: number | null): TrackObject => ({
    id,
    uri: `spotify:track:${id}`,
    name: `Track ${id}`,
    artists: [{ name: 'Artist' }],
    duration_ms: 200000,
    tempo,
});

const ids = (tracks: TrackObject[]) => tracks.map(item => item.id);

// Slowest first, as the Tracks screen holds them.
const slow = track('slow', 99);
const low = track('low', 100);
const mid = track('mid', 103);
const high = track('high', 105);
const fast = track('fast', 106);
const unknown = track('unknown', null);
const playlist = [unknown, slow, low, mid, high, fast];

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

describe('matchesTempo', () => {
    it('includes both ends of the window, from the tempo to the tempo plus the range', () => {
        expect(matchesTempo(slow, 100, 5)).toBe(false);
        expect(matchesTempo(low, 100, 5)).toBe(true);
        expect(matchesTempo(mid, 100, 5)).toBe(true);
        expect(matchesTempo(high, 100, 5)).toBe(true);
        expect(matchesTempo(fast, 100, 5)).toBe(false);
    });

    it('matches every track when no tempo is chosen, unknown tempo included', () => {
        expect(matchesTempo(unknown, null, 5)).toBe(true);
        expect(matchesTempo(fast, null, 5)).toBe(true);
    });

    it('never matches a track of unknown tempo once a tempo is chosen', () => {
        expect(matchesTempo(unknown, 0, 500)).toBe(false);
    });

    it('matches only the exact tempo with a range of zero', () => {
        expect(matchesTempo(low, 100, 0)).toBe(true);
        expect(matchesTempo(mid, 100, 0)).toBe(false);
    });

    it('treats a negative or unusable range as zero', () => {
        expect(matchesTempo(low, 100, -5)).toBe(true);
        expect(matchesTempo(slow, 100, -5)).toBe(false);
        expect(matchesTempo(low, 100, NaN)).toBe(true);
        expect(matchesTempo(mid, 100, NaN)).toBe(false);
    });
});

describe('filterByTempo', () => {
    it('keeps the matching tracks in their order', () => {
        expect(ids(filterByTempo(playlist, 100, 5))).toEqual(['low', 'mid', 'high']);
    });

    it('returns every track when no tempo is chosen', () => {
        expect(filterByTempo(playlist, null, 5)).toEqual(playlist);
    });

    it('returns nothing for an empty playlist or a tempo no track has', () => {
        expect(filterByTempo([], 100, 5)).toEqual([]);
        expect(filterByTempo(playlist, 150, 5)).toEqual([]);
    });

    it('gives one list per step of a tempo pattern', () => {
        // What a tempo pattern needs: the tracks for each of its tempos in turn.
        const steps = [105, 99].map(tempo => ids(filterByTempo(playlist, tempo, 1)));

        expect(steps).toEqual([['high', 'fast'], ['slow', 'low']]);
    });
});

describe('buildTrackSelection', () => {
    afterEach(() => {
        jest.restoreAllMocks();
    });

    it('lists and queues the matching tracks in order when shuffle is off', () => {
        const selection = buildTrackSelection({ tracks: playlist, tempo: 100, range: 5, shuffle: false });

        expect(ids(selection.filtered)).toEqual(['low', 'mid', 'high']);
        expect(ids(selection.queue)).toEqual(['low', 'mid', 'high']);
    });

    it('lists and queues every track when no tempo is chosen', () => {
        const selection = buildTrackSelection({ tracks: playlist, tempo: null, range: 5, shuffle: false });

        expect(selection.filtered).toEqual(playlist);
        expect(selection.queue).toEqual(playlist);
    });

    it('shuffles the matching tracks, and only those, when shuffle is on', () => {
        // Math.random() = 0 turns [low, mid, high] into [mid, high, low].
        jest.spyOn(Math, 'random').mockReturnValue(0);

        const selection = buildTrackSelection({ tracks: playlist, tempo: 100, range: 5, shuffle: true });

        expect(ids(selection.filtered)).toEqual(['mid', 'high', 'low']);
        expect(ids(selection.queue)).toEqual(['mid', 'high', 'low']);
    });

    it('keeps every matching track exactly once when shuffling', () => {
        const selection = buildTrackSelection({ tracks: playlist, tempo: null, range: 5, shuffle: true });

        expect(ids(selection.queue).sort()).toEqual(ids(playlist).sort());
    });

    it('does not change the tracks it was given', () => {
        const tracks = [...playlist];

        buildTrackSelection({ tracks, tempo: null, range: 5, shuffle: true });

        expect(tracks).toEqual(playlist);
    });

    it('returns the list and the queue as separate arrays', () => {
        const selection = buildTrackSelection({ tracks: playlist, tempo: null, range: 5, shuffle: false });

        selection.queue.shift();

        expect(selection.filtered).toHaveLength(playlist.length);
    });

    it('gives an empty list and an empty queue when nothing matches', () => {
        expect(buildTrackSelection({ tracks: playlist, tempo: 150, range: 5, shuffle: true }))
            .toEqual({ filtered: [], queue: [] });
        expect(buildTrackSelection({ tracks: [], tempo: null, range: 5, shuffle: false }))
            .toEqual({ filtered: [], queue: [] });
    });
});

describe('queueAfter', () => {
    it('queues the tracks below the one that was picked', () => {
        expect(ids(queueAfter([low, mid, high], 0))).toEqual(['mid', 'high']);
        expect(ids(queueAfter([low, mid, high], 1))).toEqual(['high']);
    });

    it('queues nothing after the last track', () => {
        expect(queueAfter([low, mid, high], 2)).toEqual([]);
        expect(queueAfter([], 0)).toEqual([]);
    });
});

describe('sortByTempo', () => {
    it('sorts slowest first, unknown tempos before all, without changing the input', () => {
        const tracks = [fast, unknown, low, slow];

        expect(ids(sortByTempo(tracks))).toEqual(['unknown', 'slow', 'low', 'fast']);
        expect(ids(tracks)).toEqual(['fast', 'unknown', 'low', 'slow']);
    });
});

describe('tempoBounds and clampTempo', () => {
    it('finds the slowest and fastest known tempo', () => {
        expect(tempoBounds(playlist)).toEqual({ min: 99, max: 106 });
        expect(tempoBounds([mid])).toEqual({ min: 103, max: 103 });
    });

    it('has no bounds when no track has a tempo', () => {
        expect(tempoBounds([])).toBeNull();
        expect(tempoBounds([unknown, track('zero', 0)])).toBeNull();
    });

    it('keeps a tempo within the bounds', () => {
        const bounds = { min: 99, max: 106 };

        expect(clampTempo(98, bounds)).toBe(99);
        expect(clampTempo(107, bounds)).toBe(106);
        expect(clampTempo(102, bounds)).toBe(102);
    });
});
