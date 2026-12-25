import { PlaybackControls, PlayerState, TrackObject } from '../../helpers/types';
import { Clock } from '../clock';
import { stepsFromTempos } from '../patterns';
import { EngineConfig, EngineOptions, PlaybackEngine, SEEK_SETTLE_MS, TrackSource } from '../engine';

// What the engine tests share: tracks, a fake Spotify, and an engine on
// Jest's fake timers.

export const track = (id: string, tempo: number | null = 120, duration_ms = 200000): TrackObject => ({
    id,
    uri: `spotify:track:${id}`,
    name: `Track ${id}`,
    artists: [{ name: 'Artist' }],
    duration_ms,
    tempo,
});

export const baseConfig: EngineConfig = {
    introSkipTime: 15000,
    outroSkipTime: 5000,
    autoSkipTime: 30000,
    timerMode: 'rest',
    afterRest: 'nextTrack',
    restPattern: [5000],
    bpmRange: 5,
    tempoMode: 'single',
    patternSteps: stepsFromTempos([150, 110]),
    trackTags: {},
    softTransitions: false,
};

/** The engine's clock on Jest's fake timers: `now` and the timers move together. */
export const fakeTimerClock: Clock = {
    now: () => Date.now(),
    setTimeout: (callback, ms) => setTimeout(callback, ms),
    clearTimeout: (handle) => clearTimeout(handle as ReturnType<typeof setTimeout>),
};

type CallName = 'playUri' | 'pause' | 'resume' | 'seek' | 'queue' | 'skipToNext';

const idOf = (uri: string) => uri.replace('spotify:track:', '');

/** A stand-in for Spotify: it records every command and keeps the state a command leaves behind. */
export const makePlayer = () => {
    /** Every command, in the order it was started: "play a", "pause", "seek 15000", "resume", "queue b". */
    const calls: string[] = [];
    const state = { uri: '', isPaused: true, position: 0, duration: 200000 };
    const queued: string[] = [];
    const held = new Map<CallName, { promise: Promise<void>; release: () => void }>();
    const failing = new Map<CallName, unknown>();
    const late = new Map<CallName, Promise<void>>();
    let inFlight = 0;
    let maxInFlight = 0;

    const invoke = async (name: CallName, label: string, effect: () => void) => {
        calls.push(label);
        inFlight++;
        maxInFlight = Math.max(maxInFlight, inFlight);
        try {
            await held.get(name)?.promise;
            if (failing.has(name)) {
                throw failing.get(name);
            }
            effect();
            await late.get(name);
        } finally {
            inFlight--;
        }
    };

    const playerState = (): PlayerState | undefined => (state.uri === '' ? undefined : {
        isPaused: state.isPaused,
        playbackPosition: state.position,
        track: { uri: state.uri, name: idOf(state.uri), duration: state.duration, artist: { name: 'Artist' } },
    });

    const controls: PlaybackControls = {
        playUri: uri => invoke('playUri', `play ${idOf(uri)}`, () => {
            state.uri = uri;
            state.isPaused = false;
            state.position = 0;
        }),
        pause: () => invoke('pause', 'pause', () => {
            state.isPaused = true;
        }),
        resume: () => invoke('resume', 'resume', () => {
            state.isPaused = false;
        }),
        seek: positionMs => invoke('seek', `seek ${positionMs}`, () => {
            state.position = positionMs;
        }),
        queue: uri => invoke('queue', `queue ${idOf(uri)}`, () => {
            queued.push(uri);
        }),
        getPlayerState: async () => playerState(),
        skipToNext: () => invoke('skipToNext', 'skip', () => {
            // With nothing in its queue Spotify starts the track over.
            state.uri = queued.shift() ?? state.uri;
            state.isPaused = false;
            state.position = 0;
        }),
        skipToPrevious: async () => undefined,
    };

    return {
        controls,
        calls,
        /** When the engine gave its signal. */
        signals: [] as number[],
        state,
        queued,
        /** Keeps every call of this kind open until `release()`. */
        hold: (name: CallName) => {
            let release = () => {};
            const promise = new Promise<void>((resolve) => {
                release = resolve;
            });
            held.set(name, { promise, release });
            return () => {
                held.delete(name);
                release();
            };
        },
        /** Calls of this kind do their work at once, but are not answered until `answer()`, or `answer(error)` for one that fails. */
        answerLate: (name: CallName) => {
            let answer: (error?: unknown) => void = () => {};
            late.set(name, new Promise<void>((resolve, reject) => {
                answer = (error) => {
                    late.delete(name);
                    if (error === undefined) {
                        resolve();
                    } else {
                        reject(error);
                    }
                };
            }));
            return (error?: unknown) => answer(error);
        },
        /** Makes every call of this kind fail until `succeed`. */
        fail: (name: CallName, error: unknown) => {
            failing.set(name, error);
        },
        succeed: (name: CallName) => {
            failing.delete(name);
        },
        maxInFlight: () => maxInFlight,
        playerState,
        /** The commands of one kind, e.g. every "play …". */
        callsOf: (prefix: string) => calls.filter(call => call.startsWith(prefix)),
    };
};

interface ReportedChange {
    uri?: string;
    isPaused?: boolean;
    position?: number;
}

export interface SetupOptions {
    config?: Partial<EngineConfig>;
    options?: Partial<EngineOptions>;
    /** With a fader that turns the sound down this long before a change. It is recorded with the commands: "lower", "raise". */
    leadMs?: number;
    /** Stands in for Math.random. The default never moves anything, so a shuffle keeps the order. */
    random?: () => number;
}

export const setup = ({ config, options, leadMs, random = () => 0.999 }: SetupOptions = {}) => {
    const player = makePlayer();
    const engine = new PlaybackEngine({
        player: player.controls,
        clock: fakeTimerClock,
        config: { ...baseConfig, softTransitions: leadMs !== undefined, ...config },
        fader: leadMs === undefined ? undefined : {
            leadMs,
            lower: () => { player.calls.push('lower'); },
            raise: () => { player.calls.push('raise'); },
        },
        options,
        random,
    });
    engine.setSignal(() => { player.signals.push(Date.now()); });
    /** Lets time pass, with everything that comes due on the way. */
    const advance = (ms: number) => jest.advanceTimersByTimeAsync(ms);
    /** Lets everything that is ready to run, run. */
    const flush = () => jest.advanceTimersByTimeAsync(0);
    /** Lets a cue get past the moment it waits before seeking. */
    const settleCue = () => jest.advanceTimersByTimeAsync(SEEK_SETTLE_MS);
    /** Spotify reports its state, as it does after any change. */
    const report = (change: ReportedChange = {}) => {
        if (change.uri !== undefined) player.state.uri = change.uri;
        if (change.isPaused !== undefined) player.state.isPaused = change.isPaused;
        if (change.position !== undefined) player.state.position = change.position;
        const state = player.playerState();
        if (state) {
            engine.handlePlayerState(state);
        }
    };
    /** A report of how it was a moment ago, that comes late: Spotify itself is not in that state any more. */
    const reportLate = (change: ReportedChange) => {
        const now = { ...player.state };
        report(change);
        Object.assign(player.state, now);
    };
    const snapshot = () => engine.getSnapshot();
    return { engine, player, advance, flush, settleCue, report, reportLate, snapshot };
};

export const sourceOf = (tracks: TrackObject[], id = 'playlist-1'): TrackSource => ({ id, tracks });
