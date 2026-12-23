import { filterByTempo, shuffle } from '../helpers/trackSelection';
import { AfterRest, PlaybackControls, PlayerState, TimerMode, TrackObject } from '../helpers/types';
import { Clock } from './clock';
import { codeOf, isConnectionError } from '../spotify/errors';
import { DEFAULT_REST_PATTERN, REST_PATTERN_LIMITS, TempoMode, sameList } from './patterns';
import { PlanEntry, TempoPlan } from './tempoPlan';

// The playback engine: what plays, for how long, and what comes next. A state
// machine in plain TypeScript, with no React in it. The player (Spotify) and
// the clock are passed in, so it runs under Jest's fake timers.
//
// Phases
//
//   idle       nothing is under the engine's control
//   starting   a track the user picked is being started, from its beginning
//   playing    a track plays and the countdown runs
//   resting    the rest between two parts; the music is paused
//   introSkip  a track is being cued past its intro: play, pause, seek, resume
//   paused     the instructor paused; the countdown stands still
//   error      a track could not be played; `retry()` tries it again
//
// Leaving a track at its outro is not a phase of its own, because nothing
// waits in it: it is a countdown that ends at the outro, and the next track
// follows, after a rest with Auto-rest, also when the same track was to go on.
//
// One command path
//
// Everything that drives the player goes through `run()`: the commands the
// screens call, the countdown reaching zero, and what the engine does about a
// change it sees in Spotify. A new command cancels the one in flight (it stops
// at its next step, and a wait such as a rest ends at once) and starts only
// when that one has unwound, so the steps of two commands are never mixed.
//
// Deadlines, not ticks
//
// A countdown and a rest are each one point in time. Timers only wake the
// engine up; whether the time has come is decided by comparing that point with
// the clock. So the countdown is exact, and after the app was in the
// background everything that came due meanwhile happens straight away.

export type EnginePhase = 'idle' | 'starting' | 'playing' | 'resting' | 'introSkip' | 'paused' | 'error';

/** What happens when the countdown reaches zero. */
export type CountdownEnd =
    /** Timer off: the countdown starts over and the track plays on. */
    | 'repeat'
    /** The next track, at once. */
    | 'nextTrack'
    /** A rest, then the next track. */
    | 'restThenNext'
    /** A rest, then the same track goes on. */
    | 'restThenSame';

export interface EngineConfig {
    /** Where a track starts when it is cued, in ms. */
    introSkipTime: number;
    /** How much of a track's end is never played, in ms. */
    outroSkipTime: number;
    /** How long each part plays, in ms. */
    autoSkipTime: number;
    timerMode: TimerMode;
    /** What follows a rest. */
    afterRest: AfterRest;
    /** The rests, in ms, in the order they are taken. */
    restPattern: readonly number[];
    /** Width of the tempo window, in BPM. */
    bpmRange: number;
    tempoMode: TempoMode;
    /** The tempo of each step of the tempo pattern, in BPM. */
    tempoPattern: readonly number[];
}

export interface EngineOptions {
    /**
     * Where the next track is cued around a rest. The owner decided on the start
     * of the rest (2026-12-23). Spotify can only start a track playing from its beginning, so
     * cueing it past its intro always lets a moment of it be heard:
     *
     *   'afterRest'    pause the current track, rest, then cue the next one.
     *                  The rest is silent from the start; the moment of sound
     *                  comes when the music is about to resume.
     *   'atRestStart'  cue the next track first, then rest with it paused at
     *                  its intro, then resume. The moment of sound comes at the
     *                  start of the rest; the music resumes cleanly, and the
     *                  now-playing screen shows the next track during the rest.
     */
    cueNextTrack: 'afterRest' | 'atRestStart';
    /**
     * ASSUMPTION (not confirmed by the owner). Under a tempo pattern, shuffle
     * shuffles the tracks within each step; the steps keep their order. When
     * false, shuffle has no effect on a pattern: each step plays its tracks in
     * the order of the playlist.
     */
    shuffleWithinTempoStep: boolean;
    /**
     * ASSUMPTION (not confirmed by the owner). A step of the tempo pattern
     * that has played all its tracks starts over. When false, such a step is
     * passed over like a step with no tracks, and the queue ends when every
     * step is used up.
     */
    restartExhaustedTempoStep: boolean;
}

export const DEFAULT_ENGINE_OPTIONS: EngineOptions = {
    cueNextTrack: 'atRestStart',
    shuffleWithinTempoStep: true,
    restartExhaustedTempoStep: true,
};

/** The playlist the queue is built from. */
export interface TrackSource {
    /** The playlist's id. */
    id: string;
    /** The playlist's name, for a screen to show. */
    name?: string;
    /** Every track of the playlist. */
    tracks: readonly TrackObject[];
}

export interface EngineSnapshot {
    phase: EnginePhase;
    /** The track the engine is playing, resting on or has paused. */
    currentTrack: TrackObject | undefined;
    /** The track being started or cued, while that is going on. */
    targetTrack: TrackObject | undefined;
    /** What plays after the current track, in order. */
    queue: TrackObject[];
    nextTrack: TrackObject | undefined;
    canSkipNext: boolean;
    canSkipPrevious: boolean;
    countdown: {
        /** When the countdown reaches zero, on the engine's clock; null when it is not running. */
        endsAt: number | null;
        /** What is left of a countdown that stands still (paused), in ms. */
        remaining: number | null;
        /** What the countdown started from, in ms. */
        total: number | null;
        endsWith: CountdownEnd | null;
    };
    /** The rest that is going on, or null. */
    rest: {
        endsAt: number;
        /** Length of this rest, in ms. */
        total: number;
        /** Which entry of the rest pattern this rest is. */
        index: number;
        /** What follows it. */
        then: 'nextTrack' | 'resume';
        /** The track that plays when the rest is over. */
        trackAfter: TrackObject | undefined;
        /** Whether that is a new track (true), or the one from before the rest goes on (false). */
        startsTrack: boolean;
    } | null;
    restPattern: {
        lengths: number[];
        /** Which entry the next rest will use. */
        nextIndex: number;
        /** Length of the next rest, in ms. */
        nextLength: number;
    };
    tempo: {
        mode: TempoMode;
        /** The tempo last chosen under one tempo, or null for none. */
        selected: number | null;
        /** Number of steps of the tempo pattern; 0 under one tempo. */
        stepCount: number;
        /** The step the current track was taken for, from 0, or null. */
        step: number | null;
        /** The tempo that applies to the current track: its step's, or the one tempo. */
        current: number | null;
        /** The step and tempo of the next track. */
        nextStep: number | null;
        next: number | null;
    };
    /** The playlist the queue comes from and which of its tracks match. */
    selection: {
        sourceId: string | null;
        sourceName: string | null;
        /** Every track of that playlist. */
        tracks: readonly TrackObject[];
        /** The one tempo the list was narrowed to, or null for every track. */
        tempo: number | null;
        /** The matching tracks: in playing order under one tempo, in playlist order under a pattern. */
        listed: TrackObject[];
        /** Every track of the playlist in the order it is played under one tempo: the playlist's own, or shuffled. */
        order: readonly TrackObject[];
        /** Whether Shuffle is on: from when it was pressed until the list is played in order again. */
        shuffled: boolean;
        /** Goes up every time the selection was rebuilt. */
        revision: number;
    };
    /**
     * Set in the error phase: the track that could not be played, and why.
     * `connection` is true when the reason is that Spotify could not be
     * reached, so a screen can offer to reconnect.
     */
    error: EngineError | null;
}

export interface EngineError {
    track: TrackObject;
    message: string;
    connection: boolean;
}

export interface EngineDeps {
    player: PlaybackControls;
    clock: Clock;
    config: EngineConfig;
    options?: Partial<EngineOptions>;
    /** Stands in for Math.random when shuffling. */
    random?: () => number;
    log?: (message: string, detail?: unknown) => void;
}

/** After play, the device refuses a seek for a moment. */
export const SEEK_SETTLE_MS = 50;
/**
 * After the engine switched track, Spotify still reports the track it left for
 * a moment. Until the new track is reported, or this long has passed, reports
 * of another track are not taken for a change made outside the app.
 */
export const TRACK_CHANGE_GUARD_MS = 6000;
/**
 * A jump back of at least this much on the same track is Spotify restarting
 * it for a "previous" pressed on a remote or headset.
 */
export const REMOTE_PREVIOUS_JUMP_MS = 3000;
/**
 * Spotify reports changes only, so how far a track has come is mostly worked
 * out from the time since the last report. That must be at least this far for
 * a report near the start to count as a restart: a track that stalls while it
 * loads is also reported twice near its start.
 */
export const RESTART_ESTIMATE_MS = 10000;
/**
 * The countdown ends at least this long before the track does, also with no
 * outro to skip. Otherwise Spotify reaches the end at the same moment and goes
 * on, or stops, by itself.
 */
export const MIN_OUTRO_MS = 1000;
/**
 * A countdown looked at this long after it ended means that the app was away.
 * The music may have been paused meanwhile, so Spotify is asked first.
 */
export const LATE_COUNTDOWN_MS = 3000;
/** The same, for a restart that is only suspected and leads to no skip. */
const EARLY_RESTART_MS = 1000;
/** Auto-skip that is switched on with less than this before the outro lets the track play to its end. */
const SHORTEST_PART_MS = 5000;
/**
 * How long a new command waits for a player call of the command it cancelled
 * before going ahead without it.
 */
export const CALL_ABANDON_MS = 4000;

/** How many tracks of ours in Spotify's queue are kept in mind; more than one only when unsure. */
const MAX_SEEDS = 3;

class Cancelled extends Error {
    constructor() {
        super('cancelled');
        this.name = 'Cancelled';
    }
}

interface Flow {
    /** Runs one player call. Throws Cancelled when a new command took over meanwhile. */
    call: <T>(fn: () => Promise<T>) => Promise<T>;
    /** Waits until the clock reaches `deadline`. Ends at once, with Cancelled, when a new command takes over. */
    sleepUntil: (deadline: number) => Promise<void>;
    /** Runs `fn` with the engine reacting to what Spotify reports, as it does between commands. */
    listening: <T>(fn: () => Promise<T>) => Promise<T>;
    /** Resolves once the player call this flow was cancelled in has finished, or was given up on. */
    drain: () => Promise<void>;
}

