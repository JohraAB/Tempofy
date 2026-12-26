import { filterByTempo, shuffle } from '../helpers/trackSelection';
import { AfterRest, PlaybackControls, PlayerState, TimerMode, TrackObject, TrackTags } from '../helpers/types';
import { Clock } from './clock';
import { codeOf, isConnectionError } from '../spotify/errors';
import { DEFAULT_REST_PATTERN, PatternStep, REST_PATTERN_LIMITS, TempoMode, hasTags, isPlainPattern, isSamePatternMoved, sameList, sameSteps, temposOf } from './patterns';
import { PlanEntry, PlanPlace, TempoPlan } from './tempoPlan';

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
// The list goes round
//
// After its last track a list starts over, in the same order, so there is
// always a next track, also when that is the same one again.
//
// Answers that come late
//
// On Android Spotify may do what it was told at once and only answer 20 to 40 s
// later, or answer with a timeout. What Spotify reports counts as an answer too:
// a command goes on when either says that the call has done its work. An answer
// that comes after that changes nothing. A report is only believed when it
// cannot be from before the call.
//
// The reports may stop as well. So a call that has heard nothing for a while
// asks Spotify what it is doing, and takes that as a report. When that is not
// answered either and a rest is about to start, the engine goes on to the pause:
// music that plays on into a rest is worse than a pause that was not needed.
//
// With the timer off
//
// Nothing is skipped, so Spotify makes the change itself, without a gap: our
// next track is put in its queue shortly before the end of the one that is on,
// and the engine follows. Not earlier, as that queue cannot be edited and the
// next track may still change with the tempo. When the app leaves the screen
// several are put there at once, as nothing here runs while the phone is
// locked. When what waits there is not what should follow, the engine starts
// the right track itself just before the end.
//
// Soft transitions
//
// Spotify can only be cut off and started at full sound, so around a change
// the phone is asked to turn it down (see `Fader`): in the last moment of a
// part, never after it, so that the part keeps its length; and just before the
// end of a rest. It is kept down while a track is cued, to cover the moment of
// its beginning that is heard then; Android may turn it up at the start of that,
// when Spotify asks for the sound. It is turned up again as soon as the
// music that is to be heard is on, or the music is silent for a rest, or the
// engine comes to a stop in any other way. A pause by hand does not wait.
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
    /** The steps of the pattern, in order. */
    patternSteps: readonly PatternStep[];
    /** The ids of the tags of each track, with the parents of sub tags. The engine knows no names. */
    trackTags: TrackTags;
    /** Turn the music down before a change and up after it, instead of cutting it. */
    softTransitions: boolean;
}

/** Turns the sound of Spotify down and up, with a short ramp each time. */
export interface Fader {
    /** How long before a change `lower` is called, in ms: the ramp and what it takes to get it going. */
    leadMs: number;
    /** May be called again while the sound is down. */
    lower: () => void;
    raise: () => void;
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
}

export const DEFAULT_ENGINE_OPTIONS: EngineOptions = {
    cueNextTrack: 'atRestStart',
    shuffleWithinTempoStep: true,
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

/** Where a track stands in the pattern. */
export interface PatternPlace {
    /** The step, from 0. */
    index: number;
    /** Which track of the step it is, from 1, and of how many. */
    turn: number;
    turns: number;
    /** What the step asks for. */
    step: PatternStep;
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
        /** The play time was made shorter than what has been played: a few seconds are left. */
        timeIsUp: boolean;
    };
    /** The rest that is going on, or null. */
    rest: {
        endsAt: number;
        /** Length of this rest, in ms. */
        total: number;
        /** The rest was made shorter than what it has lasted: a few seconds are left. */
        timeIsUp: boolean;
        /** Which entry of the rest pattern this rest is. */
        index: number;
        /** What follows it. */
        then: 'nextTrack' | 'resume';
        /** The track that plays when the rest is over. */
        trackAfter: TrackObject | undefined;
        /** Whether that is a new track (true), or the one from before the rest goes on (false). */
        startsTrack: boolean;
    } | null;
    /** What `undo` brings back; null when there is nothing to undo. */
    undo: { track: TrackObject; position: number | null; resting: boolean } | null;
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
        /** Number of steps of the pattern; 0 under one tempo. */
        stepCount: number;
        /** The step the current track was taken for, from 0, or null. */
        step: number | null;
        /** The tempo that applies to the current track: its step's, or the one tempo. Null for a step without a tempo. */
        current: number | null;
        /** The step and tempo of the next track. */
        nextStep: number | null;
        next: number | null;
        /** Under a pattern: all about the place of the track on screen, and of the one after it. Undefined when it has none. */
        place?: PatternPlace;
        nextPlace?: PatternPlace;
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
    /** It is the internet that is missing, not the Spotify app. */
    offline?: boolean;
}

export interface EngineDeps {
    player: PlaybackControls;
    clock: Clock;
    config: EngineConfig;
    options?: Partial<EngineOptions>;
    /** Left out where the phone cannot turn another app down. */
    fader?: Fader;
    /** Stands in for Math.random when shuffling. */
    random?: () => number;
    log?: (message: string, detail?: unknown) => void;
    /** Told each time the tracks of ours that Spotify's queue may hold are others, so that the next session can know. */
    onQueued?: (uris: readonly string[]) => void;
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
/** What a part or a rest has left at least when a new time for it is over already. */
export const TIME_IS_UP_MS = 5000;
/** How long before a change the signal is given. */
export const SIGNAL_BEFORE_MS = TIME_IS_UP_MS;
/** Later than this it is left out: it would not leave time to do anything. */
const SIGNAL_TOO_LATE_MS = 3000;
/** How long what a new choice replaced can be brought back. */
export const UNDO_MS = 10000;
/** After a pause the sound stays down this long, so that the last of it is not heard to rise. */
export const RAISE_AFTER_PAUSE_MS = 400;
/** After a resume that failed, how long the phone gets to turn the sound up before the next try. */
export const RAISE_SETTLE_MS = 300;
/**
 * How long a new command waits for a player call of the command it cancelled
 * before going ahead without it.
 */
export const CALL_ABANDON_MS = 4000;
/** After a report that a call has done its work, how long its answer may still take before the engine goes on without it. */
export const ANSWER_GRACE_MS = 300;
/** A report that may be from before the call is believed when the call has not been answered for this long. */
export const DOUBT_MS = 2000;
/** While Spotify still owes an answer, a call that is not vital is waited for this long at most: its answer may be stuck behind that one. */
export const STUCK_ANSWER_MS = 1000;
/** A call that has heard nothing for this long asks Spotify what it is doing. Until then the next track is heard before a rest. */
export const ASK_MS = 300;
/** The same, while Spotify still owes an answer: this one will be late as well. */
export const ASK_SOON_MS = 100;
/** How long after that it asks again, or goes on without an answer when what comes next is urgent. */
export const ASK_NEXT_MS = 400;

/** How many tracks of ours in Spotify's queue are kept in mind. */
const MAX_SEEDS = 30;

/** With the timer off, the next track goes into Spotify's queue this long before the end of the one that is on. */
export const QUEUE_BEFORE_END_MS = 20000;
/** So much music of ours waits in Spotify's queue while the app is not on the screen, */
export const QUEUE_AHEAD_MS = 45 * 60 * 1000;
/** in this many tracks at most. */
export const QUEUE_AHEAD = 15;
/** Spotify can fade two tracks into each other for up to 12 s: it goes on that much before the end. */
const CROSSFADE_MS = 13000;
/** Spotify is asked again when it does not take a track while the app leaves the screen, or does not skip one, but not forever. */
const MAX_REFUSALS = 3;
const ASK_AGAIN_MS = 300;
/** What Spotify said while the engine skipped past tracks in its queue can come this much later. */
const PASSED_MS = 2000;
/** How long the connection to Spotify may take to come back when the app is opened, and how often it is tried. */
const RECONNECT_MS = 5000;
const RECONNECT_CHECK_MS = 500;
/** The engine changes track itself this long before the end, when Spotify would go to the wrong one. */
export const CHANGE_BEFORE_END_MS = 1000;
/** A track that should have ended this long ago, with no word from Spotify, is asked about. */
const CHECK_AFTER_END_MS = 2000;
const CHECK_AGAIN_MS = 10000;

class Cancelled extends Error {
    constructor() {
        super('cancelled');
        this.name = 'Cancelled';
    }
}

class NoAnswer extends Error {
    constructor() {
        super('Spotify did not answer in time');
        this.name = 'NoAnswer';
    }
}

/** What Spotify reported, and what it means next to the report before it. */
interface Report {
    uri: string;
    isPaused: boolean;
    position: number;
    /** It is a track that the engine skips past. */
    passed: boolean;
    /** It is further back in the same track than Spotify was. */
    wentBack: boolean;
    before: { uri: string; isPaused: boolean; position: number } | null;
}

interface CallOptions {
    /** Whether a report shows that the call has done its work: since when, or null. The call then does not wait for its answer. */
    doneAt?: (report: Report) => number | null;
    /** The same, asked once after `DOUBT_MS`, of what was reported last. */
    doneByNow?: () => number | null;
    /** The command can go on without it. Fails with NoAnswer when it takes long while another answer is overdue. */
    optional?: boolean;
    /** What comes next should not wait, also when it is not known whether Spotify has done this. */
    isUrgent?: boolean;
}

interface Flow {
    /**
     * Runs one player call. Throws Cancelled when a new command took over
     * meanwhile. `fn` is given a way to ask whether the call still has work to
     * do: not when it was cancelled, or was seen to be done.
     */
    call: <T>(fn: (isWanted: () => boolean) => Promise<T>, options?: CallOptions) => Promise<T>;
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
    /** The change at its end has been announced with a signal. */
    signalled?: boolean;
    /** Where in the track the part began. */
    from?: number;
    timeIsUp?: boolean;
}

/** A track of ours in Spotify's own queue. */
interface Seed {
    uri: string;
    doubtful: boolean;
}

/**
 * The app left the screen with the timer off, and Spotify has gone on by
 * itself. Until it has told where it is, the engine does not know what it is on.
 */
interface Absence {
    /** When the current track was last known to be at `position`. */
    at: number;
    position: number;
    isPaused: boolean;
    /** The app is on the screen again. */
    isBack: boolean;
    /** Spotify was asked, and did not answer in time. Its first report tells. */
    isUnanswered: boolean;
    /** What it reported while a call was still waiting for the connection. */
    heard?: PlayerState;
}

interface Rest {
    endsAt: number;
    total: number;
    index: number;
    /** How much longer this one rest was made than the pattern says. */
    extra: number;
    /** Its end has been announced with a signal. */
    signalled?: boolean;
    /** How much of it is only there because a shorter time had passed already. */
    grace?: number;
    timeIsUp?: boolean;
    then: 'nextTrack' | 'resume';
    /** The next track is already cued and waits, paused, for the rest to end. */
    cued: boolean;
}

/** What was playing when something else was chosen, with all that belongs to it. */
interface Replaced {
    entry: PlanEntry;
    /** Null while it was being cued: at its intro. */
    position: number | null;
    phase: 'playing' | 'paused' | 'resting';
    /** The part, standing still. Empty when the track was only being started. */
    countdown: Countdown;
    /** The play time that part was made with. */
    playTime: number;
    rest: { rest: Rest; left: number } | null;
    source: TrackSource | null;
    shuffled: boolean;
    order: readonly TrackObject[];
    plan: TempoPlan | null;
    shelvedPlan: TempoPlan | null;
    upcoming: PlanEntry[];
    history: PlanEntry[];
    listed: TrackObject[];
    round: readonly TrackObject[];
    selectedTempo: number | null;
    selectionTempo: number | null;
    restIndex: number;
}

const NO_TRACKS: readonly TrackObject[] = [];

const NO_COUNTDOWN: Countdown = { endsAt: null, remaining: null, total: null, capped: false };

const restLengths = (pattern: readonly number[]): readonly number[] => (pattern.length > 0 ? pattern : DEFAULT_REST_PATTERN);

const describeError = (err: unknown): string => {
    if (err instanceof Error && err.message) {
        return err.message;
    }
    return typeof err === 'string' && err !== '' ? err : 'Unknown error';
};

/** Whether Spotify could not be reached, for want of a connection to the app or to the network. */
const isUnreachable = (err: unknown) => isConnectionError(err) || codeOf(err) === 'NETWORK_ERROR';

export class PlaybackEngine {
    private readonly player: PlaybackControls;
    private readonly clock: Clock;
    private readonly options: EngineOptions;
    private readonly fader: Fader | undefined;
    private readonly random: (() => number) | undefined;
    private readonly log: (message: string, detail?: unknown) => void;
    private readonly onQueued: (uris: readonly string[]) => void;
    private onSignal: () => void = () => undefined;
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
    private replaced: Replaced | null = null;
    private undoTimer: unknown = null;
    private signalTimer: unknown = null;
    /** What is being brought back, by the command of that generation. */
    private returning: { before: Replaced; generation: number } | null = null;
    /** The command that pauses the music, or keeps it paused after a rest: pressed, but perhaps not done yet. */
    private stoppedBy: number | null = null;
    private error: EngineError | null = null;
    /** What `retry()` does in the error phase. */
    private retryBody: FlowBody | null = null;
    /** The queued track that could not be played; Next passes over it. */
    /** Where the track that is being started stands in a pattern that was changed since. */
    private arrived: (PlanPlace & { track: TrackObject }) | null = null;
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
    /** What the queue goes round in: the list, or what was left of the one before when no track is at the tempo. */
    private round: readonly TrackObject[] = NO_TRACKS;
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
    /** The plan from before no track had the tags of the pattern any more. It goes on when one has. */
    private shelvedPlan: TempoPlan | null = null;

