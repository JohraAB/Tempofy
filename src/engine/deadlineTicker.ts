import { Clock } from './clock';

/** A point in time something counts down to, or what is left while it stands still. */
export interface Deadline {
    endsAt: number | null;
    remaining: number | null;
}

/**
 * Turns a deadline into the time left for a screen to show: a whole number of
 * seconds, in ms, rounded up, so 30 s shows as 30 until a full second has
 * passed and 1 shows until the deadline itself. It is worked out from the
 * deadline and the clock every time, never counted down, and it only wakes up
 * when the shown second changes. A store for React's useSyncExternalStore.
 */
export class DeadlineTicker {
    private value: number | null = null;
    private timer: unknown = null;
    private unsubscribe: (() => void) | null = null;
    private readonly listeners = new Set<() => void>();

    constructor(
        private readonly subscribeToSource: (listener: () => void) => () => void,
        private readonly read: () => Deadline,
        private readonly clock: Clock,
    ) {
        this.value = this.compute();
    }

    getSnapshot = (): number | null => this.value;

    subscribe = (listener: () => void): (() => void) => {
        this.listeners.add(listener);
        if (this.listeners.size === 1) {
            this.unsubscribe = this.subscribeToSource(this.refresh);
            this.refresh();
        }
        return () => {
            this.listeners.delete(listener);
            if (this.listeners.size === 0) {
                this.unsubscribe?.();
                this.unsubscribe = null;
                this.stop();
            }
        };
    };

    /** Looks at the deadline and the clock again: the source changed, a second passed, or the app came back. */
    refresh = (): void => {
        this.stop();
        const value = this.compute();
        const { endsAt } = this.read();
        if (endsAt !== null && this.listeners.size > 0) {
            const left = endsAt - this.clock.now();
            if (left > 0) {
                this.timer = this.clock.setTimeout(this.refresh, left % 1000 || 1000);
            }
        }
        if (value !== this.value) {
            this.value = value;
            this.listeners.forEach(listener => listener());
        }
    };

    private compute(): number | null {
        const { endsAt, remaining } = this.read();
        const left = endsAt !== null ? Math.max(0, endsAt - this.clock.now()) : remaining;
        return left === null ? null : Math.ceil(left / 1000) * 1000;
    }

    private stop(): void {
        if (this.timer !== null) {
            this.clock.clearTimeout(this.timer);
            this.timer = null;
        }
    }
}
