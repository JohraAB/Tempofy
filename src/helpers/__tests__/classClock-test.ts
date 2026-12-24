import AsyncStorage from '@react-native-async-storage/async-storage';
import { CLASS_BREAK_MS, createClassClock } from '../classClock';
import { formatClassTime, formatTimeOfDay } from '../useTeacherTime';

jest.mock('@react-native-async-storage/async-storage', () => jest.requireActual('@react-native-async-storage/async-storage/jest/async-storage-mock'));

const START = new Date('2026-12-24T18:00:00').getTime();
const MINUTE = 60000;

beforeEach(async () => {
    jest.useFakeTimers({ now: START });
    await AsyncStorage.clear();
});
afterEach(() => jest.useRealTimers());

describe('how long the class has gone on', () => {
    it('counts from the first music', async () => {
        const clock = createClassClock();
        await clock.load();
        expect(clock.getStartedAt()).toBeNull();
        await clock.begin();
        expect(clock.getStartedAt()).toBe(START);
    });

    it('goes on after a break, and starts over after a long one', async () => {
        const clock = createClassClock();
        await clock.begin();
        jest.setSystemTime(START + 30 * MINUTE);
        clock.note();
        jest.setSystemTime(START + 30 * MINUTE + CLASS_BREAK_MS);
        await clock.begin();
        expect(clock.getStartedAt()).toBe(START);

        const next = START + 31 * MINUTE + 2 * CLASS_BREAK_MS;
        jest.setSystemTime(next);
        await clock.begin();
        expect(clock.getStartedAt()).toBe(next);
    });

    it('goes on after the app was closed', async () => {
        await createClassClock().begin();
        jest.setSystemTime(START + 5 * MINUTE);
        const reopened = createClassClock();
        await reopened.begin();
        expect(reopened.getStartedAt()).toBe(START);
    });

    it('does not trust what cannot be right', async () => {
        for (const saved of ['nonsense', 'null', '{"startedAt":"x"}', JSON.stringify({ startedAt: START + MINUTE, lastMusicAt: START })]) {
            await AsyncStorage.setItem('@tempofy:class', saved);
            const clock = createClassClock();
            await clock.load();
            expect(clock.getStartedAt()).toBeNull();
        }
    });

    it('starts when the teacher says so, and tells who listens', async () => {
        const clock = createClassClock();
        await clock.begin();
        const listener = jest.fn();
        const unsubscribe = clock.subscribe(listener);
        jest.setSystemTime(START + 10 * MINUTE);
        clock.restart();
        expect(clock.getStartedAt()).toBe(START + 10 * MINUTE);
        expect(listener).toHaveBeenCalledTimes(1);
        unsubscribe();
        clock.restart();
        expect(listener).toHaveBeenCalledTimes(1);
    });
});

describe('the time in words', () => {
    it('writes the class time in minutes, and in hours from an hour on', () => {
        expect([0, 59999, 32 * MINUTE, 60 * MINUTE, 65 * MINUTE, -5].map(formatClassTime)).toEqual(['0 min', '0 min', '32 min', '1 h 00', '1 h 05', '0 min']);
    });

    it('leaves out AM and PM', () => {
        expect(formatTimeOfDay(new Date(START + 42 * MINUTE))).toMatch(/^(18|6)[:.]42$/);
    });
});