type FlowBody = (flow: Flow) => Promise<void>;
type Direction = 'forward' | 'back' | 'start';

interface Countdown {
    endsAt: number | null;
    remaining: number | null;
    total: number | null;
    /** The countdown ends at the track's outro, not after a full part. */
    capped: boolean;
}

interface Rest {
    endsAt: number;
    total: number;
    index: number;
    then: 'nextTrack' | 'resume';
    /** The next track is already cued and waits, paused, for the rest to end. */
    cued: boolean;
}

const NO_TRACKS: readonly TrackObject[] = [];

const NO_COUNTDOWN: Countdown = { endsAt: null, remaining: null, total: null, capped: false };

const describeError = (err: unknown): string => {
    if (err instanceof Error && err.message) {
        return err.message;
    }
    return typeof err === 'string' && err !== '' ? err : 'Unknown error';
};

export class PlaybackEngine {
    private readonly player: PlaybackControls;
    private readonly clock: Clock;
    private readonly options: EngineOptions;
    private readonly random: (() => number) | undefined;
    private readonly log: (message: string, detail?: unknown) => void;
    private config: EngineConfig;

    private phase: EnginePhase = 'idle';
    private current: PlanEntry | undefined;
    /** The entry being started or cued. */
    private target: PlanEntry | undefined;
    private upcoming: PlanEntry[] = [];
    private history: PlanEntry[] = [];
    private countdown: Countdown = NO_COUNTDOWN;
    private rest: Rest | null = null;
    /** Which entry of the rest pattern the next rest uses. */
    private restIndex = 0;
    private error: EngineError | null = null;
    /** What `retry()` does in the error phase. */
    private retryBody: FlowBody | null = null;
    /** The queued track that could not be played; Next passes over it. */
    private failedEntry: PlanEntry | null = null;
    /** The track of the error phase, for the screens; also when Next does not pass over it. */
    private failedOnScreen: PlanEntry | null = null;
    /** A track was picked: what was playing before it is not part of the new history. */
    private startsFresh = false;
    /** The engine itself moves back in the track Spotify is on: that report is not a "previous". */
    private ownJump: { uri: string; until: number } | null = null;

    private source: TrackSource | null = null;
    private selectedTempo: number | null = null;
    private selectionTempo: number | null = null;
    private listed: TrackObject[] = [];
    private revision = 0;
    /** Shuffle is on for this playlist. Under a tempo pattern it decides the order within a step. */
    private shuffled = false;
    /**
     * Every track of the playlist in the order it is played under one tempo.
     * A tempo only filters it, so that changing the tempo does not reorder
     * what is left, shuffled or not.
     */
    private order: readonly TrackObject[] = NO_TRACKS;
    private plan: TempoPlan | null = null;

    /**
     * The tracks of ours that Spotify's own queue may still hold, first in
     * first out. Spotify does not tell, so an entry that Spotify may have used
     * without the engine seeing it is doubtful: another may then be queued
     * after it. Normally there is one entry at most.
     */
    private seeds: { uri: string; doubtful: boolean }[] = [];
    /** What Spotify was on when the engine paused it after the last track, if not that track. */
    private stoppedOn: string | null = null;
    /** The track that was playing before the current one. */
    private leftUri: string | null = null;
    /** What Spotify last reported. */
    private observed: { uri: string; isPaused: boolean; position: number; at: number } | null = null;
    private guard: { uri: string; until: number } | null = null;
    /** The track the engine has just told Spotify to play, and whether Spotify has reported it since. */
    private awaited: { uri: string; arrived: boolean } | null = null;
    /** A report came while a command was driving the player, and has not been looked at. */
    private missed = false;
    /**
     * Set while the next track is cued ahead of a rest: what comes after the
     * cue. A button pressed in that moment changes it, so that the track does
     * not have to be started twice.
     */
    private cueBeforeRest: { then: 'rest' | 'start' | 'hold' } | null = null;
    /** The track that Next or Previous was pressed for, while it is being cued. */
    private steppedTo: PlanEntry | null = null;
    /** The track the timer goes to by itself, without a rest, while it is being cued. */
    private skippingTo: PlanEntry | null = null;

    private generation = 0;
    private tail: Promise<void> = Promise.resolve();
    /** Ends the wait the command in flight is in. */
    private abortWait: (() => void) | null = null;
    /** Looks at the clock again for the wait in flight. */
    private recheckWait: (() => void) | null = null;
    /** True while a command is driving the player: what Spotify reports then is the command's own doing. */
    private deaf = false;
    private countdownTimer: unknown = null;

    private snapshot: EngineSnapshot;
    private readonly listeners = new Set<() => void>();

    constructor(deps: EngineDeps) {
        this.player = deps.player;
        this.clock = deps.clock;
        this.config = deps.config;
        this.options = { ...DEFAULT_ENGINE_OPTIONS, ...deps.options };
        this.random = deps.random;
        this.log = deps.log ?? (() => undefined);
        this.snapshot = this.buildSnapshot();
    }

    // ---- Reading the engine -------------------------------------------------

    getSnapshot = (): EngineSnapshot => this.snapshot;

    subscribe = (listener: () => void): (() => void) => {
        this.listeners.add(listener);
        return () => {
            this.listeners.delete(listener);
        };
    };

    /**
     * How far the track on screen has come, in ms, worked out from what Spotify
     * last reported; null when Spotify is not on that track. It moves all the
     * time, so it is asked for and not part of the snapshot.
     */
    getPosition(): number | null {
        if (this.phase === 'error' && this.error) {
            // The track that could not be played does not move, whatever
            // Spotify is still doing with the one before it.
            return this.observed?.uri === this.error.track.uri ? this.observed.position : null;
        }
        const track = this.target?.track ?? this.current?.track;
        if (!this.observed || (track && this.observed.uri !== track.uri)) {
            return null;
        }
        return this.reachedPosition();
    }

    /** Resolves when no command is in flight. A rest in progress counts as in flight. */
    async settled(): Promise<void> {
        let seen: Promise<void>;
        do {
            seen = this.tail;
            await seen;
        } while (seen !== this.tail);
    }

    // ---- Settings -----------------------------------------------------------

    /** Takes new settings. A change to the tempo filter rebuilds the queue, wherever it was made. */
    configure(config: EngineConfig): void {
        const previous = this.config;
        this.config = config;
        if (!sameList(previous.restPattern, config.restPattern)) {
            this.restIndex = 0;
        }
        const modeChanged = previous.tempoMode !== config.tempoMode;
        const rangeChanged = previous.bpmRange !== config.bpmRange;
        const patternChanged = !sameList(previous.tempoPattern, config.tempoPattern);
        const filterChanged = config.tempoMode === 'pattern'
            ? modeChanged || rangeChanged || patternChanged
            : modeChanged || (rangeChanged && this.selectionTempo !== null);
        if (this.source && filterChanged) {
            this.rebuildQueue();
        }
        this.publish();
        if (previous.timerMode !== config.timerMode || previous.afterRest !== config.afterRest) {
            this.timerModeChanged(previous.timerMode);
        }
        this.seedSoon();
    }

    /** From now on, that is: a part or a rest that is running keeps its time, and what is cued for after a rest stays. */
    private timerModeChanged(previous: TimerMode): void {
        const playing = this.phase === 'playing';
        if ((!playing && this.phase !== 'paused') || this.deaf || !this.current) {
            return;
        }
        const { endsAt, remaining } = this.countdown;
        const left = endsAt !== null ? endsAt - this.clock.now() : remaining;
        if (left === null) {
            if (playing) {
                // The queue had run out and the track played on without a countdown.
                this.resumeCountdown();
            }
        } else if (previous === 'off' && this.config.timerMode === 'skip') {
            this.startWholePart(playing);
        } else if (previous === 'off') {
            // With the timer off the countdown does not look at the outro.
            const position = this.estimatePosition();
            const duration = this.currentDuration();
            if (duration - this.outro() - position < left) {
                this.setCountdown(position, duration, playing);
            }
        }
        this.publish();
        if (playing) {
            this.armCountdownTimer();
        }
    }

    /**
     * Auto-skip was switched on from off. What was left of the hidden round
     * could be a second, and the tap would then change the track: it gets a
     * whole part. With its outro here or close, the track plays to its end.
     */
    private startWholePart(playing: boolean): void {
        const position = this.estimatePosition();
        const duration = this.currentDuration();
        this.setCountdown(position, duration, playing);
        if (this.countdown.capped && (this.countdown.total ?? 0) < SHORTEST_PART_MS) {
            const total = Math.max(duration - MIN_OUTRO_MS - position, 0);
            this.countdown = playing
                ? { endsAt: this.clock.now() + total, remaining: null, total, capped: true }
                : { endsAt: null, remaining: total, total, capped: true };
        }
    }

    // ---- The track list and the tempo filter --------------------------------

    /**
     * A tempo was chosen for a playlist: the queue becomes that playlist's
     * matching tracks, in the order they were in. What is playing keeps playing.
     */
    chooseTempo(tempo: number | null, source: TrackSource): void {
        this.takeSource(source);
        this.selectedTempo = tempo;
        this.selectionTempo = tempo;
        this.rebuildQueue();
        this.publish();
        this.seedSoon();
    }

    /**
     * The one tempo was changed away from the track list (plus and minus on
     * the now-playing screen): the queue is rebuilt from the playlist it came
     * from. Under a tempo pattern the tempo is only remembered.
     */
    setTempo(tempo: number | null): void {
        this.selectedTempo = tempo;
        this.selectionTempo = tempo;
        if (this.source && this.config.tempoMode === 'single') {
            this.rebuildQueue();
        }
        this.publish();
        this.seedSoon();
    }

