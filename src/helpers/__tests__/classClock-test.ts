import AsyncStorage from '@react-native-async-storage/async-storage';
import { act, renderHook } from '@testing-library/react-native';
import { CLASS_BREAK_MS, createClassClock, useClassClock, useClassStart } from '../classClock';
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
        await clock.musicOn();
        expect(clock.getStartedAt()).toBe(START);
    });

    it('goes on after a break, and starts over after a long one', async () => {
        const clock = createClassClock();
        await clock.musicOn();
        jest.setSystemTime(START + 15 * MINUTE);
        clock.musicOff();
        jest.setSystemTime(START + 15 * MINUTE + CLASS_BREAK_MS);
        await clock.musicOn();
        expect(clock.getStartedAt()).toBe(START);

        const next = START + 16 * MINUTE + 2 * CLASS_BREAK_MS;
        jest.setSystemTime(next);
        await clock.musicOn();
        expect(clock.getStartedAt()).toBe(next);
    });

    it('is over after a long break, also before the next music', async () => {
        const clock = createClassClock();
        await clock.musicOn();
        jest.setSystemTime(START + CLASS_BREAK_MS + 1);
        expect(clock.getStartedAt()).toBeNull();
        // The app slept, and finds out only now that the music has stopped.
        clock.musicOff();
        expect(clock.getStartedAt()).toBeNull();
        await clock.musicOn();
        expect(clock.getStartedAt()).toBe(START + CLASS_BREAK_MS + 1);
    });

    it('goes on when the music did, while the app slept for longer than a break', async () => {
        const clock = createClassClock();
        await clock.musicOn();
        jest.setSystemTime(START + 2 * CLASS_BREAK_MS);
        clock.stillOn();
        expect(clock.getStartedAt()).toBe(START);
    });

    it('does not start a class when the app wakes up to music that has stopped', async () => {
        const { result, rerender } = await renderHook(({ on }: { on: boolean }) => {
            useClassClock(on);
            return useClassStart();
        }, { initialProps: { on: true } });
        await act(async () => { await jest.advanceTimersByTimeAsync(10 * MINUTE); });
        expect(result.current).toBe(START);

        // The next day: the timer is first, and then it is known that the music is off.
        jest.setSystemTime(START + 15 * 60 * MINUTE);
        await act(async () => { await jest.advanceTimersByTimeAsync(MINUTE); });
        await rerender({ on: false });
        await act(async () => { await jest.advanceTimersByTimeAsync(5 * MINUTE); });
        expect(result.current).toBeNull();

        const next = Date.now();
        await rerender({ on: true });
        await act(async () => { await jest.advanceTimersByTimeAsync(0); });
        expect(result.current).toBe(next);
    });

    it('goes on after the app was closed', async () => {
        await createClassClock().musicOn();
        jest.setSystemTime(START + 5 * MINUTE);
        const reopened = createClassClock();
        await reopened.musicOn();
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
        await clock.musicOn();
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
