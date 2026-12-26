import { PlaybackControls, PlayerState, TrackObject } from '../../helpers/types';
import { EngineConfig, EngineDeps, PlaybackEngine } from '../engine';
import { baseConfig } from './harness';

// A Spotify that plays: time passes, tracks end, its queue is used up, calls
// take a while, and its reports come a moment after the fact. On a clock of its
// own, so that a phone can be locked: Spotify plays on, and nothing of ours runs.

/** The same numbers every time. */
export const numbers = (seed: number) => {
    let state = seed * 7919 % 2147483647 || 1;
    return () => {
        state = state * 48271 % 2147483647;
        return state / 2147483647;
    };
};

interface Moment {
    at: number;
    /** Whether it is ours: JavaScript, which stands still while the phone is locked. */
    ours: boolean;
    run: () => void;
}

export interface SpotifyOptions {
    seed?: number;
    /** A report comes up to this long after what it tells. */
    reportDelay?: number;
    /** Spotify goes on to the next track this long before the end. */
    crossfade?: number;
    /** Every call without a connection waits for it, for this long at most. Otherwise asking for the state and queueing fail at once. */
    waits?: number;
}

/** Everything that is waiting for a promise gets its turn. */
const settle = () => new Promise<void>(resolve => setImmediate(resolve));

const idOf = (uri: string) => uri.replace('spotify:track:', '');

export class PlayingSpotify {
    now = 1_800_000_000_000;
    readonly queued: string[] = [];
    /** Every call, as "play a", "skip", "queue b". */
    readonly calls: string[] = [];
    /** What was heard: the track, from where to where, in seconds. */
    readonly heard: { id: string; from: number; to: number }[] = [];
    readonly random: () => number;
    onReport: (state: PlayerState) => void = () => {};
    /** The next so many calls of a kind fail. */
    readonly failing: Record<string, number> = {};
    /** Calls of a kind do their work as always, but are answered this much later. */
    readonly answersLate: Record<string, number> = {};
    /** Calls of a kind do their work only after this long. */
    readonly worksLate: Record<string, number> = {};
    /** That late answer is this error. */
    lateError: unknown = null;
    /** The next so many reports do not arrive. */
    losing = 0;
    private readonly durations = new Map<string, number>();
    private readonly options: Required<SpotifyOptions>;
    private uri = '';
    private isPaused = true;
    private position = 0;
    private since = this.now;
    private end: Moment | null = null;
    private moments: Moment[] = [];
    private isLocked = false;
    private isConnected = true;
    private lastReport = 0;
    private waiting: (() => void)[] = [];
    private isAsleep = false;

    constructor(options: SpotifyOptions = {}) {
        this.options = { seed: 1, reportDelay: 150, crossfade: 0, waits: 0, ...options };
        this.random = numbers(this.options.seed);
    }

    readonly clock: EngineDeps['clock'] = {
        now: () => this.now,
        setTimeout: (callback, ms) => this.after(ms, callback, true),
        clearTimeout: (moment) => {
            this.moments = this.moments.filter(other => other !== moment);
        },
    };

    readonly controls: PlaybackControls = {
        playUri: uri => this.call(`play ${idOf(uri)}`, () => this.moveTo(uri, 0, false)),
        pause: () => this.call('pause', () => this.moveTo(this.uri, this.at(), true)),
        resume: () => this.call('resume', () => this.moveTo(this.uri, this.at(), false)),
        seek: ms => this.call(`seek ${ms}`, () => this.moveTo(this.uri, ms, this.isPaused)),
        queue: uri => this.call(`queue ${idOf(uri)}`, () => {
            this.queued.push(uri);
            this.setEnd();
        }),
        skipToNext: () => this.call('skip', () => this.skip()),
        skipToPrevious: async () => undefined,
        getPlayerState: () => this.call('state', () => this.state()),
        peekPlayerState: () => (this.isConnected ? this.call('state', () => this.state() ?? null) : Promise.resolve(null)),
    };

    get on(): string {
        return idOf(this.uri);
    }

    get paused(): boolean {
        return this.isPaused;
    }

    /** Next on a headset or the lock screen. */
    skip(): void {
        this.moveTo(this.queued.shift() ?? this.uri, 0, false);
    }

    /** Something else is chosen in the Spotify app. */
    playElsewhere(uri: string): void {
        this.moveTo(uri, 0, false);
    }

    /** Pause and play on a headset or the lock screen. */
    toggle(): void {
        this.moveTo(this.uri, this.at(), !this.isPaused);
    }

    async run(ms: number): Promise<void> {
        const until = this.now + ms;
        await settle();
        for (;;) {
            const due = this.moments
                .filter(({ at, ours }) => at <= until && !(ours && this.isLocked))
                .reduce<Moment | null>((first, moment) => (first && first.at <= moment.at ? first : moment), null);
            if (!due) {
                break;
            }
            this.moments = this.moments.filter(moment => moment !== due);
            this.now = Math.max(this.now, due.at);
            due.run();
            await settle();
        }
        this.now = until;
    }

    /** The phone is locked: ours runs for a few seconds more, and then stands still. */
    async lock(engine: PlaybackEngine, ms: number, runsOn = 5000): Promise<void> {
        engine.leave();
        await this.run(runsOn);
        this.isLocked = true;
        this.isConnected = false;
        await this.run(ms);
    }