    /**
     * The tracks as they are known now, when saved tempos came or changed
     * after playback began. The queue stays as it is. Only when no track was
     * at the tempo is it built again, as one may be now; and not when that is
     * only the track that is on, which would leave nothing to go on to.
     */
    updateTracks(update: (tracks: readonly TrackObject[]) => readonly TrackObject[]): void {
        const source = this.source;
        const tracks = source && update(source.tracks);
        if (!source || !tracks || tracks.every((track, index) => track === source.tracks[index])) {
            return;
        }
        this.takeSource({ ...source, tracks });
        if (this.listed.length === 0) {
            const queued = this.upcoming;
            this.rebuildQueue();
            if (this.upcoming.length === 0 && queued.length > 0) {
                this.listed = [];
                this.upcoming = queued;
                this.keepQueue();
            }
        }
        this.publish();
        this.seedSoon();
    }

    /** The tracks come from `source` from now on. Shuffle stays on only within a playlist, and in the order it has. */
    private takeSource(source: TrackSource, shuffled = this.shuffled && source.id === this.source?.id): void {
        this.shuffled = shuffled;
        if (shuffled) {
            const known = new Map(this.order.map((track, index) => [track.id, index]));
            const place = (track: TrackObject) => known.get(track.id) ?? Infinity;
            const before = source.tracks.filter(track => place(track) !== Infinity).sort((a, b) => place(a) - place(b));
            this.order = [...before, ...shuffle(source.tracks.filter(track => place(track) === Infinity), this.random)];
        } else {
            this.order = source.tracks;
        }
        this.source = source;
    }

    // ---- Commands -----------------------------------------------------------

    /**
     * Plays a track the user picked, from its beginning. Under one tempo
     * `upcoming` is what plays after it; under a tempo pattern the pattern
     * goes on from the step after the track's. `step` is the step it was
     * picked for, which decides when more than one step has the track.
     */
    selectTrack(
        track: TrackObject,
        source: TrackSource,
        upcoming: readonly TrackObject[],
        tempo: number | null = null,
        listed?: readonly TrackObject[],
        step: number | null = null,
    ): void {
        // Under a pattern the rows are in the order of the steps, not shuffled.
        this.takeSource(source, this.config.tempoMode === 'pattern' ? false : undefined);
        this.restIndex = 0;
        this.history = [];
        this.startsFresh = true;
        // The list the track was picked from, and the tempo it was narrowed
        // to, become the selection: a tempo left over from another playlist
        // must not be applied to this one later.
        this.selectionTempo = tempo;
        this.listed = listed ? [...listed] : [track, ...upcoming];
        let entry: PlanEntry;
        if (this.config.tempoMode === 'pattern') {
            // It goes on with the rows below, and then from the top.
            const at = this.listed.findIndex(item => item.id === track.id);
            const inList = new Set(this.listed.map(item => item.id));
            const plan = this.makePlan(at === -1 ? source.tracks : [
                ...this.listed.slice(at),
                ...this.listed.slice(0, at),
                ...source.tracks.filter(item => !inList.has(item.id)),
            ]);
            entry = { track, step: plan.stepOf(track, step) };
            plan.markPlayed(track);
            plan.continueAfter(entry.step);
            this.plan = plan;
            this.upcoming = [];
            this.fillFromPlan(track.uri);
        } else {
            this.plan = null;
            entry = { track, step: null };
            this.upcoming = upcoming.map(item => ({ track: item, step: null }));
        }
        this.announce('starting', entry);
        this.run(flow => this.start(flow, entry));
    }

    /**
     * "Shuffle": shuffles the playlist, plays the first track the tempo filter
     * gives of it and queues the rest. With nothing to play, what is playing
     * and its queue are left alone.
     */
    playShuffled(source: TrackSource, tempo: number | null): void {
        // Another order each time.
        this.order = NO_TRACKS;
        this.playFromTop(source, tempo, true);
    }

    /** "Play": the same in the playlist's own order, which turns Shuffle off. */
    playInOrder(source: TrackSource, tempo: number | null): void {
        this.playFromTop(source, tempo, false);
    }

    private playFromTop(source: TrackSource, tempo: number | null, shuffled: boolean): void {
        this.takeSource(source, shuffled);
        this.selectionTempo = tempo;
        let first: PlanEntry | undefined;
        let rest: PlanEntry[] = [];
        if (this.config.tempoMode === 'pattern') {
            const plan = this.makePlan();
            this.listed = plan.matching(source.tracks);
            first = plan.take() ?? undefined;
            if (first) {
                this.plan = plan;
            }
        } else {
            this.listed = filterByTempo(this.order, tempo, this.config.bpmRange);
            const [head, ...tail] = this.listed;
            if (head) {
                this.plan = null;
                first = { track: head, step: null };
                rest = tail.map(track => ({ track, step: null }));
            }
        }
        this.revision++;
        if (!first) {
            this.publish();
            return;
        }
        const entry = first;
        this.restIndex = 0;
        this.history = [];
        this.startsFresh = true;
        this.upcoming = rest;
        this.fillFromPlan(entry.track.uri);
        this.announce('starting', entry);
        this.run(flow => this.start(flow, entry));
    }

    /**
     * Goes to the next track now, without a rest. During a rest, this ends the
     * rest. `otherwise` is played when the queue is empty.
     */
    next(otherwise?: TrackObject): void {
        if (this.phase === 'resting' && this.rest?.cued) {
            // The next track is already cued and waiting: Next starts it now.
            this.skipRest();
            return;
        }
        if (this.cueBeforeRest && this.phase === 'introSkip') {
            // The countdown has just ended and the next track is on its way.
            if (this.cueBeforeRest.then !== 'start') {
                // Next means that one, without the rest.
                this.cueBeforeRest.then = 'start';
                return;
            }
            // Pressed again: one track further.
            const waiting = this.upcoming[0];
            if (waiting && waiting === this.target) {
                if (this.upcoming.length < 2) {
                    return;
                }
                this.commit(waiting, 'forward');
            }
        }
        if (this.skippingTo && this.phase === 'introSkip' && this.target === this.skippingTo) {
            // The timer was just ahead of the button: Next means that track.
            // Pressed again, it is one track further.
            this.skippingTo = null;
            return;
        }
        const failed = this.phase === 'error' ? this.failedEntry : null;
        if (failed && this.upcoming[0]?.track.uri === failed.track.uri) {
            // Next after a track that could not be played passes over it.
            const kept = this.upcoming;
            this.upcoming = this.upcoming.slice(1);
            this.fillFromPlan(failed.track.uri);
            if (this.upcoming.length === 0) {
                // It was the last one: there is nothing to go on to.
                this.upcoming = kept;
                return;
            }
            this.failedEntry = null;
        }
        const back = this.history[this.history.length - 1];
        if (this.isSteppingTo(back)) {
            // Previous was pressed just before: this takes it back.
            this.commit(back, 'back');
        } else if (this.isSteppingTo(this.upcoming[0])) {
            // Pressed again before the track has started: one track further.
            if (this.upcoming.length < 2) {
                return;
            }
            this.commit(this.upcoming[0], 'forward');
        }
        const entry = this.upcoming[0] ?? (otherwise && { track: otherwise, step: null });
        if (!entry) {
            return;
        }
        this.steppedTo = entry;
        this.announce('introSkip', entry);
        this.run(flow => this.cue(flow, entry, 'forward', true).then(() => undefined));
    }

    /** Goes back to the track played before this one. */
    previous(): void {
        const last = this.history[this.history.length - 1];
        if (this.isSteppingTo(this.upcoming[0])) {
            // Next was pressed just before: this takes it back.
            this.commit(this.upcoming[0], 'forward');
        } else if (this.isSteppingTo(last)) {
            // Pressed again before the track has started: one track further back.
            if (this.history.length < 2) {
                return;
            }
            this.commit(last, 'back');
        }
        const entry = this.history[this.history.length - 1];
        if (!entry) {
            return;
        }
        this.steppedTo = entry;
        this.announce('introSkip', entry);
        this.run(flow => this.cue(flow, entry, 'back', true).then(() => undefined));
    }

    private isSteppingTo(entry: PlanEntry | undefined): boolean {
        return entry !== undefined && this.phase === 'introSkip' && this.target === entry && this.steppedTo === entry;
    }

    /**
     * Shows what a command is going to do from the moment it is given. The
     * command itself may have to wait for the one it cancels, and a button
     * pressed meanwhile must not act on the state that is being left.
     */
    private announce(phase: 'starting' | 'introSkip', entry: PlanEntry): void {
        this.phase = phase;
        this.target = entry;
        this.clearError();
        this.rest = null;
        this.countdown = NO_COUNTDOWN;
        this.publish();
    }

    /** The one play and pause button. What it does depends on the phase. */
    togglePlayPause(): void {
        switch (this.phase) {
            case 'resting':
                this.holdRest();
                return;
            case 'playing':
                this.pause();
                return;
            case 'paused':
                this.resume();
                return;
            case 'error':
                this.retry();
                return;
            case 'idle':
                // Spotify is playing something the engine did not start.
                this.run(async (flow) => {
                    const paused = this.observed?.isPaused ?? false;
                    await this.attempt(flow.call(() => (paused ? this.player.resume() : this.player.pause())), 'play or pause');
                });
                return;
            default:
                // A track is being started or cued: that takes a moment and is
                // not interrupted halfway. Ahead of a rest the music is about
                // to stop anyway: it stays paused, as during the rest itself.
                if (this.cueBeforeRest) {
                    this.cueBeforeRest.then = this.cueBeforeRest.then === 'hold' ? 'rest' : 'hold';
                }
                return;
        }
    }

    pause(): void {
        if (this.phase !== 'playing') {
            return;
        }
        this.run(async (flow) => {
            try {
                await flow.call(() => this.player.pause());
            } catch (err) {
                this.rethrowCancelled(err);
                this.log('pause failed', err);
                return;
            }
            if (this.phase === 'playing') {
                this.freezeCountdown();
                this.phase = 'paused';
                this.publish();
            }
        });
    }

    resume(): void {
        if (this.phase !== 'paused') {
            return;
        }
        this.run(flow => this.resumeCurrent(flow));
    }

