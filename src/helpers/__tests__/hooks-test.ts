import { act, renderHook } from '@testing-library/react-native';
import { useInterval, useTempoCounter } from '../hooks';

const START = new Date('2026-01-01T12:00:00.000Z').getTime();

beforeEach(() => {
    jest.useFakeTimers();
    jest.setSystemTime(START);
});

afterEach(() => {
    jest.useRealTimers();
});

describe('useTempoCounter', () => {
    const setup = async () => {
        const { result } = await renderHook(() => useTempoCounter());

        // Each tap reads the state of the render before it, so every tap gets
        // its own act().
        const tapAt = async (msAfterStart: number) => {
            jest.setSystemTime(START + msAfterStart);
            await act(async () => {
                result.current.tap();
            });
        };

        return { result, tapAt };
    };

    it('starts at 0 bpm', async () => {
        const { result } = await setup();

        expect(result.current.bpm).toBe(0);
    });

    it('has no bpm after a single tap', async () => {
        const { result, tapAt } = await setup();

        await tapAt(0);

        expect(result.current.bpm).toBe(0);
    });

    it('gives 120 bpm for taps half a second apart', async () => {
        const { result, tapAt } = await setup();

        await tapAt(0);
        await tapAt(500);

        expect(result.current.bpm).toBe(120);
    });

    it('averages over every tap since the first', async () => {
        const { result, tapAt } = await setup();

        await tapAt(0);
        await tapAt(400);
        await tapAt(1000);
        // 2 intervals in 1000 ms
        expect(result.current.bpm).toBe(120);

        await tapAt(2000);
        // 3 intervals in 2000 ms
        expect(result.current.bpm).toBe(90);
    });

    it('rounds to two decimals', async () => {
        const { result, tapAt } = await setup();

        await tapAt(0);
        await tapAt(700);

        // 60000 / 700 = 85.714...
        expect(result.current.bpm).toBe(85.71);
    });

    it('starts over after a pause of more than 2 seconds, keeping the old bpm until the new count has one', async () => {
        const { result, tapAt } = await setup();

        await tapAt(0);
        await tapAt(500);
        expect(result.current.bpm).toBe(120);
        expect(result.current.taps).toBe(2);

        // 2001 ms after the previous tap: the first tap of a new count.
        await tapAt(2501);
        expect(result.current.bpm).toBe(120);
        expect(result.current.taps).toBe(1);

        // The next one gives the new tempo: 1 interval of 1000 ms.
        await tapAt(3501);
        expect(result.current.bpm).toBe(60);
        expect(result.current.taps).toBe(2);
    });

    it('starts over when the pause comes right after the first tap', async () => {
        const { result, tapAt } = await setup();

        await tapAt(0);
        await tapAt(5000);
        expect(result.current.bpm).toBe(0);

        await tapAt(5500);
        expect(result.current.bpm).toBe(120);
    });

    it('goes on counting when exactly 2 seconds have passed', async () => {
        const { result, tapAt } = await setup();

        await tapAt(0);
        await tapAt(1000);
        await tapAt(3000);

        // 2 intervals in 3000 ms
        expect(result.current.bpm).toBe(40);
    });

    it('counts taps that come before React has rendered', async () => {
        const { result } = await setup();

        await act(async () => {
            const { tap } = result.current;
            tap();
            jest.setSystemTime(START + 500);
            tap();
            jest.setSystemTime(START + 1000);
            tap();
        });

        expect(result.current.taps).toBe(3);
        expect(result.current.bpm).toBe(120);
    });

    it('ignores a second tap in the same millisecond', async () => {
        const { result, tapAt } = await setup();

        await tapAt(0);
        await tapAt(0);

        expect(result.current.bpm).toBe(0);
        expect(result.current.taps).toBe(1);
    });

    it('starts a new count after the bpm was set by hand', async () => {
        const { result, tapAt } = await setup();

        await tapAt(0);
        await tapAt(500);
        await act(async () => {
            result.current.setBpm(60);
        });
        expect(result.current.taps).toBe(0);

        await tapAt(1000);
        expect(result.current.bpm).toBe(60);
        await tapAt(1400);
        expect(result.current.bpm).toBe(150);
    });

    it('lets the caller set the bpm', async () => {
        const { result } = await setup();

        await act(async () => {
            result.current.setBpm(128);
        });

        expect(result.current.bpm).toBe(128);
    });
});

describe('useInterval', () => {
    it('calls the callback once per delay', async () => {
        const callback = jest.fn();
        await renderHook(() => useInterval(callback, 1000));

        expect(callback).not.toHaveBeenCalled();

        await act(async () => {
            jest.advanceTimersByTime(3500);
        });

        expect(callback).toHaveBeenCalledTimes(3);
    });

    it('does not run while the delay is null', async () => {
        const callback = jest.fn();
        await renderHook(() => useInterval(callback, null));

        await act(async () => {
            jest.advanceTimersByTime(10000);
        });

        expect(callback).not.toHaveBeenCalled();
    });

    it('stops when the delay becomes null and starts again when it is set', async () => {
        const callback = jest.fn();
        const { rerender } = await renderHook(
            ({ delay }: { delay: number | null }) => useInterval(callback, delay),
            { initialProps: { delay: 1000 as number | null } }
        );

        await act(async () => {
            jest.advanceTimersByTime(2000);
        });
        expect(callback).toHaveBeenCalledTimes(2);

        await rerender({ delay: null });
        await act(async () => {
            jest.advanceTimersByTime(5000);
        });
        expect(callback).toHaveBeenCalledTimes(2);

        await rerender({ delay: 500 });
        await act(async () => {
            jest.advanceTimersByTime(1000);
        });
        expect(callback).toHaveBeenCalledTimes(4);
    });

    it('calls the latest callback without restarting the interval', async () => {
        const first = jest.fn();
        const second = jest.fn();
        const { rerender } = await renderHook(
            ({ callback }: { callback: () => void }) => useInterval(callback, 1000),
            { initialProps: { callback: first } }
        );

        await act(async () => {
            jest.advanceTimersByTime(600);
        });
        await rerender({ callback: second });
        await act(async () => {
            jest.advanceTimersByTime(400);
        });

        expect(first).not.toHaveBeenCalled();
        expect(second).toHaveBeenCalledTimes(1);
    });

    it('stops when the component unmounts', async () => {
        const callback = jest.fn();
        const { unmount } = await renderHook(() => useInterval(callback, 1000));

        await unmount();
        await act(async () => {
            jest.advanceTimersByTime(5000);
        });

        expect(callback).not.toHaveBeenCalled();
    });
});
