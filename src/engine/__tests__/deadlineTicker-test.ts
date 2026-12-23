import { Deadline, DeadlineTicker } from '../deadlineTicker';
import { fakeTimerClock } from '../testing/harness';

const makeSource = (initial: Deadline) => {
    let deadline = initial;
    const listeners = new Set<() => void>();
    return {
        read: () => deadline,
        subscribe: (listener: () => void) => {
            listeners.add(listener);
            return () => {
                listeners.delete(listener);
            };
        },
        set: (next: Deadline) => {
            deadline = next;
            listeners.forEach(listener => listener());
        },
        listenerCount: () => listeners.size,
    };
};

beforeEach(() => {
    jest.useFakeTimers();
    jest.setSystemTime(new Date('2026-12-23T10:00:00Z'));
});

afterEach(() => {
    jest.useRealTimers();
});

describe('DeadlineTicker', () => {
    it('shows whole seconds, rounded up, and changes exactly when a second has passed', () => {
        const source = makeSource({ endsAt: Date.now() + 30000, remaining: null });
        const ticker = new DeadlineTicker(source.subscribe, source.read, fakeTimerClock);
        const listener = jest.fn();
        ticker.subscribe(listener);

        expect(ticker.getSnapshot()).toBe(30000);

        jest.advanceTimersByTime(999);
        expect(ticker.getSnapshot()).toBe(30000);
        expect(listener).not.toHaveBeenCalled();

        jest.advanceTimersByTime(1);
        expect(ticker.getSnapshot()).toBe(29000);
        expect(listener).toHaveBeenCalledTimes(1);

        jest.advanceTimersByTime(28000);
        expect(ticker.getSnapshot()).toBe(1000);

        jest.advanceTimersByTime(999);
        // The last second shows as 1 until the deadline itself.
        expect(ticker.getSnapshot()).toBe(1000);

        jest.advanceTimersByTime(1);
        expect(ticker.getSnapshot()).toBe(0);
    });

    it('goes by the deadline, not by counting: a deadline that is not on a whole second', () => {
        const source = makeSource({ endsAt: Date.now() + 2400, remaining: null });
        const ticker = new DeadlineTicker(source.subscribe, source.read, fakeTimerClock);
        ticker.subscribe(() => undefined);

        expect(ticker.getSnapshot()).toBe(3000);
        jest.advanceTimersByTime(400);
        expect(ticker.getSnapshot()).toBe(2000);
        jest.advanceTimersByTime(1000);
        expect(ticker.getSnapshot()).toBe(1000);
    });

    it('catches up after time passed with no timer firing', () => {
        const source = makeSource({ endsAt: Date.now() + 30000, remaining: null });
        const ticker = new DeadlineTicker(source.subscribe, source.read, fakeTimerClock);
        ticker.subscribe(() => undefined);

        jest.setSystemTime(Date.now() + 12500);
        ticker.refresh();

        expect(ticker.getSnapshot()).toBe(18000);
    });

    it('shows what is left of a countdown that stands still, and nothing when there is none', () => {
        const source = makeSource({ endsAt: null, remaining: 17400 });
        const ticker = new DeadlineTicker(source.subscribe, source.read, fakeTimerClock);
        const listener = jest.fn();
        ticker.subscribe(listener);

        expect(ticker.getSnapshot()).toBe(18000);
        jest.advanceTimersByTime(5000);
        expect(ticker.getSnapshot()).toBe(18000);

        source.set({ endsAt: null, remaining: null });
        expect(ticker.getSnapshot()).toBeNull();
        expect(listener).toHaveBeenCalledTimes(1);
    });

    it('follows the source when the deadline changes', () => {
        const source = makeSource({ endsAt: null, remaining: null });
        const ticker = new DeadlineTicker(source.subscribe, source.read, fakeTimerClock);
        ticker.subscribe(() => undefined);

        source.set({ endsAt: Date.now() + 5000, remaining: null });
        expect(ticker.getSnapshot()).toBe(5000);

        jest.advanceTimersByTime(2000);
        expect(ticker.getSnapshot()).toBe(3000);
    });

    it('stops its timer and lets go of the source when nobody listens', () => {
        const source = makeSource({ endsAt: Date.now() + 30000, remaining: null });
        const ticker = new DeadlineTicker(source.subscribe, source.read, fakeTimerClock);
        const unsubscribe = ticker.subscribe(() => undefined);
        expect(source.listenerCount()).toBe(1);

        unsubscribe();

        expect(source.listenerCount()).toBe(0);
        expect(jest.getTimerCount()).toBe(0);
    });
});