    /**
     * The instructor takes over during a rest: the music stays paused when the
     * rest was to end, until they press play. When the rest was before the
     * next track, that track is cued and waits, paused.
     */
    holdRest(): void {
        if (this.phase !== 'resting' || !this.rest) {
            return;
        }
        this.run(async (flow) => {
            const rest = this.rest;
            if (this.phase !== 'resting' || !rest) {
                this.stabilise();
                return;
            }
            await this.keepQuiet(flow);
            this.rest = null;
            const next = rest.then === 'nextTrack' ? this.upcoming[0] : undefined;
            if (next) {
                await this.cue(flow, next, 'forward', false);
                return;
            }
            if (rest.cued) {
                this.holdCued();
                return;
            }
            if (this.countdown.remaining === null) {
                const state = await this.attempt(flow.call(() => this.player.getPlayerState()), 'read the player');
                this.setCountdown(
                    state?.playbackPosition ?? this.estimatePosition(),
                    state?.track.duration ?? this.current?.track.duration_ms,
                    false,
                );
            }
            this.phase = 'paused';
            this.publish();
        });
    }

    /** Ends the rest now and goes on with what was to follow it. */
    skipRest(): void {
        if (this.phase !== 'resting' || !this.rest) {
            return;
        }
        this.run(async (flow) => {
            if (this.phase !== 'resting' || !this.rest) {
                this.stabilise();
                return;
            }
            await this.afterRest(flow, this.rest.then);
        });
    }

    /**
     * Makes the rest that is going on longer by `ms`. Only this rest: the
     * rest pattern is not changed. A rest never has more than 300 s left.
     */
    extendRest(ms: number): void {
        const running = this.rest;
        if (this.phase !== 'resting' || !running || !(ms > 0)) {
            return;
        }
        // The new end is set here and now, so that two of these in a row both
        // count; the command that follows only waits for it.
        const endsAt = Math.min(running.endsAt + ms, this.clock.now() + REST_PATTERN_LIMITS.maxLength);
        this.rest = { ...running, endsAt, total: running.total + Math.max(0, endsAt - running.endsAt) };
        this.publish();
        this.run(async (flow) => {
            if (this.phase !== 'resting' || !this.rest) {
                this.stabilise();
                return;
            }
            await this.keepQuiet(flow);
            await this.finishRest(flow);
        });
    }

    /**
     * The rest goes on, or the music is to stay paused after it. It may have
     * started all the same: by a play on a remote, or by the resume at the end
     * of the rest that this command cancelled.
     */
    private async keepQuiet(flow: Flow): Promise<void> {
        const state = await this.attempt(flow.call(() => this.player.getPlayerState()), 'read the player');
        if (!(state ?? this.observed)?.isPaused) {
            await this.attempt(flow.call(() => this.player.pause()), 'pause for the rest');
        }
    }

    /** Tries again what failed. */
    retry(): void {
        const body = this.retryBody;
        if (this.phase !== 'error' || !body) {
            return;
        }
        this.run(body);
    }

    /**
     * The session ended (signed out, or Spotify no longer accepts it): stops
     * whatever is in flight and forgets everything. Nothing of the old
     * account's playback is left, and no timer or command goes on.
     */
    reset(): void {
        this.generation++;
        this.interruptWait();
        this.stopCountdownTimer();
        this.deaf = false;
        this.phase = 'idle';
        this.current = undefined;
        this.target = undefined;
        this.upcoming = [];
        this.history = [];
        this.countdown = NO_COUNTDOWN;
        this.rest = null;
        this.restIndex = 0;
        this.clearError();
        this.startsFresh = false;
        this.ownJump = null;
        this.source = null;
        this.shuffled = false;
        this.order = NO_TRACKS;
        this.selectedTempo = null;
        this.selectionTempo = null;
        this.listed = [];
        this.revision++;
        this.plan = null;
        this.seeds = [];
        this.leftUri = null;
        this.observed = null;
        this.guard = null;
        this.missed = false;
        this.awaited = null;
        this.steppedTo = null;
        this.publish();
    }

    /** The app is in front again: whatever came due while it was away happens now. */
    sync(): void {
        this.recheckWait?.();
        if (!this.deaf) {
            this.armCountdownTimer();
        }
    }

    // ---- What Spotify reports -----------------------------------------------

    /** Takes a player state from Spotify: a pause or play pressed elsewhere, or another track. */
    handlePlayerState(state: PlayerState): void {
        const before = this.observed;
        const uri = state.track.uri;
        // Worked out before the new report takes the place of the old one.
        const reached = this.reachedPosition();
        this.observed = { uri, isPaused: state.isPaused, position: state.playbackPosition, at: this.clock.now() };
        const current = this.current;
        if (this.awaited?.uri === uri) {
            this.awaited.arrived = true;
        }
        if (uri !== current?.track.uri && uri !== this.target?.track.uri && uri !== this.leftUri && !this.mayBeQueued(uri)) {
            // Spotify plays its queue before anything else, so ours may be
            // used up by now. Or this was ahead of it, or picked by hand.
            this.doubtSeeds();
        }
        const sameTrackBefore = before !== null && before.uri === uri;
        const wentBack = sameTrackBefore && (
            state.playbackPosition < before.position - REMOTE_PREVIOUS_JUMP_MS
            || (reached >= RESTART_ESTIMATE_MS && state.playbackPosition < reached - REMOTE_PREVIOUS_JUMP_MS)
        );
        const atStart = state.playbackPosition < REMOTE_PREVIOUS_JUMP_MS;
        if (sameTrackBefore && atStart && state.isPaused && wentBack) {
            // The track played out and Spotify stopped: its queue is empty.
            this.doubtSeeds();
        }
        const maybeRestarted = sameTrackBefore && atStart && !state.isPaused && !before.isPaused && !wentBack
            && this.mayBeQueued(uri) && state.playbackPosition < reached - EARLY_RESTART_MS;
        if (maybeRestarted) {
            // Early in the track, so it is either loading slowly or was taken
            // from the queue.
            this.doubtSeeds();
        }
        // To the start, that is: somebody moving back within the track in
        // Spotify is not a restart.
        let jumpedBack = wentBack && atStart;
        if (wentBack && this.ownJump) {
            // The engine started the same track again, or moved back to its
            // intro. Counted also while a command runs, so that it covers one
            // jump and no more.
            jumpedBack = jumpedBack && (this.ownJump.uri !== uri || this.clock.now() >= this.ownJump.until);
            this.ownJump = null;
        }
        if (this.guard?.uri === uri) {
            // The track the engine switched to is confirmed.
            this.guard = null;
        }
        if (this.deaf) {
            this.missed = true;
            if (jumpedBack && !state.isPaused) {
                this.takeSeed(uri);
            }
            return;
        }
        if (this.noticeOtherTrack(reached) || !current || this.phase === 'idle' || this.phase === 'error'
            || uri !== current.track.uri) {
            return;
        }
        if (this.phase === 'resting') {
            if (!state.isPaused && (jumpedBack || (sameTrackBefore && before.isPaused))) {
                this.checkRest(jumpedBack);
            }
            return;
        }
        if (state.isPaused && wentBack && atStart && this.endedAtCountdown(reached)) {
            this.run(flow => this.countdownReached(flow));
            return;
        }
        if (state.isPaused && this.phase === 'playing') {
            this.stopCountdownTimer();
            this.freezeCountdown();
            this.phase = 'paused';
            this.publish();
        } else if (!state.isPaused && this.phase === 'paused') {
            this.resumeCountdown(state.playbackPosition, state.track.duration);
            this.phase = 'playing';
            this.publish();
            this.armCountdownTimer();
            if (!jumpedBack) {
                this.seedSoon();
            }
        }
        if (maybeRestarted) {
            // So that the next press has somewhere to go.
            this.seedSoon();
        }
        // A track that stops at its end is also reported at its start, but paused.
        if (jumpedBack && !state.isPaused) {
            if (this.endedAtCountdown(reached)) {
                this.takeSeed(uri);
                this.run(flow => this.countdownReached(flow));
                return;
            }
            const atItsEnd = reached >= this.currentDuration() - REMOTE_PREVIOUS_JUMP_MS;
            if (this.takeSeed(uri)) {
                // This very track was also the one of ours in Spotify's queue
                // (the engine reached it by itself, and the queue cannot be
                // edited). Spotify starting it from the top is then what
                // "next" on a remote does, and cannot be told from "previous":
                // it is taken for the far more common "next".
                if (this.upcoming.length > 0) {
                    this.next();
                } else if (atItsEnd) {
                    // The last track played out, and Spotify began it again.
                    this.run(flow => this.endOfQueue(flow));
                }
                // Otherwise it starts over, which is what Spotify does for
                // either button when there is nothing else.
            } else if (!atItsEnd) {
                // Spotify restarted the track: "previous" on a remote. Spotify
                // cannot go back from a track played on its own, so go back
                // through the engine's own history.
                this.previous();
            }
        }
    }

    /**
     * Reacts when Spotify is on another track than the engine. Looked at when
     * a report comes in, and when a command stops driving the player and one
     * came in meanwhile.
     *
     * @param reached how far the track before had come, when known
     * @returns whether Spotify is on another track
     */
    private noticeOtherTrack(reached = 0): boolean {
        this.missed = false;
        const { observed, current } = this;
        if (!observed || !current || this.phase === 'idle' || this.phase === 'error' || observed.uri === current.track.uri) {
            return false;
        }
        if (this.guard) {
            if (this.clock.now() < this.guard.until) {
                // Still a report of the track the engine just left.
                return true;
            }
            this.guard = null;
        }
        if (this.phase === 'paused' && observed.isPaused && observed.uri === this.stoppedOn) {
            // Our own pause after the last track, and nobody's choice.
            this.takeSeed(observed.uri);
        } else if (this.endedAtCountdown(reached) || this.partIsOverdue(observed)) {
            this.takeSeed(observed.uri);
            this.run(flow => this.countdownReached(flow));
        } else if (this.phase !== 'resting') {
            this.followOutsideChange(observed.uri, observed.isPaused);
        } else if (observed.isPaused) {
            this.wentOnBeforeRest(observed.uri);
        } else {
            this.checkRest(false);
        }
        return true;
    }

    /**
     * The track played out just as its countdown was to end (with no outro to
     * skip the two come together), and Spotify was first: what the countdown
     * leads to still has to come.
     */
    private endedAtCountdown(reached: number): boolean {
        return this.phase === 'playing' && this.countdown.endsAt !== null && this.countdown.capped
            && this.config.timerMode !== 'off'
            && reached >= this.currentDuration() - REMOTE_PREVIOUS_JUMP_MS;
    }

