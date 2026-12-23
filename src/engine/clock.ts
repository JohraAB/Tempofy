/**
 * The time the engine runs on. It is passed in, so the engine runs under Jest's
 * fake timers and never reads the system time by itself.
 */
export interface Clock {
    /** Milliseconds since the epoch. */
    now: () => number;
    setTimeout: (callback: () => void, ms: number) => unknown;
    clearTimeout: (handle: unknown) => void;
}

export const systemClock: Clock = {
    now: () => Date.now(),
    setTimeout: (callback, ms) => setTimeout(callback, ms),
    clearTimeout: (handle) => clearTimeout(handle as ReturnType<typeof setTimeout>),
};