    /** The app is opened again. The connection comes back a little later: until then no call gets through. */
    async unlock(engine: PlaybackEngine, connectedAfter = 500, timersFirst = 0): Promise<void> {
        this.isLocked = false;
        this.connect(connectedAfter);
        if (timersFirst > 0) {
            // As on iOS: the timers wake up before the app is told that it is on the screen.
            await this.run(timersFirst);
        }
        engine.sync();
        await this.run(Math.max(0, connectedAfter - timersFirst) + 1000);
    }

    /** As `unlock`, but the system has put Spotify to sleep: only a call that wakes it brings the connection back. */
    unlockAsleep(engine: PlaybackEngine): void {
        this.isLocked = false;
        this.isAsleep = true;
        engine.sync();
    }

    private connect(ms: number): void {
        this.after(ms, () => {
            this.isConnected = true;
            this.waiting.splice(0).forEach(goOn => goOn());
            this.report();
        }, false);
    }

    /** The app is closed: whatever of ours was going on is gone. */
    close(): void {
        this.moments = this.moments.filter(({ ours }) => !ours);
        this.onReport = () => {};
        this.isLocked = false;
        this.isConnected = true;
    }

    /** What was heard for longer than a moment, as "a 0-200". */
    listened(least = 1): string[] {
        this.note();
        return this.heard.filter(({ from, to }) => to - from >= least).map(({ id, from, to }) => `${id} ${Math.round(from)}-${Math.round(to)}`);
    }

    /** An engine that plays `tracks` on this Spotify. */
    engine(tracks: readonly TrackObject[], config: Partial<EngineConfig> = {}, deps: Partial<EngineDeps> = {}): PlaybackEngine {
        tracks.forEach(({ uri, duration_ms }) => this.durations.set(uri, duration_ms ?? 200000));
        const engine = new PlaybackEngine({
            player: this.controls, clock: this.clock, config: { ...baseConfig, ...config }, random: this.random, ...deps,
        });
        this.onReport = state => engine.handlePlayerState(state);
        return engine;
    }

    /** Where in the track Spotify is, in ms. */
    at(): number {
        return this.isPaused ? this.position : this.position + this.now - this.since;
    }

    length(): number {
        return this.durations.get(this.uri) ?? 200000;
    }

    private after(ms: number, run: () => void, ours: boolean): Moment {
        const moment = { at: this.now + Math.max(ms, 0), run, ours };
        this.moments.push(moment);
        return moment;
    }

    private state(): PlayerState | undefined {
        return this.uri === '' ? undefined : {
            isPaused: this.isPaused,
            playbackPosition: this.at(),
            track: { uri: this.uri, name: this.on, duration: this.length(), artist: { name: 'Artist' } },
        };
    }

    private note(): void {
        if (!this.isPaused && this.at() > this.position) {
            const last = this.heard[this.heard.length - 1];
            const [from, to] = [this.position / 1000, this.at() / 1000];
            if (last?.id === this.on && last.to === from) {
                last.to = to;
            } else {
                this.heard.push({ id: this.on, from, to });
            }
        }
        this.position = this.at();
        this.since = this.now;
    }

    private moveTo(uri: string, position: number, isPaused: boolean): void {
        this.note();
        Object.assign(this, { uri, position, isPaused, since: this.now });
        this.setEnd();
        this.report();
    }

    private setEnd(): void {
        this.moments = this.moments.filter(moment => moment !== this.end);
        const early = this.queued.length > 0 ? this.options.crossfade : 0;
        this.end = this.isPaused ? null : this.after(this.length() - this.at() - early, () => {
            const next = this.queued.shift();
            // With nothing left it stops, at the start of the track.
            this.moveTo(next ?? this.uri, 0, next === undefined);
        }, false);
    }

    private report(): void {
        const state = this.state();
        if (!this.isConnected || !state) {
            return;
        }
        if (this.losing > 0) {
            this.losing--;
            return;
        }
        // In the order it happened.
        this.lastReport = Math.max(this.lastReport, this.now + 20 + this.random() * this.options.reportDelay);
        this.after(this.lastReport - this.now, () => {
            if (this.isConnected) {
                this.onReport(state);
            }
        }, true);
    }

    private call<T>(name: string, effect: () => T): Promise<T> {
        const [kind] = name.split(' ');
        // Asking and queueing do not wake Spotify. The other calls do, and wait for it.
        if (this.isAsleep && kind !== 'state' && kind !== 'queue' && kind !== 'pause') {
            this.isAsleep = false;
            this.connect(1500);
        }
        const isRefused = !this.options.waits && (kind === 'state' || kind === 'queue');
        if (!this.isConnected && !isRefused) {
            return new Promise<void>((resolve, reject) => {
                this.waiting.push(resolve);
                if (this.options.waits) {
                    this.after(this.options.waits, () => reject(new Error('Not connected')), true);
                }
            }).then(() => this.call(name, effect));
        }
        this.calls.push(name);
        if (!this.isConnected) {
            return kind === 'state' ? Promise.resolve(undefined as T) : Promise.reject(new Error('Not connected'));
        }
        const isFailing = (this.failing[kind] ?? 0) > 0;
        if (isFailing) {
            this.failing[kind]--;
        }
        const takes = 100 + this.random() * 200;
        return new Promise((resolve, reject) => {
            let result: T;
            const works = this.worksLate[kind] ?? 0;
            this.after(takes / 2 + works, () => {
                if (!isFailing) {
                    result = effect();
                }
            }, false);
            const late = this.answersLate[kind] ?? 0;
            const error = isFailing ? new Error(`No ${kind}`) : late > 0 ? this.lateError : null;
            this.after(takes + works + late, () => (error ? reject(error) : resolve(result)), true);
        });
    }
}