    /**
     * The tracks of ours that Spotify's own queue may still hold, first in
     * first out. Spotify does not tell, so an entry that Spotify may have used
     * without the engine seeing it is doubtful: another may then be queued
     * after it. Normally there is one entry at most.
     */
    private get seeds(): readonly Seed[] {
        return this.seedList;
    }

    private set seeds(seeds: readonly Seed[]) {
        const isSame = seeds.length === this.seedList.length && seeds.every(({ uri }, index) => uri === this.seedList[index].uri);
        this.seedList = seeds;
        if (!isSame) {
            this.onQueued(seeds.map(({ uri }) => uri));
        }
    }

    private seedList: readonly Seed[] = [];
    /** The track that was playing before the current one. */
    private leftUri: string | null = null;
    /** What Spotify last reported. */
    private observed: { uri: string; isPaused: boolean; position: number; at: number; passed?: boolean } | null = null;
    private guard: { uri: string; until: number } | null = null;
    /** The track the engine has just told Spotify to play, and whether Spotify has reported it since. */
    private awaited: { uri: string; arrived: boolean } | null = null;
    /** What the engine told Spotify to play lately and Spotify has not reported yet, in that order. */
    private unreported: readonly { uri: string; at: number }[] = [];
    /** Looks at a report for the call in flight. */
    private look: ((report: Report) => void) | null = null;
    /** When the last call was done according to a report; null when it was answered. */
    private doneAt: number | null = null;
    /** Since when the music is on that `ensurePlaying` started, when it was not answered in time. */
    private resumedAt: number | null = null;
    /** Calls that were done according to a report, and that Spotify has not answered yet. */
    private owed = 0;
    /** The engine paused the next track for the rest without knowing that it had started: it may do so in the rest. */
    private mayStartLate = false;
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
    /** Turns the sound down just before the countdown ends. */
    private fadeTimer: unknown = null;
    /** The sound is down, or on its way there. */
    private isLowered = false;
    /** With the timer off: wakes the engine around the end of the track. */
    private endTimer: unknown = null;
    /** The entry near the end of which the next one was put in Spotify's queue, or could not be. */
    private queuedAfter: PlanEntry | undefined;
    /** The app is not on the screen. */
    private isAway = false;
    private absence: Absence | null = null;
    /** How many times Next was pressed before it was known where Spotify is. Another command takes it back. */
    private nextsWhenBack = 0;
    /** How many times in a row Spotify did not take a track since the app left the screen. */
    private refusals = 0;
    /** The entry that has played to its end with nothing after it, so that Play goes on with the next one. */
    private finished: PlanEntry | undefined;
    /** The tracks in Spotify's queue that the engine skips past and Spotify has not reported yet, and until when it may. */
    private passed: { uris: readonly string[]; until: number } = { uris: [], until: 0 };
    /** Pause was pressed while the engine skips past them: the track is started, and paused. */
    private pauseWhenStarted = false;

    private snapshot: EngineSnapshot;
    private readonly listeners = new Set<() => void>();

    constructor(deps: EngineDeps) {
        this.player = deps.player;
        this.clock = deps.clock;
        this.config = deps.config;
        this.options = { ...DEFAULT_ENGINE_OPTIONS, ...deps.options };
        this.fader = deps.fader;
        this.random = deps.random;
        this.log = deps.log ?? (() => undefined);
        this.onQueued = deps.onQueued ?? (() => undefined);
        this.snapshot = this.buildSnapshot();
    }

    // ---- Reading the engine -------------------------------------------------

    /** `give` is called `SIGNAL_BEFORE_MS` before the timer stops, starts or changes the music, once each time. */
    setSignal(give: () => void): void {
        this.onSignal = give;
    }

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

    /**
     * Takes new settings. A change to the tempo filter rebuilds the queue,
     * wherever it was made. `chosen` is a tempo chosen for a playlist together
     * with them, as in chooseTempo: the queue is then built once, from all of
     * it, and kept when nothing matches that.
     */
    configure(config: EngineConfig, chosen?: { tempo: number | null; source: TrackSource }): void {
        const previous = this.config;
        this.config = config;
        if (!sameList(previous.restPattern, config.restPattern)) {
            this.restIndex = 0;
        }
        const modeChanged = previous.tempoMode !== config.tempoMode;
        const rangeChanged = previous.bpmRange !== config.bpmRange;
        const patternChanged = !sameSteps(previous.patternSteps, config.patternSteps);
        const filterChanged = config.tempoMode === 'pattern'
            ? modeChanged || (rangeChanged && temposOf(config.patternSteps).length > 0) || patternChanged
            : modeChanged || (rangeChanged && this.selectionTempo !== null);
        if (chosen || modeChanged || rangeChanged || patternChanged || previous.timerMode !== config.timerMode || previous.afterRest !== config.afterRest
            || previous.autoSkipTime !== config.autoSkipTime || !sameList(previous.restPattern, config.restPattern)) {
            // It was played with other settings.
            this.forgetReplaced();
        }
        if (chosen) {
            this.takeSource(chosen.source);
            this.selectedTempo = chosen.tempo;
            this.selectionTempo = chosen.tempo;
        }
        if (this.source && (filterChanged || chosen)) {
            this.rebuildQueue(!modeChanged && isSamePatternMoved(previous.patternSteps, config.patternSteps), previous.patternSteps);
        } else if (previous.trackTags !== config.trackTags && hasTags(config.patternSteps)) {
            this.refreshPlan();
        }
        this.publish();
        if (previous.softTransitions !== config.softTransitions) {
            if (!config.softTransitions) {
                this.raise();
            }
            if (!this.deaf && this.phase === 'playing') {
                this.armFadeTimer();
            }
        }
        if (previous.timerMode !== config.timerMode || previous.afterRest !== config.afterRest) {
            this.timerModeChanged(previous.timerMode);
        }
        const gotWholePart = previous.timerMode === 'off' && config.timerMode === 'skip';
        if (previous.autoSkipTime !== config.autoSkipTime && config.timerMode !== 'off' && !gotWholePart) {
            this.partTimeChanged();
        }
        if (previous.restPattern !== config.restPattern) {
            this.restTimeChanged(previous.restPattern);
        }
        this.seedSoon();
    }

    /**
     * A new play time holds for the part that is running, counted from when it
     * began: pressing + after − gives the time back. A part that is over by
     * the new time does not end under the finger, but a few seconds later.
     */
    private partTimeChanged(): void {
        const { endsAt, remaining, total, capped, from = 0 } = this.countdown;
        const left = endsAt !== null ? endsAt - this.clock.now() : remaining;
        if ((this.phase !== 'playing' && this.phase !== 'paused') || !this.current || left === null || left <= 0 || total === null) {
            return;
        }
        const played = total - left;
        const wanted = this.config.autoSkipTime - played;
        if (capped && wanted >= left) {
            // The track has no more to give.
            return;
        }
        // Just after the start Spotify has not said yet that it is past the intro.
        const position = Math.max(this.estimatePosition(), from + played);
        const untilOutro = this.currentDuration() - this.outro() - position;
        const least = Math.min(TIME_IS_UP_MS, Math.max(untilOutro, left));
        const next = Math.max(Math.min(wanted, untilOutro), least);
        this.countdown = {
            endsAt: endsAt !== null ? this.clock.now() + next : null,
            remaining: endsAt !== null ? null : next,
            total: played + next,
            capped: untilOutro <= next,
            from,
            signalled: this.countdown.signalled,
            timeIsUp: wanted <= 0 && next === TIME_IS_UP_MS,
        };
        this.publish();
        if (!this.deaf) {
            this.armCountdownTimer();
        }
    }

    /** The same for the rest that is going on. What it was made longer by with extendRest stays. */
    private restTimeChanged(previous: readonly number[]): void {
        const { rest } = this;
        const before = restLengths(previous);
        const lengths = restLengths(this.config.restPattern);
        const length = lengths[rest?.index ?? 0];
        // With a rest more or less in the pattern, the same place is not the same rest.
        if (this.phase !== 'resting' || !rest || lengths.length !== before.length || length === before[rest.index]) {
            return;
        }
        const left = rest.endsAt - this.clock.now();
        if (left <= 0) {
            return;
        }
        const rested = rest.total - left;
        const wanted = length + rest.extra - rested;
        const next = Math.min(Math.max(wanted, TIME_IS_UP_MS), REST_PATTERN_LIMITS.maxLength);
        this.rest = { ...rest, endsAt: this.clock.now() + next, total: rested + next, grace: Math.max(0, next - wanted), timeIsUp: wanted <= 0 };
        this.publish();
        if (this.deaf) {
            // The command that is under way waits for the new end by itself.
            return;
        }
        this.run(async (flow) => {
            if (this.phase !== 'resting' || !this.rest) {
                this.stabilise();
                return;
            }
            await this.finishRest(flow);
        });
    }