    /**
     * The app was away past the end of the part, and Spotify went on by
     * itself, maybe to a track left in its queue. Nobody pressed anything, so
     * what the countdown leads to follows. Our own next track is where it
     * leads to already. After the last track something that is not from this
     * playlist is left alone: it was picked in Spotify.
     */
    private partIsOverdue({ uri, isPaused }: { uri: string; isPaused: boolean }): boolean {
        return this.phase === 'playing' && !isPaused && this.config.timerMode !== 'off' && this.isCountdownLate()
            && uri !== this.upcoming[0]?.track.uri
            && (this.upcoming.length > 0 || this.mayBeQueued(uri) || (this.source?.tracks.some(track => track.uri === uri) ?? false));
    }

    /**
     * Spotify had gone on to another track by itself before the rest paused it
     * (the app was in the background). Nobody pressed anything: the rest goes
     * on, and what follows it starts the right track.
     */
    private wentOnBeforeRest(uri: string): void {
        this.takeSeed(uri);
    }

    /**
     * Spotify reported during a rest that the music plays. Either somebody
     * pressed something on a remote or headset, or the report is from before
     * the pause and comes late. Spotify is asked which.
     */
    private checkRest(jumpedBack: boolean): void {
        this.run(async (flow) => {
            const { rest, current } = this;
            if (this.phase !== 'resting' || !rest || !current) {
                this.stabilise();
                return;
            }
            const state = await this.attempt(flow.call(() => this.player.getPlayerState()), 'read the player');
            const uri = state?.track.uri ?? this.observed?.uri ?? current.track.uri;
            // A track that waits at an intro of a few seconds does not jump far
            // when it starts over, but play would have gone on from the intro.
            const restarted = jumpedBack || (rest.cued && state !== undefined
                && state.playbackPosition < this.config.introSkipTime - EARLY_RESTART_MS);
            if (state?.isPaused ?? this.observed?.isPaused ?? true) {
                if (uri !== current.track.uri || jumpedBack) {
                    this.wentOnBeforeRest(uri);
                }
                await this.finishRest(flow);
            } else if (uri !== current.track.uri && rest.cued
                && (this.mayBeQueued(uri) || this.history[this.history.length - 1]?.track.uri !== uri)) {
                // "Next", which led to an older track in Spotify's queue or to
                // something that is not ours. Ours is the one that waits.
                this.takeSeed(uri);
                await this.resumeAfterRest(flow);
            } else if (uri !== current.track.uri) {
                this.followOutsideChange(uri, false);
            } else if (restarted && this.mayBeQueued(uri) && (rest.cued || this.upcoming.length > 0)) {
                // "Next": Spotify took this very track from its queue.
                this.takeSeed(uri);
                if (rest.cued) {
                    // It is the one that was waiting to start.
                    await this.land(flow, current, 'start', false);
                } else {
                    this.next();
                }
            } else if (restarted && !this.takeSeed(uri) && this.history.length > 0) {
                this.previous();
            } else {
                // Play: the instructor takes over. The music is paused again
                // and stays so until they press play once more.
                this.holdRest();
            }
        });
    }

    // ---- The command path ---------------------------------------------------

    private run(body: FlowBody): void {
        const generation = ++this.generation;
        this.cueBeforeRest = null;
        this.skippingTo = null;
        this.deaf = true;
        this.stopCountdownTimer();
        this.interruptWait();
        const previous = this.tail;
        this.tail = (async () => {
            await previous;
            if (generation !== this.generation) {
                return;
            }
            const flow = this.makeFlow(generation);
            try {
                await body(flow);
            } catch (err) {
                if (!(err instanceof Cancelled)) {
                    this.log('command failed', err);
                    if (generation === this.generation) {
                        this.stabilise();
                    }
                }
            } finally {
                await flow.drain();
                if (generation === this.generation) {
                    this.deaf = false;
                    if (this.missed) {
                        this.noticeOtherTrack();
                    }
                    if (generation === this.generation) {
                        // Unless the line above gave a new command.
                        this.armCountdownTimer();
                    }
                }
            }
        })();
    }

    private interruptWait(): void {
        const abort = this.abortWait;
        this.abortWait = null;
        this.recheckWait = null;
        abort?.();
    }

    private makeFlow(generation: number): Flow {
        const alive = () => generation === this.generation;
        let pendingCall: Promise<void> | null = null;

        const call = <T>(fn: () => Promise<T>): Promise<T> => {
            if (!alive()) {
                return Promise.reject(new Cancelled());
            }
            return new Promise<T>((resolve, reject) => {
                this.abortWait = () => reject(new Cancelled());
                const running = (async () => fn())();
                pendingCall = running.then(() => undefined, () => undefined);
                running.then(
                    (value) => {
                        if (alive()) {
                            this.abortWait = null;
                            resolve(value);
                        } else {
                            reject(new Cancelled());
                        }
                    },
                    (err) => {
                        if (alive()) {
                            this.abortWait = null;
                            reject(err);
                        } else {
                            reject(new Cancelled());
                        }
                    },
                );
            });
        };

        const sleepUntil = (deadline: number): Promise<void> => {
            if (!alive()) {
                return Promise.reject(new Cancelled());
            }
            return new Promise<void>((resolve, reject) => {
                let handle: unknown = null;
                const stop = () => {
                    if (handle !== null) {
                        this.clock.clearTimeout(handle);
                        handle = null;
                    }
                };
                const look = () => {
                    stop();
                    if (!alive()) {
                        return;
                    }
                    const left = deadline - this.clock.now();
                    if (left <= 0) {
                        this.abortWait = null;
                        this.recheckWait = null;
                        resolve();
                        return;
                    }
                    handle = this.clock.setTimeout(look, left);
                };
                this.abortWait = () => {
                    stop();
                    reject(new Cancelled());
                };
                this.recheckWait = look;
                look();
            });
        };

        const listening = async <T>(fn: () => Promise<T>): Promise<T> => {
            this.deaf = false;
            if (this.missed) {
                this.noticeOtherTrack();
            }
            try {
                return await fn();
            } finally {
                if (alive()) {
                    this.deaf = true;
                }
            }
        };

        const drain = async (): Promise<void> => {
            const pending = pendingCall;
            if (!pending || alive()) {
                return;
            }
            let handle: unknown = null;
            const givenUp = new Promise<void>((resolve) => {
                handle = this.clock.setTimeout(resolve, CALL_ABANDON_MS);
            });
            await Promise.race([pending, givenUp]);
            if (handle !== null) {
                this.clock.clearTimeout(handle);
            }
        };

        return { call, sleepUntil, listening, drain };
    }

    private rethrowCancelled(err: unknown): void {
        if (err instanceof Cancelled) {
            throw err;
        }
    }

    /** A player call whose failure does not stop the command: it is logged and gives undefined. */
    private async attempt<T>(call: Promise<T>, what: string): Promise<T | undefined> {
        try {
            return await call;
        } catch (err) {
            this.rethrowCancelled(err);
            this.log(`${what} failed`, err);
            return undefined;
        }
    }

    /** A command found nothing to do in a phase that does not last by itself: settle on what Spotify reports. */
    private stabilise(): void {
        this.rest = null;
        this.target = undefined;
        if (!this.current) {
            this.phase = 'idle';
            this.countdown = NO_COUNTDOWN;
        } else if (this.phase !== 'playing' && this.phase !== 'paused' && this.phase !== 'error') {
            const paused = this.observed?.isPaused ?? true;
            if (this.countdown.endsAt === null && this.countdown.remaining === null) {
                this.setCountdown(this.estimatePosition(), this.current.track.duration_ms, !paused);
            } else if (paused) {
                this.freezeCountdown();
            } else {
                this.unfreezeCountdown();
            }
            this.phase = paused ? 'paused' : 'playing';
        }
        this.publish();
    }

    // ---- Flows --------------------------------------------------------------

    /** Starts a track the user picked, from its beginning. */
    private async start(flow: Flow, entry: PlanEntry): Promise<void> {
        this.announce('starting', entry);
        this.expectJumpTo(entry.track.uri, 0);
        this.awaited = { uri: entry.track.uri, arrived: false };
        try {
            await flow.call(() => this.player.playUri(entry.track.uri));
        } catch (err) {
            this.rethrowCancelled(err);
            this.fail(entry, err, next => this.start(next, entry));
            await this.attempt(flow.call(() => this.player.pause()), 'pause after a failed play');
            return;
        }
        this.commit(entry, 'start', this.awaited?.arrived);
        this.target = undefined;
        this.setCountdown(0, entry.track.duration_ms, true);
        this.phase = 'playing';
        this.publish();
        this.armCountdownTimer();
        await this.seed(flow);
    }

    /**
     * Moves to a track and cues it past its intro. Spotify can only start a
     * track playing from its beginning, so: play, pause at once, seek to the
     * intro while it is silent, and resume. With `resume` false the track is
     * left paused at its intro.
     *
     * @returns whether the track was started
     */
    private async cue(flow: Flow, entry: PlanEntry, direction: Direction, resume: boolean, intoRest = false): Promise<boolean> {
        const again: FlowBody = next => this.cue(next, entry, direction, true).then(() => undefined);
        this.announce('introSkip', entry);
        this.expectJumpTo(entry.track.uri, 0);
        this.awaited = { uri: entry.track.uri, arrived: false };
        try {
            await flow.call(() => this.player.playUri(entry.track.uri));
        } catch (err) {
            this.rethrowCancelled(err);
            this.fail(entry, err, again, direction === 'forward');
            await this.attempt(flow.call(() => this.player.pause()), 'pause after a failed play');
            return false;
        }
        this.commit(entry, direction, this.awaited?.arrived);
        await this.attempt(flow.call(() => this.player.pause()), 'pause to cue');
        await flow.sleepUntil(this.clock.now() + SEEK_SETTLE_MS);
        await this.attempt(flow.call(() => this.player.seek(this.config.introSkipTime)), 'seek to the intro');
        if (resume) {
            const state = await this.attempt(flow.call(() => this.player.getPlayerState()), 'read the player');
            if (!await this.ensurePlaying(flow, entry.track, state)) {
                return false;
            }
        } else {
            // A pause this soon after the play does not always take.
            await this.keepQuiet(flow);
        }
        this.target = undefined;
        if (intoRest) {
            // The countdown is set when the music goes on.
            return true;
        }
        this.setCountdown(this.config.introSkipTime, entry.track.duration_ms, resume);
        this.phase = resume ? 'playing' : 'paused';
        this.publish();
        if (resume) {
            this.armCountdownTimer();
            await this.seed(flow);
        }
        return true;
    }

    /** Resumes the current track: the play button, and a retry of a resume that failed. */
    private async resumeCurrent(flow: Flow): Promise<void> {
        const current = this.current;
        if (!current) {
            this.stabilise();
            return;
        }
        let state = await this.attempt(flow.call(() => this.player.getPlayerState()), 'read the player');
        if (state && state.track.uri !== current.track.uri) {
            // Spotify was used for something else meanwhile: resuming would play that.
            await this.cue(flow, current, 'start', true);
            return;
        }
        if (!await this.ensurePlaying(flow, current.track, state)) {
            return;
        }
        if (!state && this.countdown.remaining === null) {
            // Spotify was asleep and is awake now: it can tell where the track is.
            state = await this.attempt(flow.call(() => this.player.getPlayerState()), 'read the player');
            if (state && state.track.uri !== current.track.uri) {
                await this.cue(flow, current, 'start', true);
                return;
            }
        }
        this.clearError();
        this.rest = null;
        this.resumeCountdown(state?.playbackPosition, state?.track.duration);
        this.phase = 'playing';
        this.publish();
        this.armCountdownTimer();
        await this.seed(flow);
    }

    /** The countdown reached zero. */
    private async countdownReached(flow: Flow): Promise<void> {
        if (this.phase !== 'playing') {
            return;
        }
        if (this.reachedPosition() >= this.currentDuration()) {
            // The app was away for so long that the track has ended: Spotify
            // went on with its queue.
            this.doubtSeeds();
        }
        /** What Spotify went on to by itself while the app was away. */
        let wentOnTo: string | undefined;
        if (this.isCountdownLate()) {
            const wasOff = this.config.timerMode === 'off';
            const state = await this.attempt(flow.call(() => this.player.getPlayerState()), 'read the player');
            if (!state || state.isPaused) {
                // Paused from elsewhere while the app was away, or Spotify has
                // gone to sleep, which it does when nothing plays. Nothing
                // starts by itself when the app is opened again.
                if (this.observed) {
                    // The time away does not count as time played.
                    this.observed = { ...this.observed, isPaused: true };
                }
                this.countdown = NO_COUNTDOWN;
                this.phase = 'paused';
                this.publish();
                return;
            }
            if (wasOff && this.config.timerMode === 'skip') {
                this.startWholePart(true);
                this.publish();
                this.armCountdownTimer();
                return;
            }
            const uri = state.track.uri;
            wentOnTo = uri === this.current?.track.uri ? undefined : uri;
            if (this.countdownEnd() === 'nextTrack' && wentOnTo && uri === this.upcoming[0]?.track.uri) {
                // Spotify went on by itself while the app was away, and is on
                // our next track already. Anything else it may have come to,
                // such as one left in its queue, is not what follows here.
                this.followOutsideChange(uri, false);
                return;
            }
        }
        // As the timer is set now: it may have been changed during that question.
        // A track that is over cannot go on after its rest: the next one follows.
        const planned = this.countdownEnd();
        const end = planned === 'restThenSame' && wentOnTo ? 'restThenNext' : planned;
        if (end === 'repeat') {
            // No timer: the track plays to its end, and the counter goes round
            // again as a plain interval. Never capped: nothing is skipped.
            // It keeps to its beat when it was looked at late.
            const interval = this.config.autoSkipTime;
            const late = Math.max(0, this.clock.now() - (this.countdown.endsAt ?? this.clock.now()));
            this.countdown = interval > 0
                ? { endsAt: this.clock.now() + interval - (late % interval), remaining: null, total: interval, capped: false }
                : NO_COUNTDOWN;
            this.publish();
            return;
        }
        this.countdown = NO_COUNTDOWN;
        if (end === 'restThenSame') {
            this.beginRest('resume');
            await this.attempt(flow.call(() => this.player.pause()), 'pause for the rest');
            await this.finishRest(flow);
            return;
        }
        const next = this.upcoming[0];
        if (!next) {
            await this.endOfQueue(flow, wentOnTo);
            return;
        }
        if (end === 'nextTrack') {
            // Previous takes it back, as after a Next.
            this.steppedTo = next;
            this.skippingTo = next;
            await this.cue(flow, next, 'forward', true);
            this.skippingTo = null;
            return;
        }
        if (this.options.cueNextTrack === 'atRestStart') {
            const after: NonNullable<typeof this.cueBeforeRest> = { then: 'rest' };
            this.cueBeforeRest = after;
            try {
                if (!await this.cue(flow, next, 'forward', false, true)) {
                    return;
                }
            } finally {
                if (this.cueBeforeRest === after) {
                    this.cueBeforeRest = null;
                }
            }
            if (after.then === 'start') {
                await this.resumeAfterRest(flow, true);
            } else if (after.then === 'hold') {
                this.holdCued();
            } else {
                this.beginRest('resume', true);
                await this.finishRest(flow);
            }
            return;
        }
        this.beginRest('nextTrack');
        await this.attempt(flow.call(() => this.player.pause()), 'pause for the rest');
        await this.finishRest(flow);
    }

    private beginRest(then: Rest['then'], cued = false): void {
        const lengths = this.config.restPattern.length > 0 ? this.config.restPattern : DEFAULT_REST_PATTERN;
        const index = this.restIndex % lengths.length;
        const total = lengths[index];
        this.rest = { endsAt: this.clock.now() + total, total, index, then, cued };
        this.restIndex = (index + 1) % lengths.length;
        this.phase = 'resting';
        this.publish();
    }

    /** Waits until the rest is over, and goes on. */
    private async finishRest(flow: Flow): Promise<void> {
        const rest = this.rest;
        if (!rest) {
            return;
        }
        // During the rest the engine listens to Spotify: a play or skip
        // pressed on a remote is the instructor taking over.
        await flow.listening(() => flow.sleepUntil(rest.endsAt));
        await this.afterRest(flow, rest.then);
    }

    private async afterRest(flow: Flow, then: Rest['then']): Promise<void> {
        if (then === 'nextTrack') {
            await this.cueAfterRest(flow);
        } else {
            await this.resumeAfterRest(flow);
        }
    }

    /** The rest is over and the next track follows: the one first in the queue now, not when the rest began. */
    private async cueAfterRest(flow: Flow): Promise<void> {
        this.rest = null;
        const next = this.upcoming[0];
        if (!next) {
            await this.endOfQueue(flow);
            return;
        }
        await this.cue(flow, next, 'forward', true);
    }

    /** The next track is cued and stays paused until play is pressed. */
    private holdCued(): void {
        this.setCountdown(this.config.introSkipTime, this.current?.track.duration_ms, false);
        this.phase = 'paused';
        this.publish();
    }

    /** The rest is over and the paused track goes on. */
    private async resumeAfterRest(flow: Flow, cued = this.rest?.cued ?? false): Promise<void> {
        // The rest is kept until the music is on: a button pressed until then
        // still acts on the rest.
        const current = this.current;
        if (!current) {
            this.stabilise();
            return;
        }
        const state = await this.attempt(flow.call(() => this.player.getPlayerState()), 'read the player');
        if (state && state.track.uri !== current.track.uri) {
            // Spotify is on something else: resuming would play that.
            if (cued) {
                // The current track has not been heard: cue it again.
                await this.cue(flow, current, 'start', true);
            } else {
                // The track ended and Spotify went on before the rest paused
                // it. It had its time, so the next of ours follows.
                await this.cueAfterRest(flow);
            }
            return;
        }
        if (cued && !state) {
            // Spotify went to sleep during the rest. Should it start the track
            // over when it wakes up, nobody pressed anything.
            this.expectJumpTo(current.track.uri, 0);
        }
        if (!await this.ensurePlaying(flow, current.track, state)) {
            return;
        }
        if (cued && !state) {
            const awake = await this.attempt(flow.call(() => this.player.getPlayerState()), 'read the player');
            if (awake?.track.uri === current.track.uri && awake.playbackPosition < this.config.introSkipTime - EARLY_RESTART_MS) {
                await this.attempt(flow.call(() => this.player.seek(this.config.introSkipTime)), 'seek to the intro');
            } else if (awake) {
                // It went on from the intro: a jump back after this is a press.
                this.ownJump = null;
            }
        }
        this.rest = null;
        if (cued) {
            // The track was waiting at its intro.
            this.setCountdown(this.config.introSkipTime, current.track.duration_ms, true);
        } else {
            // The same track goes on. Counting from where it is means the
            // countdown gets shorter towards the outro, and the last one ends
            // there and moves on instead of resting into the track's tail.
            this.setCountdown(
                state?.playbackPosition ?? this.estimatePosition(),
                state?.track.duration ?? current.track.duration_ms,
                true,
            );
        }
        this.phase = 'playing';
        this.publish();
        this.armCountdownTimer();
        await this.seed(flow);
    }

    /**
     * Resumes, unless the music is on already: Spotify refuses a resume when
     * nothing is paused. `state` is what Spotify just said. When the resume is
     * refused Spotify is asked again, as somebody may have pressed play
     * meanwhile.
     *
     * @returns whether the music is on; when not, the engine is in the error phase
     */
    private async ensurePlaying(flow: Flow, track: TrackObject, state: PlayerState | undefined): Promise<boolean> {
        if (state && !state.isPaused) {
            return true;
        }
        try {
            await flow.call(() => this.player.resume());
            return true;
        } catch (err) {
            this.rethrowCancelled(err);
            const now = await this.attempt(flow.call(() => this.player.getPlayerState()), 'read the player');
            if (now && !now.isPaused && now.track.uri === track.uri) {
                return true;
            }
            this.fail(this.current?.track.uri === track.uri ? this.current : { track, step: null }, err, next => this.resumeCurrent(next));
            return false;
        }
    }