    /** From now on, that is: a part or a rest that is running keeps its time, and what is cued for after a rest stays. */
    private timerModeChanged(previous: TimerMode): void {
        const playing = this.phase === 'playing';
        if ((!playing && this.phase !== 'paused') || this.deaf || !this.current || this.absence?.isBack) {
            return;
        }
        const { endsAt, remaining } = this.countdown;
        const left = endsAt !== null ? endsAt - this.clock.now() : remaining;
        if (left === null) {
            if (playing) {
                // It played on without a countdown.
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
     * only the track that is on, which would then play again and again. A
     * pattern with tags or with several tracks in a row takes them in at once.
     */
    updateTracks(update: (tracks: readonly TrackObject[]) => readonly TrackObject[]): void {
        const kept = this.replaced?.source?.tracks;
        if (kept && update(kept).some((track, index) => track !== kept[index])) {
            // Its queue was made from the old tempos.
            this.forgetReplaced();
            this.publish();
        }
        const source = this.source;
        const tracks = source && update(source.tracks);
        if (!source || !tracks || tracks.every((track, index) => track === source.tracks[index])) {
            return;
        }
        this.takeSource({ ...source, tracks });
        if ((this.plan || this.shelvedPlan) && !isPlainPattern(this.config.patternSteps)) {
            this.refreshPlan();
        } else if (this.listed.length === 0) {
            const { upcoming, round } = this;
            this.rebuildQueue();
            if (this.listed.length > 0 && this.listed.every(track => track.uri === this.current?.track.uri)) {
                this.listed = [];
                this.round = round;
                this.upcoming = upcoming;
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
        this.rememberReplaced();
        // Under a pattern the rows are in the order of the steps, not shuffled.
        this.takeSource(source, this.config.tempoMode === 'pattern' ? false : undefined);
        this.restIndex = 0;
        this.arrived = null;
        this.history = [];
        this.startsFresh = true;
        // The list the track was picked from, and the tempo it was narrowed
        // to, become the selection: a tempo left over from another playlist
        // must not be applied to this one later.
        this.selectionTempo = tempo;
        this.listed = listed ? [...listed] : [track, ...upcoming];
        this.round = this.listed.length > 0 ? this.listed : [track, ...upcoming];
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
            // The first track of its step, also when its row is further down in it.
            entry = { track, ...plan.begin(track, plan.stepOf(track, step)) };
            plan.markPlayed(track.uri);
            plan.goOnFrom(entry);
            this.plan = plan;
            this.upcoming = [];
        } else {
            this.plan = null;
            entry = { track, step: null };
            this.upcoming = upcoming.map(item => ({ track: item, step: null }));
        }
        this.fillQueue(entry);
        this.announce('starting', entry);
        this.run(flow => this.start(flow, entry));
    }

    /**
     * "Shuffle": shuffles the playlist, plays the first track the tempo filter
     * gives of it and queues the rest. With nothing to play, what is playing
     * and its queue are left alone.
     */
    playShuffled(source: TrackSource, tempo: number | null): void {
        this.playFromTop(source, tempo, true);
    }

    /** "Play": the same in the playlist's own order, which turns Shuffle off. */
    playInOrder(source: TrackSource, tempo: number | null): void {
        this.playFromTop(source, tempo, false);
    }

    private playFromTop(source: TrackSource, tempo: number | null, shuffled: boolean): void {
        const before = this.whatPlays();
        if (shuffled) {
            // Another order each time.
            this.order = NO_TRACKS;
        }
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
            this.listed = this.atTempo(tempo);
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
        this.arrived = null;
        const entry = first;
        this.rememberReplaced(before);
        this.round = this.listed;
        this.restIndex = 0;
        this.history = [];
        this.startsFresh = true;
        this.upcoming = rest;
        this.fillQueue(entry);
        this.announce('starting', entry);
        this.run(flow => this.start(flow, entry));
    }

    /**
     * Goes to the next track now, without a rest. During a rest, this ends the
     * rest. `otherwise` is played when the queue only has this same track again.
     */
    next(otherwise?: TrackObject): void {
        if (this.nextsWhenBack > 0) {
            this.nextsWhenBack++;
            return;
        }
        if (this.absence?.isBack && this.absence.isPaused && this.phase === 'paused') {
            // Spotify is most likely where it was, and asleep: it answers when it is to play.
            this.absence = null;
        }
        if (this.absence?.isBack && !this.absence.isUnanswered) {
            // From the track that Spotify is on, which may be another than the one that is shown.
            this.run(flow => this.comeBack(flow));
            this.nextsWhenBack = 1;
            return;
        }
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
            this.upcoming = this.upcoming.slice(1);
            this.fillQueue(failed);
            this.failedEntry = null;
        }
        const back = this.history[this.history.length - 1];
        if (this.isSteppingTo(back)) {
            // Previous was pressed just before: this takes it back.
            this.commit(back, 'back');
        } else if (this.isSteppingTo(this.upcoming[0])) {
            // Pressed again before the track has started: one track further.
            this.commit(this.upcoming[0], 'forward');
        }
        const first = this.upcoming[0];
        const entry = otherwise && first?.track.uri === this.current?.track.uri ? { track: otherwise, step: null } : first;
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

    /** What is on, to come back to; null when nothing of ours is. */
    private whatPlays(): Replaced | null {
        const { phase, current, target, returning } = this;
        const arriving = phase === 'starting' || phase === 'introSkip';
        const entry = arriving ? target ?? current : current;
        if (!entry || phase === 'idle' || phase === 'error') {
            return null;
        }
        if (this.absence?.isBack && !(this.absence.isPaused && phase === 'paused')) {
            // The track on the screen may be long over, and what is on is not known yet.
            return null;
        }
        if (arriving && returning?.generation === this.generation) {
            // Something is being brought back right now: that is what was on.
            const { before } = returning;
            return this.pauseWhenStarted && before.phase === 'playing' ? { ...before, phase: 'paused' } : before;
        }
        const { endsAt, remaining } = this.countdown;
        const now = this.clock.now();
        const what: Replaced = {
            entry,
            position: phase === 'starting' ? 0 : phase === 'introSkip' || this.rest?.cued ? null : this.estimatePosition(),
            phase: !arriving ? phase : this.pauseWhenStarted ? 'paused' : 'playing',
            countdown: arriving ? NO_COUNTDOWN : { ...this.countdown, endsAt: null, remaining: endsAt !== null ? Math.max(0, endsAt - now) : remaining },
            playTime: this.config.autoSkipTime,
            rest: phase === 'resting' && this.rest ? { rest: this.rest, left: Math.max(0, this.rest.endsAt - now) } : null,
            source: this.source,
            shuffled: this.shuffled,
            order: this.order,
            plan: this.plan,
            shelvedPlan: this.shelvedPlan,
            upcoming: this.upcoming,
            history: this.history,
            listed: this.listed,
            round: this.round,
            selectedTempo: this.selectedTempo,
            selectionTempo: this.selectionTempo,
            restIndex: this.restIndex,
        };
        if (!arriving || !target) {
            if (this.stoppedBy === this.generation && (phase === 'playing' || (phase === 'resting' && this.rest?.then === 'resume'))) {
                what.phase = 'paused';
                what.rest = null;
            }
            return what;
        }
        // As it is a moment later, when Spotify has started the track.
        const [first, ...others] = this.upcoming;
        const left = this.startsFresh || !current ? [] : [current];
        if (first && (first === target || (first.track.uri === target.track.uri && current?.track.uri !== target.track.uri))) {
            what.upcoming = others;
            what.history = [...this.history, ...left];
        } else if (this.history.includes(target)) {
            what.history = this.history.filter(item => item !== target);
            what.upcoming = [...left.map(entry => ({ ...entry, heard: true })), ...this.upcoming];
        }
        if (this.cueBeforeRest?.then === 'hold') {
            what.phase = 'paused';
        } else if (this.cueBeforeRest?.then === 'rest') {
            const { rest, restIndex } = this.nextRest('resume', true);
            what.phase = 'resting';
            what.rest = { rest, left: rest.total };
            what.restIndex = restIndex;
        }
        return what;
    }

    /**
     * Something else was chosen. What was on can be brought back for a while.
     * Two wrong taps in a row: that is still what was on before the first.
     */
    private rememberReplaced(before = this.whatPlays()): void {
        this.replaced ??= before;
        this.stopUndoTimer();
        if (this.replaced) {
            this.undoTimer = this.clock.setTimeout(() => {
                this.forgetReplaced();
                this.publish();
            }, UNDO_MS);
        }
    }

    private forgetReplaced(): void {
        this.stopUndoTimer();
        this.replaced = null;
    }

    private stopUndoTimer(): void {
        if (this.undoTimer !== null) {
            this.clock.clearTimeout(this.undoTimer);
            this.undoTimer = null;
        }
    }

    /**
     * Brings back what the last Play, Shuffle or tap on a track replaced: the
     * track where it was, its queue, and what was left of the part or the rest.
     */
    undo(): void {
        const before = this.replaced;
        if (!before) {
            return;
        }
        this.forgetReplaced();
        this.source = before.source;
        this.shuffled = before.shuffled;
        this.order = before.order;
        this.plan = before.plan;
        this.shelvedPlan = before.shelvedPlan;
        this.upcoming = before.upcoming;
        this.history = before.history;
        this.listed = before.listed;
        this.round = before.round;
        this.selectedTempo = before.selectedTempo;
        this.selectionTempo = before.selectionTempo;
        this.restIndex = before.restIndex;
        this.revision++;
        this.startsFresh = true;
        this.steppedTo = null;
        this.target = before.entry;
        if ((this.plan ?? this.shelvedPlan)?.trackTags !== this.config.trackTags && hasTags(this.config.patternSteps)) {
            // Tags were put on or taken off since. Without a plan, no track had them until now.
            this.refreshPlan();
        }
        this.announce('introSkip', before.entry);
        this.run(flow => this.bringBack(flow, before));
        this.returning = { before, generation: this.generation };
    }

    private async bringBack(flow: Flow, before: Replaced): Promise<void> {
        const { entry, countdown } = before;
        this.returning = { before, generation: this.generation };
        this.announce('introSkip', entry);
        // The beginning of the track should not be heard.
        this.lower();
        this.expectJumpTo(entry.track.uri, 0);
        this.awaited = { uri: entry.track.uri, arrived: false };
        try {
            await this.moveTo(flow, entry, 'start');
        } catch (err) {
            this.rethrowCancelled(err);
            this.fail(entry, err, next => this.bringBack(next, before));
            await this.attempt(flow.call(() => this.player.pause()), 'pause after a failed play');
            return;
        }
        this.commit(entry, 'start', this.awaited?.arrived);
        const goesOn = before.phase === 'playing' && !this.pauseWhenStarted;
        const position = before.position ?? this.intro();
        await this.silence(flow, 'pause to go back');
        await flow.sleepUntil(this.clock.now() + SEEK_SETTLE_MS);
        await this.seekTo(flow, position, 'seek to where it was');
        if (goesOn) {
            const state = await this.readPlayer(flow);
            if (!await this.ensurePlaying(flow, entry.track, state)) {
                // With what was left, not a whole part.
                this.retryBody = next => this.bringBack(next, before);
                return;
            }
        } else {
            // A pause this soon after the play does not always take.
            await this.keepQuiet(flow);
        }
        this.target = undefined;
        this.returning = null;
        if (before.rest) {
            this.rest = { ...before.rest.rest, endsAt: this.clock.now() + before.rest.left };
            this.phase = 'resting';
            this.publish();
            await this.finishRest(flow);
            return;
        }
        if (countdown.remaining === null) {
            this.setCountdown(position, entry.track.duration_ms, goesOn);
        } else {
            this.countdown = countdown;
            if (goesOn) {
                this.unfreezeCountdown();
            }
        }
        if (goesOn) {
            this.countSince(this.resumedAt);
        }
        this.phase = goesOn ? 'playing' : 'paused';
        if (before.playTime !== this.config.autoSkipTime && this.config.timerMode !== 'off') {
            this.partTimeChanged();
        }
        this.publish();
        if (goesOn) {
            this.armCountdownTimer();
            await this.seed(flow);
        }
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
                } else if (this.clock.now() < this.passed.until) {
                    // Unless there are old tracks to skip past first: that can take seconds.
                    this.pauseWhenStarted = !this.pauseWhenStarted;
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
                await flow.call(() => this.player.pause(), this.stateSeen(this.current?.track.uri, true));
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
        this.stoppedBy = this.generation;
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
        this.stoppedBy = this.generation;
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
        const more = Math.max(0, endsAt - running.endsAt);
        // What a time that was up already gave it counts too, once it is made longer from there.
        const extra = running.extra + (running.grace ?? 0) + more;
        this.rest = { ...running, endsAt, total: running.total + more, extra, grace: 0, timeIsUp: false };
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
        const state = await this.readPlayer(flow);
        if (!(state ?? this.observed)?.isPaused) {
            await this.silence(flow, 'pause for the rest');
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
     * The user asked for the connection back, which `connect` sees to. A
     * Spotify that had to be woken plays. When the music was not on it is
     * paused again: what was paused stays paused, and a rest goes on.
     */
    async reconnect(connect: () => Promise<'connected' | 'woken' | 'failed'>): Promise<void> {
        const connecting = connect();
        const wasQuiet = this.phase === 'paused' || this.phase === 'resting'
            || ((this.phase === 'idle' || this.phase === 'error') && (this.observed?.isPaused ?? true));
        if (wasQuiet) {
            // As a command, so that the music it starts is not taken for a play
            // pressed on a remote. Any button pressed meanwhile takes over.
            this.run(async (flow) => {
                if (await flow.call(() => connecting) === 'woken') {
                    await this.silence(flow, 'pause after waking Spotify');
                }
                if (this.phase === 'resting') {
                    await this.finishRest(flow);
                }
            });
        }
        await connecting;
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
        this.round = NO_TRACKS;
        this.revision++;
        this.plan = null;
        this.shelvedPlan = null;
        // They are still there.
        this.doubtSeeds();
        this.absence = null;
        this.nextsWhenBack = 0;
        this.leftUri = null;
        this.observed = null;
        this.guard = null;
        this.missed = false;
        this.awaited = null;
        this.steppedTo = null;
        this.forgetReplaced();
        this.publish();
    }

    /** The tracks that a session before this one left in Spotify's queue, as `onQueued` told. */
    restoreQueued(uris: readonly string[]): void {
        // Not told on: it is known, and as old as it was.
        this.seedList = [...uris.map(uri => ({ uri, doubtful: true })), ...this.seeds].slice(-MAX_SEEDS);
    }

    /** The app is in front again: whatever came due while it was away happens now. */
    sync(): void {
        this.isAway = false;
        this.recheckWait?.();
        if (this.absence) {
            this.absence.isBack = true;
            this.absence.isUnanswered = false;
        }
        if (this.deaf) {
            return;
        }
        if (this.absence) {
            this.run(flow => this.comeBack(flow));
        } else {
            this.armCountdownTimer();
        }
    }

    /** The app leaves the screen. Soon nothing here runs any more, so with the timer off Spotify gets the tracks to go on with. */
    leave(): void {
        this.isAway = true;
        this.refusals = 0;
        // Nothing here may run any more when it is time to turn it up.
        this.raise();
        this.nextsWhenBack = 0;
        if (this.absence) {
            // Away again before Spotify had answered.
            this.absence = { ...this.absence, isBack: false, isUnanswered: false, heard: undefined };
        } else if (this.config.timerMode === 'off' && this.current && (this.phase === 'playing' || this.phase === 'paused' || this.phase === 'introSkip')) {
            this.noteAbsence();
        }
        if (this.config.timerMode === 'off') {
            // A command that is running does it when it is done.
            this.seedSoon();
        }
    }

    private noteAbsence(): void {
        this.absence = {
            at: this.clock.now(), position: this.estimatePosition(), isPaused: this.phase === 'paused', isBack: false, isUnanswered: false,
        };
    }

    // ---- What Spotify reports -----------------------------------------------

    /** Takes a player state from Spotify: a pause or play pressed elsewhere, or another track. */
    handlePlayerState(state: PlayerState): void {
        const before = this.observed;
        const uri = state.track.uri;
        // Worked out before the new report takes the place of the old one.
        const reached = this.reachedPosition();
        const passed = this.takePassed(uri);
        this.observed = { uri, isPaused: state.isPaused, position: state.playbackPosition, at: this.clock.now(), passed };
        const current = this.current;
        if (!state.isPaused) {
            this.finished = undefined;
        }
        if (this.awaited?.uri === uri) {
            this.awaited.arrived = true;
        }
        const sameTrackBefore = before !== null && before.uri === uri;
        const wentBack = sameTrackBefore && (
            state.playbackPosition < before.position - REMOTE_PREVIOUS_JUMP_MS
            || (reached >= RESTART_ESTIMATE_MS && state.playbackPosition < reached - REMOTE_PREVIOUS_JUMP_MS)
        );
        this.unreported = this.unreported.slice(this.unreported.findIndex(play => play.uri === uri) + 1);
        this.look?.({ uri, isPaused: state.isPaused, position: state.playbackPosition, passed, wentBack, before });
        if (this.absence?.isBack) {
            // With an answer after all, it is looked at when what is running is done.
            this.absence = { ...this.absence, heard: state, isUnanswered: false };
            if (!this.deaf) {
                this.run(flow => this.comeBack(flow));
            }
            return;
        }
        if (this.absence) {
            // Not on the screen, but still running.
            this.absence = { ...this.absence, at: this.clock.now(), position: state.playbackPosition, isPaused: state.isPaused };
        }
        if (uri !== current?.track.uri && uri !== this.target?.track.uri && uri !== this.leftUri && !this.mayBeQueued(uri)
            && !passed) {
            // Spotify plays its queue before anything else, so ours may be
            // used up by now. Or this was ahead of it, or picked by hand.
            this.doubtSeeds();
        }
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
            if (jumpedBack && !state.isPaused && !passed) {
                this.takeRestarted(uri);
            }
            return;
        }
        if (current && before?.uri === current.track.uri && !this.guard && this.phase === 'playing' && this.config.timerMode === 'off'
            && this.hasPlayedOut(state, reached)) {
            this.run(flow => this.goOnAfterEnd(flow, state, reached));
            return;
        }
        this.armEndTimer();
        if (this.noticeOtherTrack(reached) || !current || this.phase === 'idle' || this.phase === 'error'
            || uri !== current.track.uri) {
            return;
        }
        if (this.phase === 'resting') {
            if (!state.isPaused && atStart && this.mayStartLate) {
                this.mayStartLate = false;
                this.run(flow => this.quietLateStart(flow));
            } else if (!state.isPaused && (jumpedBack || (sameTrackBefore && before.isPaused))) {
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
            if (this.takeRestarted(uri)) {
                // This very track was also the one of ours in Spotify's queue
                // (the engine reached it by itself, and the queue cannot be
                // edited). Spotify starting it from the top is then what
                // "next" on a remote does, and cannot be told from "previous":
                // it is taken for the far more common "next".
                const next = this.upcoming[0];
                if (this.config.timerMode === 'off' && next?.track.uri === uri) {
                    // It is the next one already.
                    this.run(flow => this.land(flow, next, 'forward', false));
                } else {
                    this.next();
                }
            } else if (reached < this.currentDuration() - REMOTE_PREVIOUS_JUMP_MS) {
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
        if (observed.passed) {
            // The engine skipped past it on its way here, and the report comes late.
            return true;
        }
        if (this.endedAtCountdown(reached) || this.partIsOverdue(observed)) {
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
     * leads to already.
     */
    private partIsOverdue({ uri, isPaused }: { uri: string; isPaused: boolean }): boolean {
        return this.phase === 'playing' && !isPaused && this.config.timerMode !== 'off' && this.isCountdownLate()
            && uri !== this.upcoming[0]?.track.uri;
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
                && state.playbackPosition < this.intro() - EARLY_RESTART_MS);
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
            } else if (restarted && this.mayBeQueued(uri)) {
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

    /** The track that waits for the end of the rest took so long to start that its pause came first. The rest goes on. */
    private async quietLateStart(flow: Flow): Promise<void> {
        if (this.phase !== 'resting' || !this.rest) {
            this.stabilise();
            return;
        }
        await this.silence(flow, 'pause a late start');
        await this.seekTo(flow, this.intro(), 'seek to the intro');
        await this.finishRest(flow);
    }

    // ---- The command path ---------------------------------------------------

    private run(body: FlowBody): void {
        const generation = ++this.generation;
        this.cueBeforeRest = null;
        this.skippingTo = null;
        this.nextsWhenBack = 0;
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
                    if (this.absence?.isBack && !this.absence.isUnanswered) {
                        this.run(next => this.comeBack(next));
                    } else if (this.missed) {
                        this.noticeOtherTrack();
                    }
                    if (generation === this.generation) {
                        // Unless the line above gave a new command.
                        this.armCountdownTimer();
                        if (this.isAway && this.config.timerMode === 'off') {
                            // What ran may have cut short the queueing, or come just before it.
                            this.seedSoon();
                        }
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

        const call = <T>(fn: (isWanted: () => boolean) => Promise<T>, { doneAt, doneByNow, optional, isUrgent }: CallOptions = {}): Promise<T> => {
            if (!alive()) {
                return Promise.reject(new Cancelled());
            }
            return new Promise<T>((resolve, reject) => {
                /** Answered, or gone on without the answer. */
                let isOver = false;
                let timer: unknown = null;
                let doubtTimer: unknown = null;
                let askTimer: unknown = null;
                /** What is being looked at is an answer to a question, not a report. */
                let isAsked = false;
                const told = this.clock.now();
                let setOver = () => {};
                pendingCall = new Promise<void>((over) => {
                    setOver = over;
                });
                const stopTimer = () => {
                    if (timer !== null) {
                        this.clock.clearTimeout(timer);
                        timer = null;
                    }
                };
                const finish = (goOn: () => void) => {
                    isOver = true;
                    stopTimer();
                    if (doubtTimer !== null) {
                        this.clock.clearTimeout(doubtTimer);
                    }
                    if (askTimer !== null) {
                        this.clock.clearTimeout(askTimer);
                    }
                    if (this.look === look) {
                        this.look = null;
                    }
                    if (alive()) {
                        this.abortWait = null;
                        goOn();
                    } else {
                        reject(new Cancelled());
                    }
                    setOver();
                };
                /** Its answer may still come, and changes nothing then. */
                const finishUnanswered = (goOn: () => void) => {
                    this.owed++;
                    finish(goOn);
                };
                const finishDone = (at: number) => finishUnanswered(() => {
                    this.doneAt = at;
                    // Only what gives nothing back is seen to be done.
                    resolve(undefined as T);
                });
                const look = doneAt && ((report: Report) => {
                    const at = isOver ? null : doneAt(report);
                    if (at === null) {
                        return;
                    }
                    this.look = null;
                    stopTimer();
                    if (isAsked) {
                        finishDone(at);
                    } else {
                        timer = this.clock.setTimeout(() => finishDone(at), ANSWER_GRACE_MS);
                    }
                });
                /** Whether it still waits for a sign that it is done. */
                const isWaiting = () => alive() && !isOver && this.look === look;
                const ask = () => {
                    const askedAt = this.clock.now();
                    let isAnswered = false;
                    this.player.peekPlayerState?.().then((state) => {
                        isAnswered = true;
                        // An old answer tells what was.
                        if (state && isWaiting() && this.clock.now() - askedAt < STUCK_ANSWER_MS) {
                            isAsked = true;
                            this.handlePlayerState(state);
                            isAsked = false;
                        }
                    }, () => {
                        isAnswered = true;
                    });
                    askTimer = this.clock.setTimeout(() => {
                        if (!isWaiting()) {
                            return;
                        }
                        if (!isAnswered && isUrgent) {
                            this.mayStartLate = true;
                            finishDone(told);
                            return;
                        }
                        ask();
                    }, ASK_NEXT_MS);
                };
                this.look = look ?? null;
                this.doneAt = null;
                if (look && this.player.peekPlayerState) {
                    askTimer = this.clock.setTimeout(() => {
                        if (isWaiting()) {
                            ask();
                        }
                    }, this.owed > 0 ? ASK_SOON_MS : ASK_MS);
                }
                this.abortWait = () => reject(new Cancelled());
                if (doneByNow) {
                    doubtTimer = this.clock.setTimeout(() => {
                        const at = doneByNow();
                        if (at !== null) {
                            finishDone(at);
                        }
                    }, DOUBT_MS);
                }
                if (optional && this.owed > 0) {
                    timer = this.clock.setTimeout(() => finishUnanswered(() => reject(new NoAnswer())), STUCK_ANSWER_MS);
                }
                (async () => fn(() => alive() && !isOver))().then(
                    (value) => {
                        if (isOver) {
                            this.owed--;
                        } else {
                            finish(() => resolve(value));
                        }
                    },
                    (err) => {
                        if (isOver) {
                            this.owed--;
                            this.log('a call failed after it had done its work', err);
                        } else {
                            finish(() => reject(err));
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

    /** Pauses the current track. A failure does not stop the command. */
    private async silence(flow: Flow, what: string): Promise<void> {
        await this.attempt(flow.call(() => this.player.pause(), this.stateSeen(this.current?.track.uri, true)), what);
    }

    private async seekTo(flow: Flow, position: number, what: string): Promise<void> {
        const uri = this.current?.track.uri;
        const isThere = (at: number) => Math.abs(at - position) < EARLY_RESTART_MS;
        await this.attempt(flow.call(isWanted => this.player.seek(position, isWanted), {
            doneAt: report => (report.uri === uri && report.before?.uri === uri
                && isThere(report.position) && !isThere(report.before.position) ? this.clock.now() : null),
            optional: true,
        }), what);
    }

    /** What Spotify is doing; undefined when it does not say, or not in time. */
    private readPlayer(flow: Flow): Promise<PlayerState | undefined> {
        return this.attempt(flow.call(() => this.player.getPlayerState(), { optional: true }), 'read the player');
    }

    /** Whether Spotify reports that a track was paused, or goes on, when that is what it was told. */
    private stateSeen(uri: string | undefined, isPaused: boolean): CallOptions {
        const told = this.clock.now();
        const isIt = (state: { uri: string; isPaused: boolean } | null) => state?.uri === uri && state?.isPaused === isPaused;
        return {
            doneAt: ({ before, ...now }) => (isIt(now) && before?.uri === uri && !isIt(before) ? this.clock.now() : null),
            // It may have been so already.
            doneByNow: () => (this.observed && isIt(this.observed) ? Math.max(told, this.observed.at) : null),
        };
    }

    /**
     * Whether a report shows that a track has started from its beginning,
     * because of what the engine is about to tell Spotify. It may also be one
     * from before that: of the same track that was on already, or of an earlier
     * time that the engine played it, moments ago. In doubt it does not count
     * until `DOUBT_MS` have passed: reports are not that late.
     */
    private startSeen(uri: string): (report: Report) => number | null {
        const told = this.clock.now();
        const last = this.unreported.map(play => play.uri).lastIndexOf(uri);
        /** Spotify has yet to report an earlier start of this track. Once it reports one of these, that is behind it. */
        let playedSince = last === -1 ? null : this.unreported.slice(last + 1).map(play => play.uri);
        return (report) => {
            if (report.uri !== uri) {
                if (playedSince?.includes(report.uri)) {
                    playedSince = null;
                }
                return null;
            }
            const { isPaused, position, wentBack, before } = report;
            const now = this.clock.now();
            const isNew = !playedSince && (before?.uri !== uri || before.isPaused || wentBack);
            if (isPaused || !(isNew || now - told >= DOUBT_MS) || position > now - told + REMOTE_PREVIOUS_JUMP_MS) {
                return null;
            }
            return Math.max(told, now - position);
        };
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

    /** Starts a track from its beginning: one the user picked, or the next one of ours with the timer off. */
    private async start(flow: Flow, entry: PlanEntry, direction: Direction = 'start'): Promise<void> {
        this.announce('starting', entry);
        this.expectJumpTo(entry.track.uri, 0);
        this.awaited = { uri: entry.track.uri, arrived: false };
        try {
            await this.moveTo(flow, entry, direction);
        } catch (err) {
            this.rethrowCancelled(err);
            this.fail(entry, err, next => this.start(next, entry, direction), direction === 'forward');
            await this.attempt(flow.call(() => this.player.pause()), 'pause after a failed play');
            return;
        }
        const startedAt = this.doneAt;
        this.commit(entry, direction, this.awaited?.arrived);
        this.target = undefined;
        const isPaused = this.pauseWhenStarted;
        if (isPaused) {
            await this.silence(flow, 'pause');
        }
        this.setCountdown(0, entry.track.duration_ms, !isPaused);
        this.countSince(startedAt);
        this.phase = isPaused ? 'paused' : 'playing';
        this.publish();
        if (!isPaused) {
            this.armCountdownTimer();
            await this.seed(flow);
        }
    }

    /**
     * Moves to a track and cues it past its intro. Spotify can only start a
     * track playing from its beginning, so: play, pause at once, seek to the
     * intro while it is silent, and resume. With `goOn` false the track is
     * left paused at its intro.
     *
     * @returns whether the track was started
     */
    private async cue(flow: Flow, entry: PlanEntry, direction: Direction, goOn: boolean, intoRest = false): Promise<boolean> {
        const again: FlowBody = next => this.cue(next, entry, direction, true).then(() => undefined);
        this.announce('introSkip', entry);
        // Whatever was heard until now, the beginning of the track should not be.
        this.lower();
        this.expectJumpTo(entry.track.uri, 0);
        this.awaited = { uri: entry.track.uri, arrived: false };
        try {
            await this.moveTo(flow, entry, direction, intoRest);
        } catch (err) {
            this.rethrowCancelled(err);
            this.fail(entry, err, again, direction === 'forward');
            await this.attempt(flow.call(() => this.player.pause()), 'pause after a failed play');
            return false;
        }
        this.commit(entry, direction, this.awaited?.arrived);
        const resume = goOn && !this.pauseWhenStarted;
        await this.silence(flow, 'pause to cue');
        await flow.sleepUntil(this.clock.now() + SEEK_SETTLE_MS);
        await this.seekTo(flow, this.intro(), 'seek to the intro');
        if (resume) {
            const state = await this.readPlayer(flow);
            if (!await this.ensurePlaying(flow, entry.track, state)) {
                return false;
            }
        } else {
            // A pause this soon after the play does not always take.
            await this.keepQuiet(flow);
            if (this.mayStartLate) {
                // It may have started only after the first one.
                await this.seekTo(flow, this.intro(), 'seek to the intro again');
            }
        }
        this.target = undefined;
        if (intoRest) {
            // The countdown is set when the music goes on.
            return true;
        }
        this.setPart(resume);
        if (resume) {
            this.countSince(this.resumedAt);
        }
        this.phase = resume ? 'playing' : 'paused';
        this.publish();
        if (resume) {
            this.armCountdownTimer();
            await this.seed(flow);
        }
        return true;
    }

    /**
     * Makes Spotify play a track. With the timer off, what waits in Spotify's
     * queue is played after it, and the only way to take something out of
     * there is to skip past it. So the track is taken from the queue when it
     * waits there, and tracks that should not follow it any more are skipped.
     */
    private async moveTo(flow: Flow, entry: PlanEntry, direction: Direction, isUrgent = false): Promise<void> {
        if (this.absence?.isBack) {
            // Something was picked before it was known where Spotify is.
            this.forgetAbsence();
        }
        const { count, arrives } = this.config.timerMode === 'off' && direction !== 'back'
            ? this.skipsTo(entry)
            : { count: 0, arrives: false };
        this.pauseWhenStarted = false;
        this.mayStartLate = false;
        this.passed = { uris: [], until: 0 };
        let failures = 0;
        for (let left = count; left > 0 && this.seeds.length > 0 && failures < MAX_REFUSALS;) {
            const after = await this.skipSeed(flow, left);
            failures += after === left ? 1 : 0;
            left = after ?? 0;
        }
        if (arrives) {
            const state = await this.attempt(flow.call(() => this.player.getPlayerState()), 'read the player');
            if (state?.track.uri === entry.track.uri && !state.isPaused) {
                return;
            }
            this.doubtSeeds();
        }
        // It may have been one of those that were skipped, and reported as such.
        const { uri } = entry.track;
        this.awaited = { uri, arrived: false };
        const now = this.clock.now();
        this.unreported = this.unreported.filter(({ at }) => now - at < TRACK_CHANGE_GUARD_MS);
        const startSeen = this.startSeen(uri);
        this.unreported = [...this.unreported, { uri, at: now }];
        await flow.call(isWanted => this.player.playUri(uri, isWanted), {
            // Not one of those that were skipped, reported late.
            doneAt: report => (report.passed ? null : startSeen(report)),
            doneByNow: () => {
                const { observed } = this;
                const position = this.reachedPosition();
                const isOn = observed?.uri === uri && !observed.isPaused && !observed.passed;
                return isOn && position <= this.clock.now() - now + REMOTE_PREVIOUS_JUMP_MS ? Math.max(now, this.clock.now() - position) : null;
            },
            isUrgent,
        });
    }

    /** Skips to the first track in Spotify's queue, of `count` to skip. Returns how many are left of those: all of them when it failed, null when Spotify cannot be reached. */
    private async skipSeed(flow: Flow, count: number): Promise<number | null> {
        const before = this.seeds;
        const isUnsure = before.slice(0, count).some(({ doubtful }) => doubtful);
        const passed = this.passed.uris;
        const startSeen = this.startSeen(before[0].uri);
        this.passed = { uris: [...passed, before[0].uri], until: this.clock.now() + PASSED_MS };
        try {
            await flow.call((isWanted) => {
                this.seeds = before.slice(1);
                return this.player.skipToNext(isWanted);
            }, { doneAt: startSeen });
        } catch (err) {
            this.rethrowCancelled(err);
            this.log('could not skip a queued track', err);
            this.seeds = before;
            this.doubtSeeds();
            this.passed = { ...this.passed, uris: passed };
            return isConnectionError(err) ? null : count;
        }
        this.passed = { ...this.passed, until: this.clock.now() + PASSED_MS };
        const state = isUnsure
            ? await this.attempt(flow.call(() => this.player.getPlayerState()), 'read the player')
            : undefined;
        if (!state) {
            return count - 1;
        }
        // Some may have been played already. When it is on none of them, nothing of ours is left.
        const at = before.findIndex(({ uri }) => uri === state.track.uri);
        this.seeds = at === -1 ? [] : before.slice(at + 1);
        if (at > 0 && this.observed?.uri !== state.track.uri) {
            // That is the one that will be reported.
            this.passed = { ...this.passed, uris: [...passed, state.track.uri] };
        }
        return at === -1 ? 0 : Math.max(count - at - 1, 0);
    }

    /** Whether a report of `uri` is of a track the engine skips past. Each of those is reported once. */
    private takePassed(uri: string): boolean {
        const { uris, until } = this.passed;
        const at = this.clock.now() < until ? uris.indexOf(uri) : -1;
        if (at !== -1) {
            this.passed = { uris: uris.slice(at + 1), until };
        }
        return at !== -1;
    }

    /** How many tracks in Spotify's queue to skip before `entry` is played, and whether the last skip leads to it. */
    private skipsTo(entry: PlanEntry): { count: number; arrives: boolean } {
        const { seeds } = this;
        this.fillQueue(entry, seeds.length + 1);
        const after = this.upcoming[0]?.track.uri === entry.track.uri ? this.upcoming.slice(1) : this.upcoming;
        /** Whether what waits from there on is what should come after `entry`. */
        const fits = (from: number) => seeds.slice(from).every((seed, index) => !seed.doubtful && seed.uri === after[index]?.track.uri);
        const at = seeds.findIndex((seed, index) => !seed.doubtful && seed.uri === entry.track.uri && fits(index + 1));
        if (at !== -1) {
            return { count: at + 1, arrives: true };
        }
        return { count: fits(0) ? 0 : seeds.length, arrives: false };
    }

    // ---- With the timer off -------------------------------------------------

    /** Whether the track that was on has come to its end, going by what Spotify says now. `reached` is how far it should have come. */
    private hasPlayedOut(state: PlayerState, reached: number): boolean {
        const { isPaused, playbackPosition, track: { uri } } = state;
        const isQueued = !isPaused && this.findSeed(uri, reached) !== -1;
        // One that should not come any more can be faded to as well.
        const isFadedTo = isQueued || (!isPaused && uri !== this.current?.track.uri && this.mayBeQueued(uri));
        if (reached < this.currentDuration() - (isFadedTo ? CROSSFADE_MS : REMOTE_PREVIOUS_JUMP_MS)) {
            return false;
        }
        // On the same track, time alone says nothing: it may have been paused
        // or moved back while the app was away.
        return uri !== this.current?.track.uri
            || (playbackPosition < reached - REMOTE_PREVIOUS_JUMP_MS && (isQueued || playbackPosition < REMOTE_PREVIOUS_JUMP_MS));
    }

    /** The track has played to its end. Spotify is on the next one of ours already, or the engine starts that. */
    private async goOnAfterEnd(flow: Flow, state: PlayerState, reached: number): Promise<void> {
        const { isPaused, playbackPosition, track: { uri } } = state;
        const stopped = isPaused && uri === this.current?.track.uri;
        const seed = stopped ? -1 : this.findSeed(uri, reached);
        if (seed !== -1) {
            // Back at the start of the last one that waited: that has played too.
            const isFinished = isPaused && seed === this.seeds.length - 1 && playbackPosition < REMOTE_PREVIOUS_JUMP_MS;
            await this.followSeed(flow, seed, isPaused, true);
            if (isFinished) {
                this.finished = this.current;
            }
            return;
        }
        this.doubtSeeds();
        const next = this.upcoming[0];
        if (!next || (isPaused && (!stopped || reached - this.currentDuration() >= LATE_COUNTDOWN_MS))) {
            // It has been silent for a while: nothing starts by itself when
            // the app is opened again.
            if (stopped) {
                this.finished = this.current;
            }
            this.freezeCountdown();
            this.phase = 'paused';
            this.publish();
        } else if (!isPaused && uri === next.track.uri) {
            await this.land(flow, next, 'forward', false, true);
        } else {
            await this.start(flow, next, 'forward');
        }
    }

    /** Which of our upcoming tracks each track in Spotify's queue is; null for one that should not come any more. */
    private seedPlaces(): (number | null)[] {
        let place = 0;
        return this.seeds.map(({ uri, doubtful }) => (
            !doubtful && this.upcoming[place]?.track.uri === uri ? place++ : null
        ));
    }

    /** Whether Spotify goes to our next track by itself, and then on with ours. */
    private isNextQueued(): boolean {
        const places = this.seedPlaces();
        // An old one further back would come later, perhaps with the phone locked.
        return places[0] === 0 && !places.includes(null);
    }

    /**
     * Where in Spotify's queue the track it went on to was, when that is one
     * that should come. In a short list the same track is there several times:
     * the time that has passed tells which it is.
     */
    private findSeed(uri: string, reached: number): number {
        const places = this.seedPlaces();
        let expected = 0;
        let left = reached - this.currentDuration();
        for (const { track } of this.upcoming) {
            const length = track.duration_ms || Infinity;
            if (left < length) {
                break;
            }
            left -= length;
            expected++;
        }
        const far = (at: number) => Math.abs((places[at] ?? 0) - expected);
        return places.reduce<number>((best, place, at) => (
            place !== null && this.seeds[at].uri === uri && (best === -1 || far(at) < far(best)) ? at : best
        ), -1);
    }

    /** Spotify went on to a track of ours in its queue, past the ones before it. */
    private async followSeed(flow: Flow, seed: number, isPaused: boolean, whole: boolean): Promise<void> {
        const place = this.seedPlaces()[seed] ?? 0;
        this.seeds = this.seeds.slice(seed + 1);
        for (let passed = 0; passed < place; passed++) {
            this.commit(this.upcoming[0], 'forward', true);
        }
        await this.land(flow, this.upcoming[0], 'forward', isPaused, whole);
    }

    /**
     * Wakes the engine when something is to be done around the end of the
     * track: queue the next one, start it when Spotify would go to another,
     * and ask when Spotify has not said that it went on.
     */
    private armEndTimer(): void {
        this.stopEndTimer();
        const left = this.currentDuration() - this.estimatePosition();
        if (this.phase !== 'playing' || this.config.timerMode !== 'off' || !Number.isFinite(left)) {
            return;
        }
        const wait = [QUEUE_BEFORE_END_MS, CHANGE_BEFORE_END_MS, -CHECK_AFTER_END_MS]
            .map(before => left - before)
            .find(ms => ms > 0);
        this.endTimer = this.clock.setTimeout(this.onEndTimer, this.shouldQueueNow(left) ? 0 : wait ?? CHECK_AGAIN_MS);
    }

    /** Once for each time a track plays: what could not be queued is started by the engine. */
    private shouldQueueNow(left: number): boolean {
        return left <= QUEUE_BEFORE_END_MS && left > CHANGE_BEFORE_END_MS && this.seeds.length === 0 && this.queuedAfter !== this.current;
    }

    private stopEndTimer(): void {
        if (this.endTimer !== null) {
            this.clock.clearTimeout(this.endTimer);
            this.endTimer = null;
        }
    }

    private onEndTimer = (): void => {
        this.endTimer = null;
        if (this.phase !== 'playing' || this.config.timerMode !== 'off' || this.deaf) {
            // What is running sets it again.
            return;
        }
        const left = this.currentDuration() - this.estimatePosition();
        const next = this.upcoming[0];
        if (left <= -CHECK_AFTER_END_MS) {
            this.run(async (flow) => {
                if (!await this.lookPastEnd(flow) && this.observed?.isPaused) {
                    this.freezeCountdown();
                    this.phase = 'paused';
                    this.publish();
                }
            });
        } else if (left > 0 && left <= CHANGE_BEFORE_END_MS && next && !this.isNextQueued()) {
            this.run(flow => this.start(flow, next, 'forward'));
        } else if (this.shouldQueueNow(left)) {
            this.queuedAfter = this.current;
            this.seedSoon();
        } else {
            this.armEndTimer();
        }
    };

    /**
     * The track should have ended by now. Spotify is asked what it is on.
     *
     * @returns whether that led to something
     */
    private async lookPastEnd(flow: Flow): Promise<boolean> {
        const reached = this.estimatePosition();
        const state = await this.attempt(flow.call(() => this.player.getPlayerState()), 'read the player');
        if (state && this.absence?.isBack) {
            await this.catchUp(flow, this.absence, state);
            return true;
        }
        if (!state || this.config.timerMode !== 'off') {
            return false;
        }
        // As good as a report, which may never come.
        this.observed = { uri: state.track.uri, isPaused: state.isPaused, position: state.playbackPosition, at: this.clock.now() };
        if (this.hasPlayedOut(state, reached)) {
            await this.goOnAfterEnd(flow, state, reached);
            return true;
        }
        // Not over yet, wherever the time went.
        if (state.track.uri !== this.current?.track.uri) {
            // Looked at when this is done.
            this.missed = true;
        }
        return false;
    }

    /**
     * The app is on the screen again. Spotify is asked where it is, before
     * anything else counts. The connection is on its way back, so it may not
     * answer at once: that does not mean that the music stopped.
     */
    private async comeBack(flow: Flow): Promise<void> {
        const since = this.clock.now();
        const ask = async () => await this.attempt(flow.call(() => this.player.getPlayerState()), 'read the player') ?? this.absence?.heard;
        let state = await ask();
        while (!state && this.clock.now() - since < RECONNECT_MS) {
            await flow.sleepUntil(this.clock.now() + RECONNECT_CHECK_MS);
            state = await ask();
        }
        const { absence, generation } = this;
        let nexts = this.nextsWhenBack;
        this.nextsWhenBack = 0;
        if (absence && state) {
            await this.catchUp(flow, absence, state);
        } else if (absence) {
            absence.isUnanswered = true;
        }
        if (nexts > 0 && generation !== this.generation) {
            // It was not on a track of ours, and has been sent to our next one.
            nexts--;
        }
        for (let pressed = 0; pressed < nexts; pressed++) {
            this.next();
        }
    }

    /**
     * Takes over what Spotify is on after an absence, without touching the
     * music. Whatever was changed since the app came back, another tempo or a
     * timer, counts from there.
     */
    private async catchUp(flow: Flow, absence: Absence, state: PlayerState): Promise<void> {
        const { isPaused, playbackPosition: position, track: { uri } } = state;
        const { current } = this;
        // When the app has left once more, the next return counts from here.
        this.absence = this.isAway ? { at: this.clock.now(), position, isPaused, isBack: false, isUnanswered: false } : null;
        this.missed = false;
        this.observed = { uri, isPaused, position, at: this.clock.now() };
        if (!current) {
            return;
        }
        // At most: it may have been paused for a while.
        const reached = absence.position + this.clock.now() - absence.at;
        const isCurrent = uri === current.track.uri;
        const isAtStart = position < REMOTE_PREVIOUS_JUMP_MS;
        const isWhereItWas = isCurrent && (Math.abs(position - reached) < REMOTE_PREVIOUS_JUMP_MS
            || (absence.isPaused && isPaused && Math.abs(position - absence.position) < REMOTE_PREVIOUS_JUMP_MS));
        const seed = isWhereItWas ? -1 : this.findPlayedSeed(uri, position, reached, isCurrent);
        const hasEnded = reached >= this.currentDuration() - REMOTE_PREVIOUS_JUMP_MS;
        if (seed !== -1) {
            // Back at the start of the last one that waited: that has played too.
            const isFinished = isPaused && isAtStart && seed === this.seeds.length - 1;
            // With Next on the lock screen just now, it skips the intro as always.
            const whole = !isAtStart || reached >= this.currentDuration() - CROSSFADE_MS;
            if (this.seedPlaces()[seed] === null) {
                await this.followOldSeed(flow, seed, isPaused, whole);
            } else {
                await this.followSeed(flow, seed, isPaused, whole);
            }
            if (isFinished) {
                this.finished = this.current;
            }
        } else if (!isWhereItWas && hasEnded && (!isCurrent || (isPaused && isAtStart))) {
            await this.goOnAfterEnd(flow, state, reached);
        } else if (!isCurrent) {
            this.followOutsideChange(uri, isPaused);
            return;
        } else if (isPaused && this.phase === 'playing') {
            this.freezeCountdown();
            this.phase = 'paused';
        } else if (!isPaused && this.phase === 'paused') {
            this.resumeCountdown(position, state.track.duration);
            this.phase = 'playing';
        }
        if (this.config.timerMode !== 'off' && this.phase === 'playing') {
            // It was switched on since.
            this.startWholePart(true);
        }
        this.publish();
    }

    /**
     * Which track in Spotify's queue it has come to after an absence. In a
     * short list the same one waits several times. It is the one that was to
     * come nearest to now: somewhat earlier or later, as tracks may have been
     * skipped, or the music paused, without the app. With `isCurrent` it may be
     * none of them, as it is also the one from before.
     */
    private findPlayedSeed(uri: string, position: number, reached: number, isCurrent: boolean): number {
        const lengths = new Map(this.source?.tracks.map(track => [track.uri, track.duration_ms ?? 0]));
        if (!lengths.has(uri)) {
            return -1;
        }
        let found = -1;
        let nearest = isCurrent ? Math.abs(position - reached) : Infinity;
        let start = this.currentDuration();
        this.seeds.forEach((seed, index) => {
            // It is not known whether Spotify fades from one to the next.
            start -= CROSSFADE_MS / 2;
            const distance = Math.abs(start + position - reached);
            if (seed.uri === uri && distance <= nearest) {
                found = index;
                nearest = distance;
            }
            start += lengths.get(seed.uri) ?? 0;
        });
        return found;
    }

    /** The one it has come to should not have come any more, as the tempo has changed. It plays on, and the list goes on from its place. */
    private async followOldSeed(flow: Flow, seed: number, isPaused: boolean, whole: boolean): Promise<void> {
        const { uri } = this.seeds[seed];
        const track = this.source?.tracks.find(other => other.uri === uri);
        if (!track) {
            return;
        }
        this.seeds = this.seeds.slice(seed + 1);
        this.current = { track, step: null };
        this.rebuildQueue();
        await this.land(flow, this.current, 'start', isPaused, whole);
    }

    /** What the user wants goes first. What is left in Spotify's queue is not known then. */
    private forgetAbsence(): void {
        this.absence = null;
        this.doubtSeeds();
    }

    /** Resumes the current track: the play button, and a retry of a resume that failed. */
    private async resumeCurrent(flow: Flow): Promise<void> {
        const current = this.current;
        if (!current) {
            this.stabilise();
            return;
        }
        if (this.finished === current && this.upcoming[0]) {
            await this.start(flow, this.upcoming[0], 'forward');
            return;
        }
        let state = await this.attempt(flow.call(() => this.player.getPlayerState()), 'read the player');
        if (state && this.absence?.isBack) {
            // First to the track that Spotify is on. That one goes on.
            await this.catchUp(flow, this.absence, state);
            if (this.phase === 'paused') {
                await this.resumeCurrent(flow);
            }
            return;
        }
        if (state && state.track.uri !== current.track.uri) {
            // Spotify was used for something else meanwhile: resuming would play that.
            await this.cue(flow, current, 'start', true);
            return;
        }
        if (!await this.ensurePlaying(flow, current.track, state)) {
            return;
        }
        if (this.absence?.isBack && this.absence.isPaused) {
            // It has not played while the app was away, but from now on.
            this.absence = { ...this.absence, at: this.clock.now(), isPaused: false };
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
        this.countSince(this.resumedAt);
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
        if (this.absence?.isBack) {
            // It is not the track on the screen that has played until now.
            const state = await this.attempt(flow.call(() => this.player.getPlayerState()), 'read the player');
            if (state) {
                await this.catchUp(flow, this.absence, state);
                return;
            }
        }
        const isOver = this.reachedPosition() >= this.currentDuration();
        if (this.config.timerMode === 'off') {
            // Without a report of this track it is not known where it is.
            const isUnheard = this.observed?.uri !== this.current?.track.uri;
            if ((isUnheard || this.estimatePosition() >= this.currentDuration()) && await this.lookPastEnd(flow)) {
                return;
            }
        } else if (isOver) {
            // The app was away for so long that the track has ended: Spotify
            // went on with its queue.
            this.doubtSeeds();
        }
        /** What Spotify went on to by itself while the app was away. */
        let wentOnTo: string | undefined;
        if (this.isCountdownLate()) {
            const wasOff = this.config.timerMode === 'off';
            const state = await this.attempt(flow.call(() => this.player.getPlayerState()), 'read the player');
            if (!state && this.absence && !this.absence.isUnanswered) {
                // The timers may wake up just before the app is told that it is on the screen.
                await this.comeBack(flow);
                return;
            }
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
            await this.silence(flow, 'pause for the rest');
            await this.finishRest(flow);
            return;
        }
        const next = this.upcoming[0];
        if (!next) {
            // Cannot be: a list always goes round.
            this.stabilise();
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
        await this.silence(flow, 'pause for the rest');
        await this.finishRest(flow);
    }

    private nextRest(then: Rest['then'], cued: boolean): { rest: Rest; restIndex: number } {
        const lengths = restLengths(this.config.restPattern);
        const index = this.restIndex % lengths.length;
        const total = lengths[index];
        return { rest: { endsAt: this.clock.now() + total, total, index, extra: 0, then, cued }, restIndex: (index + 1) % lengths.length };
    }

    private beginRest(then: Rest['then'], cued = false): void {
        const { rest, restIndex } = this.nextRest(then, cued);
        this.rest = rest;
        this.restIndex = restIndex;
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
        await flow.listening(async () => {
            const lowerAt = rest.endsAt - (this.fader?.leadMs ?? 0);
            const raiseAt = this.clock.now() + RAISE_AFTER_PAUSE_MS;
            if (this.isLowered && raiseAt < lowerAt) {
                // Not left down for the whole rest: other apps are down too.
                await flow.sleepUntil(raiseAt);
                this.raise();
            }
            // Comes well before the music is turned down again.
            for (let wait = this.signalWhenDue(rest, rest.endsAt); wait > 0; wait = this.signalWhenDue(rest, rest.endsAt)) {
                await flow.sleepUntil(this.clock.now() + wait);
            }
            await flow.sleepUntil(lowerAt);
            if (this.rest === rest) {
                this.lower();
            }
            await flow.sleepUntil(rest.endsAt);
        });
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
            this.stabilise();
            return;
        }
        await this.cue(flow, next, 'forward', true);
    }

    /** The next track is cued and stays paused until play is pressed. */
    private holdCued(): void {
        this.setPart(false);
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
        const state = await this.readPlayer(flow);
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
            const awake = await this.readPlayer(flow);
            if (awake?.track.uri === current.track.uri && awake.playbackPosition < this.intro() - EARLY_RESTART_MS) {
                await this.seekTo(flow, this.intro(), 'seek to the intro');
            } else if (awake) {
                // It went on from the intro: a jump back after this is a press.
                this.ownJump = null;
            }
        }
        this.rest = null;
        if (cued) {
            // The track was waiting at its intro.
            this.setPart(true);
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
        this.countSince(this.resumedAt);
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
        this.resumedAt = null;
        if (state && !state.isPaused) {
            return true;
        }
        const resume = async () => {
            await flow.call(isWanted => this.player.resume(isWanted), this.stateSeen(track.uri, false));
            this.resumedAt = this.doneAt;
        };
        try {
            await resume();
            return true;
        } catch (err) {
            this.rethrowCancelled(err);
            if (this.isLowered && !isUnreachable(err)) {
                // Should Spotify be refused the sound while another app is
                // turning it down, a hard start is better than none.
                this.raise();
                await flow.sleepUntil(this.clock.now() + RAISE_SETTLE_MS);
                try {
                    await resume();
                    return true;
                } catch (again) {
                    // Also when the music is on by now.
                    this.rethrowCancelled(again);
                }
            }
            const now = await this.attempt(flow.call(() => this.player.getPlayerState()), 'read the player');
            if (now && !now.isPaused && now.track.uri === track.uri) {
                return true;
            }
            this.fail(this.current?.track.uri === track.uri ? this.current : { track, step: null }, err, next => this.resumeCurrent(next));
            return false;
        }
    }

    /** Spotify moved to another track by itself: a skip on a remote or headset, or the end of a track. */
    private followOutsideChange(uri: string, isPaused: boolean): void {
        // Spotify took the track the engine had put in its queue: "next" on a
        // remote. When that track is no longer our next one, it is not a step
        // back either, even if it happens to be the track played before.
        const position = this.observed?.uri === uri ? this.observed.position : 0;
        const seed = this.config.timerMode === 'off' ? this.findSeed(uri, 0) : -1;
        if (seed !== -1) {
            // Not from the intro when it has been on for a while: Next was
            // pressed while the app was away.
            this.run(flow => this.followSeed(flow, seed, isPaused, position >= REMOTE_PREVIOUS_JUMP_MS));
            return;
        }
        const wasSeeded = this.takeSeed(uri);
        const next = this.upcoming[0];
        const previous = this.history[this.history.length - 1];
        if (next && next.track.uri === uri) {
            this.run(flow => this.land(flow, next, 'forward', isPaused));
        } else if (!wasSeeded && previous && previous.track.uri === uri) {
            this.run(flow => this.land(flow, previous, 'back', isPaused));
        } else if (isPaused) {
            // Something else, and it is not playing: start nothing by itself.
            // Play goes on with our own track.
            this.stopCountdownTimer();
            this.freezeCountdown();
            this.phase = 'paused';
            this.publish();
        } else {
            // Not a track of ours (an old one from Spotify's queue, or
            // something played in Spotify): go to our own next track.
            this.next();
        }
    }

    /** Takes over a track Spotify already moved to: skip its intro, unless it is played whole, and start the countdown. */
    private async land(flow: Flow, entry: PlanEntry, direction: Direction, wasPaused: boolean, whole = false): Promise<void> {
        this.rest = null;
        this.clearError();
        this.countdown = NO_COUNTDOWN;
        this.commit(entry, direction, true);
        if (!whole) {
            this.phase = 'introSkip';
            this.publish();
            this.expectJumpTo(entry.track.uri, this.intro());
            await this.seekTo(flow, this.intro(), 'seek to the intro');
        }
        // The engine did not play or pause anything here, so the latest report
        // tells whether the music is on.
        const paused = this.observed?.uri === entry.track.uri ? this.observed.isPaused : wasPaused;
        if (whole) {
            this.setCountdown(this.estimatePosition(), entry.track.duration_ms, !paused);
        } else {
            this.setPart(!paused);
        }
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
        this.error = { track, message: describeError(err), connection: isUnreachable(err) };
        if (codeOf(err) === 'NETWORK_ERROR') {
            this.error.offline = true;
        }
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
     * only once Spotify has taken that one, or may have. With the timer off
     * the next track is only added near the end of the one that is on, and
     * more of them when the app leaves the screen.
     */
    private async seed(flow: Flow): Promise<void> {
        if (this.isAway && !this.absence && this.current && this.config.timerMode === 'off') {
            // What was starting when the app left is on now.
            this.noteAbsence();
        }
        let uri = this.nextToSeed();
        while (uri !== null) {
            const isTaken = await this.addSeed(flow, uri);
            if (!this.isAway || this.config.timerMode !== 'off') {
                return;
            }
            if (!isTaken && this.refusals < MAX_REFUSALS) {
                await flow.sleepUntil(this.clock.now() + ASK_AGAIN_MS);
            }
            uri = this.nextToSeed();
        }
    }

    /** The track that should go into Spotify's queue now. */
    private nextToSeed(): string | null {
        if (this.config.timerMode !== 'off') {
            return this.seeds.some(seed => !seed.doubtful) ? null : this.upcoming[0]?.track.uri ?? null;
        }
        if (this.isAway) {
            const waiting = this.seedPlaces().filter(place => place !== null).length;
            this.fillQueue(this.current, QUEUE_AHEAD);
            const length = this.upcoming.slice(0, waiting).reduce((sum, { track }) => sum + (track.duration_ms ?? 0), 0);
            const isEnough = waiting >= QUEUE_AHEAD || length >= QUEUE_AHEAD_MS || this.seeds.length >= MAX_SEEDS;
            return isEnough || this.refusals >= MAX_REFUSALS ? null : this.upcoming[waiting]?.track.uri ?? null;
        }
        // With another one waiting there, the engine makes the change itself.
        const isNearEnd = this.currentDuration() - this.estimatePosition() <= QUEUE_BEFORE_END_MS;
        return isNearEnd && this.seeds.length === 0 ? this.upcoming[0]?.track.uri ?? null : null;
    }

    private async addSeed(flow: Flow, uri: string): Promise<boolean> {
        try {
            await flow.listening(() => flow.call(() => {
                this.seeds = [...this.seeds, { uri, doubtful: false }].slice(-MAX_SEEDS);
                return this.player.queue(uri);
            }, { optional: true }));
            this.refusals = 0;
            return true;
        } catch (err) {
            // Cancelled midway, or not answered: the track may well be queued, so it stays counted.
            this.rethrowCancelled(err);
            if (err instanceof NoAnswer) {
                return true;
            }
            this.seeds = this.seeds.slice(0, -1);
            this.log('queue next failed', err);
            this.refusals++;
            return false;
        }
    }

    /** Puts the next track in Spotify's queue when the music is on and no command is running that would. */
    private seedSoon(): void {
        // Paused music may be started from the lock screen.
        const canPlay = this.phase === 'playing' || (this.phase === 'paused' && this.isAway && this.config.timerMode === 'off');
        if (!canPlay || this.deaf || this.nextToSeed() === null) {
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

    /**
     * Spotify started the current track over. Whether it took it from its
     * queue. With the timer off several wait there, and in a short list the
     * same track is one of them: only the first can have been taken.
     */
    private takeRestarted(uri: string): boolean {
        if (this.config.timerMode !== 'off') {
            return this.takeSeed(uri);
        }
        const isFirst = this.seeds[0]?.uri === uri;
        if (isFirst) {
            this.seeds = this.seeds.slice(1);
        }
        return isFirst;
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
        if (direction === 'forward') {
            // The queue may have been rebuilt while the track was being
            // started, so an entry that is not there itself is known by its
            // track when that is first. Further on it is the next time round.
            const at = this.upcoming.indexOf(entry);
            if (at !== -1) {
                this.upcoming = [...this.upcoming.slice(0, at), ...this.upcoming.slice(at + 1)];
            } else if (this.upcoming[0]?.track.uri === entry.track.uri) {
                this.upcoming = this.upcoming.slice(1);
            }
            if (previous) {
                this.history = [...this.history, previous];
            }
        } else if (direction === 'back') {
            this.history = this.history.filter(item => item !== entry);
            if (previous) {
                // So that "next" after "previous" returns to the same track.
                this.upcoming = [{ ...previous, heard: true }, ...this.upcoming];
            }
        }
        // The pattern may have changed while the track was being started. A
        // track that had its tag taken off since still plays for its step.
        const arrived = this.arrived?.track === entry.track ? this.arrived
            : entry.step !== null && (this.plan || this.shelvedPlan) ? entry : this.plan?.locate(entry, true);
        this.current = {
            track: entry.track,
            step: this.plan ? arrived?.step ?? null : null,
            place: arrived?.place ?? null,
            visit: arrived?.visit,
            turns: arrived?.turns,
        };
        this.arrived = null;
        this.shelvedPlan?.markPlayed(entry.track.uri);
        this.guard = confirmed ? null : { uri: entry.track.uri, until: this.clock.now() + TRACK_CHANGE_GUARD_MS };
        if (this.absence) {
            // What was running when the app left has come to another track.
            this.absence = { ...this.absence, at: this.clock.now(), position: confirmed ? this.estimatePosition() : 0 };
        }
        this.fillQueue();
    }

    /** The playlist's tracks at the one tempo, in the order they are played. */
    private atTempo(tempo: number | null): TrackObject[] {
        return filterByTempo(this.order, tempo, this.config.bpmRange);
    }

    private makePlan(tracks = this.source?.tracks ?? NO_TRACKS): TempoPlan {
        this.shelvedPlan = null;
        return new TempoPlan(tracks, this.config.patternSteps, this.config.bpmRange, {
            shuffle: this.shuffled && this.options.shuffleWithinTempoStep,
            random: this.random,
            trackTags: this.config.trackTags,
        });
    }

    /**
     * There is always a next track, and one after it for a second press. Under
     * a pattern the queue is kept a round ahead; under one tempo the list
     * starts over. `on` is the track that is on, or on its way.
     */
    private fillQueue(on = this.current, atLeast = 2): void {
        const plan = this.plan;
        const ahead = Math.max(atLeast, plan?.roundLength ?? 0);
        while (plan && this.upcoming.length < ahead) {
            const before = this.upcoming[this.upcoming.length - 1] ?? on;
            const entry = plan.take(before?.track.uri);
            if (!entry) {
                break;
            }
            this.upcoming.push(entry);
        }
        if (this.upcoming.length >= atLeast) {
            return;
        }
        if (!plan && this.config.tempoMode === 'single' && this.listed.length > 0) {
            // Tempos may have been corrected since the last time round. What
            // still comes from that round stays in the list.
            const fitting = this.atTempo(this.selectionTempo);
            if (fitting.length > 0) {
                const before = new Set(this.listed.map(({ id }) => id));
                const inUse = new Set([on, ...this.upcoming].flatMap(entry => (entry && before.has(entry.track.id) ? [entry.track.id] : [])));
                fitting.forEach(({ id }) => inUse.add(id));
                this.listed = this.order.filter(({ id }) => inUse.has(id));
                this.round = fitting;
            }
        }
        while (this.upcoming.length < atLeast && this.round.length > 0) {
            this.upcoming.push(...this.round.map(track => ({ track, step: null })));
        }
    }

    /**
     * Builds the queue again from the playlist and the tempo filter. The
     * track that is playing is left out, so it does not come up again straight
     * away. When no track matches, the queue is kept: a tempo no track has
     * must not stop the music. `moved`: the pattern has the steps it had, at
     * the same or other tempos, so it goes on from where it was. `before` is
     * the pattern it had.
     */
    private rebuildQueue(moved = true, before: readonly PatternStep[] = this.config.patternSteps): void {
        const source = this.source;
        if (!source) {
            return;
        }
        const current = this.current;
        // A track that is being started right now counts as playing too, and
        // so does one that failed and may be tried again.
        const arriving: PlanEntry | undefined = this.target
            ?? (this.phase === 'error' && this.error ? this.failedEntry ?? this.failedOnScreen ?? { track: this.error.track, step: null } : undefined);
        this.revision++;
        this.shelvedPlan = null;
        if (this.config.tempoMode === 'pattern') {
            const plan = this.makePlan();
            this.listed = plan.matching(source.tracks);
            if (this.listed.length === 0) {
                this.keepQueue(moved);
                return;
            }
            if (current) {
                const at = plan.locate(current, moved, before);
                this.current = { track: current.track, ...at };
                plan.markPlayed(...at.visit);
            }
            if (this.failedOnScreen) {
                const { track } = this.failedOnScreen;
                this.failedOnScreen = { track, ...plan.locate(this.failedOnScreen, false, before) };
            }
            const was = arriving && this.arrived?.track === arriving.track ? this.arrived : arriving;
            const arrived = arriving && was ? plan.locate({ ...was, track: arriving.track }, moved, before) : null;
            if (arrived) {
                plan.markPlayed(...arrived.visit);
            }
            this.arrived = arriving && arrived ? { track: arriving.track, ...arrived } : null;
            plan.goOnFrom(this.arrived ?? this.current);
            this.plan = plan;
            this.upcoming = [];
            this.history = [];
            this.round = this.listed;
            this.fillQueue(arriving ?? this.current);
        } else {
            this.listed = this.atTempo(this.selectionTempo);
            if (this.listed.length === 0) {
                this.keepQueue();
                return;
            }
            this.plan = null;
            if (current) {
                this.current = { track: current.track, step: null };
            }
            // From the place of the track that is on, also when that track is
            // not at the new tempo, to the end. Then it goes round from the top.
            const place = new Map(this.order.map((track, index) => [track.uri, index]));
            const on = arriving ?? current;
            const at = (on && place.get(on.track.uri)) ?? -1;
            const isAfter = (track: TrackObject) => (place.get(track.uri) ?? 0) > at;
            this.upcoming = this.listed.filter(isAfter)
                .filter(track => track.uri !== current?.track.uri && track.uri !== arriving?.track.uri)
                .map(track => ({ track, step: null }));
            this.history = [];
            this.round = this.listed;
            this.fillQueue(on);
        }
    }

    /**
     * Tags were put on or taken off, perhaps in the middle of a class, or
     * tempos were corrected. The music, the way back, the place in the pattern
     * and what has been played all stay. What is still to come is worked out
     * again only when other tracks fit the steps now.
     */
    private refreshPlan(): void {
        const { source, history, target } = this;
        if (!source || this.config.tempoMode !== 'pattern') {
            return;
        }
        const plan = this.plan ?? this.shelvedPlan;
        if (!plan?.isOf(source.tracks)) {
            // No track had the tags until now.
            this.rebuildQueue();
            // Their places were those of a pattern from before.
            history.forEach(entry => Object.assign(entry, { step: null, place: null, visit: undefined, turns: undefined }));
            this.history = history;
            return;
        }
        // One that is on its way, or that failed and may be tried again, stays the next one.
        const isDue = (entry: PlanEntry) => entry === target || entry === this.failedEntry || entry === this.failedOnScreen;
        const toCome = this.upcoming.find(entry => !entry.heard && !isDue(entry));
        const isChanged = plan.refill(source.tracks, this.config.trackTags, toCome);
        this.listed = plan.matching(source.tracks);
        if (!isChanged) {
            this.round = this.plan ? this.listed : this.round;
            return;
        }
        this.revision++;
        if (this.listed.length === 0) {
            this.keepQueue(true);
            this.shelvedPlan = plan;
            return;
        }
        const isBack = this.plan === null;
        this.plan = plan;
        this.shelvedPlan = null;
        this.round = this.listed;
        if (isBack && this.current) {
            const { place = null, visit = [] } = this.current;
            this.current = { ...this.current, step: place, visit };
        }
        // Next after Previous still leads to the track that was left, unless its step does not have it any more.
        const from = this.upcoming.findIndex(entry => !isDue(entry) && !(entry.heard && plan.holds(entry.step, entry.track)));
        const isLeftOut = this.upcoming[from]?.heard ?? false;
        this.upcoming = from === -1 ? this.upcoming : this.upcoming.slice(0, from);
        const isGoingBack = target !== undefined && target === history[history.length - 1];
        const failed = this.phase === 'error' ? this.failedOnScreen : null;
        const on = this.upcoming[this.upcoming.length - 1] ?? (isGoingBack ? this.current : target ?? failed ?? this.current);
        if (isLeftOut) {
            plan.goOnFrom(on);
        }
        plan.recount([...history, this.current, target, this.arrived, ...this.upcoming]);
        const next = plan.take(on?.track.uri, toCome?.track.uri);
        if (next) {
            this.upcoming = [...this.upcoming, next];
        }
        this.fillQueue(on ?? undefined);
    }

    /** No track matches the filter: what is queued stays, but no longer belongs to a pattern. */
    private keepQueue(moved = false): void {
        if (this.plan) {
            const kept = [...(this.current ? [this.current] : []), ...this.upcoming].map(({ track }) => track);
            this.round = kept.filter((track, index) => kept.findIndex(({ id }) => id === track.id) === index);
        }
        this.plan = null;
        this.upcoming = this.upcoming.map(({ track }) => ({ track, step: null }));
        if (this.current) {
            this.current = { track: this.current.track, step: null, place: moved ? this.current.step ?? this.current.place : null, visit: moved ? this.current.visit : undefined, turns: this.current.turns };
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
            ? { endsAt: this.clock.now() + total, remaining: null, total, capped, from: positionMs }
            : { endsAt: null, remaining: total, total, capped, from: positionMs };
    }

    /** Sets the countdown for the current track, from its intro. */
    private setPart(running: boolean): void {
        const duration = this.current?.track.duration_ms;
        this.setCountdown(this.intro(), duration, running);
        // A track shorter than its outro is heard too. In a list that goes
        // round, a part of nothing would start tracks as fast as Spotify can.
        const least = Math.min(SHORTEST_PART_MS, this.config.autoSkipTime);
        if (this.countdown.capped && (this.countdown.total ?? 0) < least) {
            this.countdown = running
                ? { endsAt: this.clock.now() + least, remaining: null, total: least, capped: true, from: this.intro() }
                : { endsAt: null, remaining: least, total: least, capped: true, from: this.intro() };
        }
    }

    /** Where the current track is cued to: past its intro, unless hardly anything would be left before its outro. */
    private intro(): number {
        const { introSkipTime } = this.config;
        const duration = this.current?.track.duration_ms;
        return duration && duration > 0 && duration - this.outro() - introSkipTime < SHORTEST_PART_MS ? 0 : introSkipTime;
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
     * from where the track is. `position` and `duration` are what Spotify just
     * said, when it was asked.
     */
    private resumeCountdown(position?: number, duration?: number): void {
        if (this.countdown.remaining !== null) {
            this.unfreezeCountdown();
        } else if (this.countdown.endsAt === null && this.current) {
            this.setCountdown(
                position ?? this.estimatePosition(),
                duration || this.current.track.duration_ms,
                true,
            );
        }
    }

    /** The music has been on since `at`, before the engine could go on: that time counts as played. Null when there was no wait. */
    private countSince(at: number | null): void {
        const { endsAt } = this.countdown;
        const now = this.clock.now();
        if (at !== null && endsAt !== null) {
            this.countdown = { ...this.countdown, endsAt: Math.max(now, endsAt - (now - at)) };
        }
    }

    private stopCountdownTimer(): void {
        if (this.countdownTimer !== null) {
            this.clock.clearTimeout(this.countdownTimer);
            this.countdownTimer = null;
        }
        this.stopFadeTimer();
        this.stopSignalTimer();
        this.stopEndTimer();
    }

    private armCountdownTimer(): void {
        this.stopCountdownTimer();
        this.armEndTimer();
        const { endsAt } = this.countdown;
        if (this.phase !== 'playing' || endsAt === null) {
            if (this.phase !== 'resting') {
                // Nothing more is coming that would turn the sound up.
                this.raise();
            }
            return;
        }
        this.countdownTimer = this.clock.setTimeout(this.onCountdownTimer, Math.max(0, endsAt - this.clock.now()));
        this.armFadeTimer();
        this.armSignalTimer();
    }

    /** The signal before the timer changes the music: once for each change. */
    private armSignalTimer = (): void => {
        this.stopSignalTimer();
        const { endsAt } = this.countdown;
        const end = this.countdownEnd();
        if (this.phase !== 'playing' || endsAt === null || end === null || end === 'repeat') {
            return;
        }
        const wait = this.signalWhenDue(this.countdown, endsAt);
        if (wait > 0) {
            this.signalTimer = this.clock.setTimeout(this.armSignalTimer, wait);
        }
    };

    /** Gives the signal when it is time for it. Returns how long it is until then, or 0 when that is over. */
    private signalWhenDue(what: { signalled?: boolean }, endsAt: number): number {
        const left = endsAt - this.clock.now();
        if (left > SIGNAL_BEFORE_MS) {
            // Also when it was made longer after the signal.
            what.signalled = false;
            return left - SIGNAL_BEFORE_MS;
        }
        // On another screen no sound may start: it could leave Spotify turned down.
        // Nor before it is known what Spotify is on: the change may not come.
        if (!what.signalled && !this.isAway && !this.absence?.isBack) {
            what.signalled = true;
            if (left >= SIGNAL_TOO_LATE_MS) {
                this.onSignal();
            }
        }
        return 0;
    }

    private stopSignalTimer(): void {
        if (this.signalTimer !== null) {
            this.clock.clearTimeout(this.signalTimer);
            this.signalTimer = null;
        }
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

    // ---- Soft transitions ---------------------------------------------------

    /**
     * Sets when the sound goes down for the end of this part. The music that is
     * to be heard is on, so until then it is up; it is down already when the
     * part has less than that left.
     */
    private armFadeTimer(): void {
        this.stopFadeTimer();
        const { endsAt } = this.countdown;
        const end = this.countdownEnd();
        if (!this.fader || !this.config.softTransitions || endsAt === null || end === null || end === 'repeat') {
            this.raise();
            return;
        }
        const left = endsAt - this.clock.now();
        if (left <= 0) {
            // The change comes right away, and sees to it.
            return;
        }
        if (left > this.fader.leadMs) {
            this.raise();
            this.fadeTimer = this.clock.setTimeout(this.onFadeTimer, left - this.fader.leadMs);
        } else {
            this.lower();
        }
    }

    private onFadeTimer = (): void => {
        this.fadeTimer = null;
        if (this.phase === 'playing') {
            // Looks at the clock again: the deadline decides, not the timer.
            this.armFadeTimer();
        }
    };

    private stopFadeTimer(): void {
        if (this.fadeTimer !== null) {
            this.clock.clearTimeout(this.fadeTimer);
            this.fadeTimer = null;
        }
    }

    /** Not before it is known what Spotify is on: a call can wait for the connection for seconds. */
    private lower(): void {
        if (this.fader && this.config.softTransitions && !this.isAway && !this.absence?.isBack) {
            this.isLowered = true;
            this.fader.lower();
        }
    }

    private raise(): void {
        if (this.isLowered) {
            this.isLowered = false;
            this.fader?.raise();
        }
    }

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
        const lengths = [...restLengths(config.restPattern)];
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
        const placeOf = (entry: PlanEntry | PlanPlace | null | undefined): PatternPlace | undefined => {
            // The pattern can have become shorter since.
            const step = pattern && entry && entry.step !== null ? config.patternSteps[entry.step] : undefined;
            return step && {
                index: entry?.step ?? 0,
                turn: entry?.visit?.length ?? 1,
                turns: entry?.turns ?? 1,
                step,
            };
        };
        const place = placeOf(this.target && this.arrived?.track === this.target.track ? this.arrived : shown);
        const nextPlace = placeOf(following);
        return {
            phase: this.phase,
            currentTrack: this.current?.track,
            targetTrack: this.target?.track,
            queue: this.upcoming.map(entry => entry.track),
            nextTrack: following?.track,
            // Next starts the track that waits for the rest to end.
            // After a track that could not be played it goes to the one after that.
            canSkipNext: this.upcoming.length > 0,
            canSkipPrevious: this.history.length > 0,
            countdown: {
                endsAt: this.countdown.endsAt,
                remaining: this.countdown.remaining,
                total: this.countdown.total,
                endsWith: this.countdownEnd(),
                timeIsUp: config.timerMode !== 'off' && (this.countdown.timeIsUp ?? false),
            },
            rest: this.rest ? {
                endsAt: this.rest.endsAt,
                total: this.rest.total,
                timeIsUp: this.rest.timeIsUp ?? false,
                index: this.rest.index,
                then: this.rest.then,
                trackAfter: this.rest.then === 'nextTrack' ? next?.track : this.current?.track,
                startsTrack: this.rest.cued || this.rest.then === 'nextTrack',
            } : null,
            undo: this.replaced && {
                track: this.replaced.entry.track,
                position: this.replaced.position,
                resting: this.replaced.rest !== null,
            },
            restPattern: { lengths, nextIndex, nextLength: lengths[nextIndex] },
            tempo: {
                mode: config.tempoMode,
                selected: this.selectedTempo,
                stepCount: pattern ? config.patternSteps.length : 0,
                step: place?.index ?? null,
                current: pattern ? place?.step.tempo ?? null : this.selectionTempo,
                nextStep: nextPlace?.index ?? null,
                next: pattern ? nextPlace?.step.tempo ?? null : this.selectionTempo,
                place,
                nextPlace,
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
        if (this.phase === 'paused' || this.phase === 'idle') {
            // The music has stopped, also when that was not a command of ours.
            // After an error it is still to be paused: see armCountdownTimer.
            this.raise();
        }
        this.snapshot = this.buildSnapshot();
        this.listeners.forEach(listener => listener());
    }
}