    /** Nothing is left to play: pause, so the last track does not run on into its outro. `on` is what Spotify is on. */
    private async endOfQueue(flow: Flow, on = this.observed?.uri ?? null): Promise<void> {
        this.rest = null;
        this.countdown = NO_COUNTDOWN;
        this.stoppedOn = on === this.current?.track.uri ? null : on;
        const paused = await this.attempt(flow.call(() => this.player.pause()).then(() => true), 'pause at the end of the queue');
        if (paused && this.observed && this.observed.uri === this.stoppedOn) {
            // A report from just before the pause says that it plays.
            this.observed = { ...this.observed, isPaused: true };
        }
        // The queue may have been filled again meanwhile. The music is paused
        // all the same, and Play counts from where the track then is.
        this.countdown = NO_COUNTDOWN;
        this.phase = 'paused';
        this.publish();
    }

    /** Spotify moved to another track by itself: a skip on a remote or headset, or the end of a track. */
    private followOutsideChange(uri: string, isPaused: boolean): void {
        // Spotify took the track the engine had put in its queue: "next" on a
        // remote. When that track is no longer our next one, it is not a step
        // back either, even if it happens to be the track played before.
        const wasSeeded = this.takeSeed(uri);
        const next = this.upcoming[0];
        const previous = this.history[this.history.length - 1];
        if (next && next.track.uri === uri) {
            this.run(flow => this.land(flow, next, 'forward', isPaused));
        } else if (!wasSeeded && previous && previous.track.uri === uri) {
            this.run(flow => this.land(flow, previous, 'back', isPaused));
        } else if (next && isPaused) {
            // Something else, and it is not playing: start nothing by itself.
            // Play goes on with our own track.
            this.stopCountdownTimer();
            this.freezeCountdown();
            this.phase = 'paused';
            this.publish();
        } else if (next) {
            // Not a track of ours (an old one from Spotify's queue, or
            // something played in Spotify): go to our own next track.
            this.next();
        } else {
            // Nothing of ours to go to: let go of the playback.
            this.run(async () => {
                this.phase = 'idle';
                this.current = undefined;
                this.target = undefined;
                this.rest = null;
                this.countdown = NO_COUNTDOWN;
                this.publish();
            });
        }
    }

    /** Takes over a track Spotify already moved to: skip its intro and start the countdown. */
    private async land(flow: Flow, entry: PlanEntry, direction: Direction, wasPaused: boolean): Promise<void> {
        this.rest = null;
        this.clearError();
        this.countdown = NO_COUNTDOWN;
        this.commit(entry, direction, true);
        this.phase = 'introSkip';
        this.publish();
        this.expectJumpTo(entry.track.uri, this.config.introSkipTime);
        await this.attempt(flow.call(() => this.player.seek(this.config.introSkipTime)), 'seek to the intro');
        // The engine did not play or pause anything here, so the latest report
        // tells whether the music is on.
        const paused = this.observed?.uri === entry.track.uri ? this.observed.isPaused : wasPaused;
        this.setCountdown(this.config.introSkipTime, entry.track.duration_ms, !paused);
        this.phase = paused ? 'paused' : 'playing';
        this.publish();
        if (!paused) {
            this.armCountdownTimer();
            await this.seed(flow);
        }
    }

    /** The engine is about to move to `position` of a track: when Spotify is further into that same track, its report will show a jump back. */
    private expectJumpTo(uri: string, position: number): void {
        // A start always counts: a report of an earlier position further in may
        // still be on its way.
        const back = this.observed?.uri === uri
            && (position === 0 || this.reachedPosition() - position > REMOTE_PREVIOUS_JUMP_MS);
        this.ownJump = back ? { uri, until: this.clock.now() + TRACK_CHANGE_GUARD_MS } : null;
    }

    private clearError(): void {
        this.error = null;
        this.retryBody = null;
        this.failedEntry = null;
        this.failedOnScreen = null;
    }

    /** `passOver`: it came from the queue, so Next goes on to the one after it. */
    private fail(entry: PlanEntry, err: unknown, retry: FlowBody, passOver = false): void {
        const track = entry.track;
        this.log(`could not play ${track.name}`, err);
        this.phase = 'error';
        this.error = { track, message: describeError(err), connection: isConnectionError(err) || codeOf(err) === 'NETWORK_ERROR' };
        this.retryBody = retry;
        this.failedEntry = passOver ? entry : null;
        this.failedOnScreen = entry;
        this.ownJump = null;
        this.target = undefined;
        this.rest = null;
        this.countdown = NO_COUNTDOWN;
        this.publish();
    }

    /**
     * Puts the next track in Spotify's own queue, so that "next" on a remote
     * or headset has somewhere to go: a track played on its own leaves Spotify
     * with nothing to skip to. Spotify's queue cannot be emptied or edited from
     * here, so at most one track of ours is in it at a time: another is added
     * only once Spotify has taken that one, or may have. Not with the timer off, where a
     * queued track would play on after the current one ends.
     */
    private async seed(flow: Flow): Promise<void> {
        const next = this.upcoming[0];
        if (this.config.timerMode === 'off' || this.seeds.some(seed => !seed.doubtful) || !next) {
            return;
        }
        const uri = next.track.uri;
        try {
            await flow.listening(() => flow.call(() => {
                this.seeds = [...this.seeds, { uri, doubtful: false }].slice(-MAX_SEEDS);
                return this.player.queue(uri);
            }));
        } catch (err) {
            // Cancelled midway: the track may well be queued, so it stays counted.
            this.rethrowCancelled(err);
            this.seeds = this.seeds.slice(0, -1);
            this.log('queue next failed', err);
        }
    }

    /** Puts the next track in Spotify's queue when the music is on and no command is running that would. */
    private seedSoon(): void {
        if (this.phase !== 'playing' || this.deaf) {
            return;
        }
        if (this.config.timerMode === 'off' || this.seeds.some(seed => !seed.doubtful) || this.upcoming.length === 0) {
            return;
        }
        this.run(async (flow) => {
            this.armCountdownTimer();
            await this.seed(flow);
        });
    }

    private mayBeQueued(uri: string): boolean {
        return this.seeds.some(seed => seed.uri === uri);
    }

    /**
     * Spotify started `uri` by itself. When it is one of ours it came from
     * Spotify's queue, and so did whatever was ahead of it.
     *
     * @returns whether it is one of ours
     */
    private takeSeed(uri: string): boolean {
        // Of two of the same, the first is a doubtful one that was used before.
        const at = this.seeds.map(seed => seed.uri).lastIndexOf(uri);
        this.seeds = this.seeds.slice(at + 1);
        return at !== -1;
    }

    private doubtSeeds(): void {
        this.seeds = this.seeds.map(({ uri }) => ({ uri, doubtful: true }));
    }

    // ---- Queue --------------------------------------------------------------

    /**
     * The engine is now on `entry`: move the queue and the history to match.
     * `confirmed` when Spotify has already reported the track; otherwise
     * reports of the one before are still to be expected.
     */
    private commit(entry: PlanEntry, direction: Direction, confirmed = false): void {
        // After a pick, what was playing before belongs to the old context.
        const previous = this.startsFresh ? undefined : this.current;
        this.startsFresh = false;
        this.leftUri = this.current?.track.uri ?? null;
        this.stoppedOn = null;
        if (direction === 'forward') {
            // The queue may have been rebuilt while the track was being
            // started, so the entry is found by its track when it is not there
            // itself.
            const own = this.upcoming.indexOf(entry);
            const at = own !== -1 ? own : this.upcoming.findIndex(item => item.track.uri === entry.track.uri);
            if (at !== -1) {
                this.upcoming = [...this.upcoming.slice(0, at), ...this.upcoming.slice(at + 1)];
            }
            if (previous) {
                this.history = [...this.history, previous];
            }
        } else if (direction === 'back') {
            this.history = this.history.filter(item => item !== entry);
            if (previous) {
                // So that "next" after "previous" returns to the same track.
                this.upcoming = [previous, ...this.upcoming];
            }
        }
        // The pattern may have changed while the track was being started.
        this.current = { track: entry.track, step: this.plan ? this.plan.stepOf(entry.track, entry.step) : null };
        this.guard = confirmed ? null : { uri: entry.track.uri, until: this.clock.now() + TRACK_CHANGE_GUARD_MS };
        this.fillFromPlan();
    }

    private makePlan(tracks = this.source?.tracks ?? NO_TRACKS): TempoPlan {
        return new TempoPlan(tracks, this.config.tempoPattern, this.config.bpmRange, {
            shuffle: this.shuffled && this.options.shuffleWithinTempoStep,
            restartExhaustedStep: this.options.restartExhaustedTempoStep,
            random: this.random,
        });
    }

    /** Under a tempo pattern the queue is kept a round ahead. */
    private fillFromPlan(playingUri?: string): void {
        const plan = this.plan;
        if (!plan) {
            return;
        }
        const ahead = Math.max(2, plan.stepCount);
        while (this.upcoming.length < ahead) {
            const before = this.upcoming[this.upcoming.length - 1]?.track.uri ?? playingUri ?? this.current?.track.uri;
            const entry = plan.take(before);
            if (!entry) {
                return;
            }
            this.upcoming.push(entry);
        }
    }

    /**
     * Builds the queue again from the playlist and the tempo filter. The
     * track that is playing is left out, so it does not come up again straight
     * away. When no track matches, the queue is kept: a tempo no track has
     * must not stop the music.
     */
    private rebuildQueue(): void {
        const source = this.source;
        if (!source) {
            return;
        }
        const current = this.current;
        // A track that is being started right now counts as playing too, and
        // so does one that failed and may be tried again.
        const arriving: PlanEntry | undefined = this.target
            ?? (this.phase === 'error' && this.error ? this.failedEntry ?? { track: this.error.track, step: null } : undefined);
        this.revision++;
        if (this.config.tempoMode === 'pattern') {
            const plan = this.makePlan();
            this.listed = plan.matching(source.tracks);
            if (this.listed.length === 0) {
                this.keepQueue();
                return;
            }
            const step = current ? plan.stepOf(current.track, current.step) : null;
            if (current) {
                this.current = { track: current.track, step };
                plan.markPlayed(current.track);
            }
            if (arriving) {
                plan.markPlayed(arriving.track);
            }
            if (this.failedOnScreen) {
                const { track, step: before } = this.failedOnScreen;
                this.failedOnScreen = { track, step: plan.stepOf(track, before) };
            }
            plan.continueAfter(arriving ? plan.stepOf(arriving.track, arriving.step) : step);
            this.plan = plan;
            this.upcoming = [];
            this.history = [];
            this.fillFromPlan(arriving?.track.uri);
        } else {
            this.listed = filterByTempo(this.order, this.selectionTempo, this.config.bpmRange);
            if (this.listed.length === 0) {
                this.keepQueue();
                return;
            }
            this.plan = null;
            if (current) {
                this.current = { track: current.track, step: null };
            }
            // From the place of the track that is on, also when that track is
            // not at the new tempo, and then round to it from the top.
            const place = new Map(this.order.map((track, index) => [track.uri, index]));
            const on = arriving ?? current;
            const at = (on && place.get(on.track.uri)) ?? -1;
            const isAfter = (track: TrackObject) => (place.get(track.uri) ?? 0) > at;
            this.upcoming = [...this.listed.filter(isAfter), ...this.listed.filter(track => !isAfter(track))]
                .filter(track => track.uri !== current?.track.uri && track.uri !== arriving?.track.uri)
                .map(track => ({ track, step: null }));
            this.history = [];
        }
        if (this.phase === 'playing' && this.countdown.endsAt === null && this.upcoming.length > 0 && current) {
            // The queue had run out and the track played on without a
            // countdown; now there is something to go to again.
            this.setCountdown(this.estimatePosition(), current.track.duration_ms, true);
            if (!this.deaf) {
                this.armCountdownTimer();
            }
        }
    }

    /** No track matches the filter: what is queued stays, but no longer belongs to a tempo pattern. */
    private keepQueue(): void {
        this.plan = null;
        this.upcoming = this.upcoming.map(({ track }) => ({ track, step: null }));
        if (this.current) {
            this.current = { track: this.current.track, step: null };
        }
        if (this.failedOnScreen) {
            this.failedOnScreen = { track: this.failedOnScreen.track, step: null };
        }
    }

    // ---- Countdown ----------------------------------------------------------

    /**
     * Sets the countdown for a part that starts at `positionMs` of the track.
     * It never runs into the track's last `outroSkipTime`: when the outro
     * comes first, the countdown ends there.
     */
    private setCountdown(positionMs: number, durationMs: number | undefined, running: boolean): void {
        let total = this.config.autoSkipTime;
        let capped = false;
        if (durationMs && durationMs > 0) {
            const untilOutro = Math.max(durationMs - this.outro() - positionMs, 0);
            if (untilOutro < total) {
                total = untilOutro;
                capped = true;
            }
        }
        this.countdown = running
            ? { endsAt: this.clock.now() + total, remaining: null, total, capped }
            : { endsAt: null, remaining: total, total, capped };
    }

    private outro(): number {
        return Math.max(this.config.outroSkipTime, MIN_OUTRO_MS);
    }

    /** The countdown should have ended a while ago: the app was away. */
    private isCountdownLate(): boolean {
        const { endsAt } = this.countdown;
        return endsAt !== null && this.clock.now() - endsAt >= LATE_COUNTDOWN_MS;
    }

    private freezeCountdown(): void {
        const { endsAt } = this.countdown;
        if (this.isCountdownLate()) {
            // The music stopped at some time while the app was away. Play starts a new part.
            this.countdown = NO_COUNTDOWN;
        } else if (endsAt !== null) {
            this.countdown = { ...this.countdown, endsAt: null, remaining: Math.max(0, endsAt - this.clock.now()) };
        }
    }

    private unfreezeCountdown(): void {
        const { remaining } = this.countdown;
        if (remaining !== null) {
            this.countdown = { ...this.countdown, endsAt: this.clock.now() + remaining, remaining: null };
        }
    }

    /**
     * The music goes on: so does the countdown that stood still. Where there
     * is none (a resume that failed and was tried again), a new one starts
     * from where the track is. Not when the queue has run out and the
     * timer goes to the next track: the last track then plays on with nothing to skip to. `position` and
     * `duration` are what Spotify just said, when it was asked.
     */
    private resumeCountdown(position?: number, duration?: number): void {
        if (this.countdown.remaining !== null) {
            this.unfreezeCountdown();
        } else if (this.countdown.endsAt === null && this.current
            && (this.upcoming.length > 0 || !this.movesOn())) {
            this.setCountdown(
                position ?? this.estimatePosition(),
                duration || this.current.track.duration_ms,
                true,
            );
            if (this.upcoming.length === 0 && this.countdown.capped) {
                // At its outro with nothing to go on to: a countdown would
                // only pause it again at once. It plays on.
                this.countdown = NO_COUNTDOWN;
            }
        }
    }

    private stopCountdownTimer(): void {
        if (this.countdownTimer !== null) {
            this.clock.clearTimeout(this.countdownTimer);
            this.countdownTimer = null;
        }
    }

    private armCountdownTimer(): void {
        this.stopCountdownTimer();
        const { endsAt } = this.countdown;
        if (this.phase !== 'playing' || endsAt === null) {
            return;
        }
        this.countdownTimer = this.clock.setTimeout(this.onCountdownTimer, Math.max(0, endsAt - this.clock.now()));
    }

    private onCountdownTimer = (): void => {
        this.countdownTimer = null;
        const { endsAt } = this.countdown;
        if (this.phase !== 'playing' || endsAt === null) {
            return;
        }
        if (this.clock.now() < endsAt) {
            // Woken early: the deadline decides, not the timer.
            this.armCountdownTimer();
            return;
        }
        this.run(flow => this.countdownReached(flow));
    };

    /** Where the current track is now, going by what Spotify last reported. */
    private estimatePosition(): number {
        return this.current && this.observed?.uri === this.current.track.uri ? this.reachedPosition() : 0;
    }

    /** The length of the current track; endless when it is not known. */
    private currentDuration(): number {
        return this.current?.track.duration_ms || Infinity;
    }

    /** Where the track Spotify last reported is now. */
    private reachedPosition(): number {
        const { observed } = this;
        if (!observed) {
            return 0;
        }
        return observed.isPaused ? observed.position : observed.position + (this.clock.now() - observed.at);
    }

    // ---- Snapshot -----------------------------------------------------------

    private countdownEnd(): CountdownEnd | null {
        if (this.countdown.total === null) {
            return null;
        }
        const { timerMode } = this.config;
        if (timerMode === 'off') {
            return 'repeat';
        }
        if (timerMode === 'skip') {
            return 'nextTrack';
        }
        // At its outro the same track has nothing left to go on with.
        return this.countdown.capped || this.movesOn() ? 'restThenNext' : 'restThenSame';
    }

    /** Whether every part is of another track. */
    private movesOn(): boolean {
        const { timerMode, afterRest } = this.config;
        return timerMode === 'skip' || (timerMode === 'rest' && afterRest === 'nextTrack');
    }

    private buildSnapshot(): EngineSnapshot {
        const config = this.config;
        const pattern = config.tempoMode === 'pattern';
        const lengths = config.restPattern.length > 0 ? [...config.restPattern] : [...DEFAULT_REST_PATTERN];
        const nextIndex = this.restIndex % lengths.length;
        const next = this.upcoming[0];
        // The entry on screen: on its way, or not playable, or the current one.
        // It is still the first of the queue until it has started.
        const failing = this.phase === 'error';
        const passedOver = failing ? this.failedEntry : null;
        const shown = this.target ?? (failing ? this.failedOnScreen : null) ?? this.current;
        const waits = next !== undefined && (next === this.target || next.track.uri === passedOver?.track.uri);
        const goingBack = this.target !== undefined && this.target === this.history[this.history.length - 1];
        const following = goingBack ? this.current : waits ? this.upcoming[1] : next;
        const stepTempo = (step: number | null | undefined) => (
            step === null || step === undefined ? null : config.tempoPattern[step] ?? null
        );
        return {
            phase: this.phase,
            currentTrack: this.current?.track,
            targetTrack: this.target?.track,
            queue: this.upcoming.map(entry => entry.track),
            nextTrack: following?.track,
            // Next starts the track that waits for the rest to end, also the last one.
            // After a track that could not be played it goes to the one after that.
            canSkipNext: passedOver && following === undefined
                ? this.plan !== null
                : this.upcoming.length > 0 || (this.rest?.cued ?? false),
            canSkipPrevious: this.history.length > 0,
            countdown: {
                endsAt: this.countdown.endsAt,
                remaining: this.countdown.remaining,
                total: this.countdown.total,
                endsWith: this.countdownEnd(),
            },
            rest: this.rest ? {
                endsAt: this.rest.endsAt,
                total: this.rest.total,
                index: this.rest.index,
                then: this.rest.then,
                trackAfter: this.rest.then === 'nextTrack' ? next?.track : this.current?.track,
                startsTrack: this.rest.cued || this.rest.then === 'nextTrack',
            } : null,
            restPattern: { lengths, nextIndex, nextLength: lengths[nextIndex] },
            tempo: {
                mode: config.tempoMode,
                selected: this.selectedTempo,
                stepCount: pattern ? config.tempoPattern.length : 0,
                // The pattern can have become shorter since.
                step: pattern && stepTempo(shown?.step) !== null ? shown?.step ?? null : null,
                current: pattern ? stepTempo(shown?.step) : this.selectionTempo,
                nextStep: pattern ? following?.step ?? null : null,
                next: pattern ? stepTempo(following?.step) : this.selectionTempo,
            },
            selection: {
                sourceId: this.source?.id ?? null,
                sourceName: this.source?.name ?? null,
                tracks: this.source?.tracks ?? NO_TRACKS,
                tempo: this.selectionTempo,
                listed: this.listed,
                order: this.order,
                shuffled: this.shuffled,
                revision: this.revision,
            },
            error: this.error,
        };
    }

    private publish(): void {
        this.snapshot = this.buildSnapshot();
        this.listeners.forEach(listener => listener());
    }
}
