import { EngineSnapshot, PatternPlace } from '../engine/engine';
import { REST_PATTERN_LIMITS } from '../engine/patterns';
import { cutTag } from '../helpers/patternTexts';
import { TimerMode, TrackObject } from '../helpers/types';
import { filterByTempo } from '../helpers/trackSelection';
import type { NowPlayingStatus } from '../components/player/useNowPlayingView';

// What the phone and the watch say to each other, as JSON text. The watch's side
// of it is targets/watch/Protocol.swift: change both together. The two apps are
// updated together, but not at the same moment, so a field is only ever added.

/** How much "+15 s" adds to a rest, in ms. The same as in the player. */
export const MORE_REST = 15000;

/** A command that has been on its way for longer than this is not carried out: the class has moved on. */
export const COMMAND_EXPIRES_MS = 5000;

/** Everything the watch shows. It is sent with `at`, see `stamped`. */
export interface WatchState {
    version: 1;
    /**
     * Whether Tempofy is on screen on the phone. When it is not, the timer
     * soon stands still, and the watch says so in place of all the rest.
     */
    inFront: boolean;
    status: NowPlayingStatus;
    /** Not shown since 5.1: Spotify asks for its logo beside a title. A watch app from 5.0 cannot do without it. */
    title: string;
    /** Tells one track from another. Commands name the track they were meant for. */
    track: string;
    bpm: number | null;
    /** What the time is about, such as "Rest in". Or what is wrong. */
    label: string;
    /** When the part or the rest is over, in ms since 1970. Null while it stands still or there is none. */
    endsAt: number | null;
    /** What is left while it stands still, in ms. */
    left: number | null;
    /** The whole part or rest, in ms, for the bar. */
    total: number | null;
    canNext: boolean;
    canExtend: boolean;
    /** Null when no tempo can be chosen from the watch. */
    tempo: WatchTempo | null;
    /** Where the pattern is and what the step asks for: "Step 1 of 3 · Easy". Null with one tempo. Since 5.1, as the next. */
    step: string | null;
    /** Which track of the step it is: "2 of 2". Null in a step of one track. */
    turn: string | null;
}

/** The one tempo of "Only play tracks at". */
export interface WatchTempo {
    /** Null for any tempo. */
    chosen: number | null;
    /** How far the window goes up from the tempo. */
    range: number;
    /** The tempos that some track of the playlist matches, and how many do. */
    choices: { bpm: number; tracks: number }[];
}

export type WatchCommandName = 'pause' | 'play' | 'next' | 'startNow' | 'moreRest' | 'retry' | 'tempo';

export interface WatchCommand {
    name: WatchCommandName;
    /** When the button was pressed, in ms since 1970. A phone and its watch keep the same time. */
    at: number;
    /** What the watch showed when it was pressed. */
    status: NowPlayingStatus;
    track: string;
    /** For `tempo`. */
    bpm?: number;
}

/**
 * What the watch is told about its command. `done` only means that it was
 * passed on: the watch always shows the state that follows, never the answer.
 * `late` is one that no longer fits what is going on. The native module can
 * also say `away` (Tempofy is not on screen) and `notReady`.
 */
export type WatchAnswer = 'done' | 'late' | 'unknown' | 'away' | 'notReady';

export interface WatchStateInput {
    inFront: boolean;
    status: NowPlayingStatus;
    title: string;
    uri: string | null;
    bpm: number | null;
    /** Spotify has not been there for a while, though the music may play on. */
    noContact: boolean;
    timerMode: TimerMode;
    /** Length of a part, for when there is no countdown yet. */
    partLength: number;
    countdown: { endsAt: number | null; left: number | null; total: number | null; endsWith: EngineSnapshot['countdown']['endsWith'] };
    rest: { endsAt: number | null; left: number | null; total: number | null; startsTrack: boolean };
    canSkipNext: boolean;
    tempo: WatchTempo | null;
    /** The place of the track in the pattern, and the full name of the step's tag. */
    pattern?: { place: PatternPlace; stepCount: number; tag: string | null } | null;
}

/** Of the name of a tag, in characters. The line on the watch holds little more. */
const LONGEST_TAG = 16;

/** The place in the pattern, as short as it can be: what the step asks for is the tag, or else the tempo. */
const watchStep = ({ place: { index, turn, turns, step }, stepCount, tag }: NonNullable<WatchStateInput['pattern']>): Pick<WatchState, 'step' | 'turn'> => {
    const asks = tag !== null ? cutTag(tag, LONGEST_TAG) : step.tempo !== null ? `${step.tempo} BPM` : null;
    return {
        step: [`Step ${index + 1} of ${stepCount}`, ...(asks === null ? [] : [asks])].join(' · '),
        turn: turns > 1 ? `${turn} of ${turns}` : null,
    };
};

export const watchState = (input: WatchStateInput): WatchState => {
    const { status, countdown, rest, timerMode } = input;
    const state: WatchState = {
        version: 1,
        inFront: input.inFront,
        status,
        title: input.title,
        track: input.uri ?? '',
        bpm: input.bpm,
        label: '',
        endsAt: null,
        left: null,
        total: null,
        // While the next track waits for the rest to end, "Start now" is what Next would do.
        canNext: input.canSkipNext && status !== 'disconnected' && !(status === 'resting' && rest.startsTrack),
        canExtend: status === 'resting' && (rest.left ?? 0) < REST_PATTERN_LIMITS.maxLength,
        tempo: status === 'disconnected' || status === 'none' ? null : input.tempo,
        // In a rest it is that of the track that waits: what comes next.
        ...(input.pattern && status !== 'disconnected' && status !== 'none' ? watchStep(input.pattern) : { step: null, turn: null }),
    };
    if (status === 'resting') {
        return {
            ...state,
            label: rest.startsTrack ? 'Next track in' : 'Music goes on in',
            endsAt: rest.endsAt,
            total: rest.total,
        };
    }
    if (status === 'disconnected') return { ...state, label: 'Lost Spotify' };
    if (status === 'failed') return { ...state, label: 'Not playing' };
    if (status === 'none') return { ...state, label: 'Nothing is playing' };

    /** A countdown to something, and not just the end of the track. */
    const counts = timerMode !== 'off' && countdown.endsWith !== null && countdown.endsWith !== 'repeat';
    if (status === 'starting') {
        return { ...state, label: 'Starting', left: timerMode === 'off' ? null : counts ? countdown.left : input.partLength };
    }
    if (status === 'paused') {
        return { ...state, label: 'Paused', left: counts ? countdown.left : null, total: counts ? countdown.total : null };
    }
    if (!counts) return { ...state, label: input.noContact ? 'No contact with Spotify' : 'Now playing' };
    return {
        ...state,
        label: input.noContact ? 'No contact with Spotify' : countdown.endsWith === 'nextTrack' ? 'Next track in' : 'Rest in',
        endsAt: countdown.endsAt,
        left: countdown.endsAt === null ? countdown.left : null,
        total: countdown.total,
    };
};

/**
 * The text that is sent. `at` is when, in ms since 1970: the same state goes to
 * the watch in two ways, and the watch drops one that is older than what it has.
 */
export const stamped = (state: string, at: number): string => `{"at":${at},${state.slice(1)}`;

/** The tempos the watch can offer. Only those that some track matches, so that none leads to silence. */
export const watchTempoChoices = (
    tracks: readonly TrackObject[],
    range: number,
    { min, max }: { min: number; max: number },
): WatchTempo['choices'] => {
    const choices: WatchTempo['choices'] = [];
    for (let bpm = min; bpm <= max; bpm++) {
        const count = filterByTempo(tracks, bpm, range).length;
        if (count > 0) choices.push({ bpm, tracks: count });
    }
    return choices;
};

const STATUSES: readonly NowPlayingStatus[] = ['none', 'starting', 'playing', 'paused', 'resting', 'failed', 'disconnected'];
const NAMES: readonly WatchCommandName[] = ['pause', 'play', 'next', 'startNow', 'moreRest', 'retry', 'tempo'];

/** Null for anything that is not a command this version knows. */
export const readCommand = (json: string): WatchCommand | null => {
    let value: unknown;
    try {
        value = JSON.parse(json);
    } catch {
        return null;
    }
    if (typeof value !== 'object' || value === null) return null;
    const { name, at, status, track, bpm } = value as Record<string, unknown>;
    if (!NAMES.includes(name as WatchCommandName) || !STATUSES.includes(status as NowPlayingStatus)) return null;
    if (typeof at !== 'number' || !Number.isFinite(at) || typeof track !== 'string') return null;
    if (name === 'tempo' && !(typeof bpm === 'number' && Number.isInteger(bpm))) return null;
    return { name: name as WatchCommandName, at, status: status as NowPlayingStatus, track, bpm: name === 'tempo' ? bpm as number : undefined };
};

/** The states in which each command means what its button said. */
const MEANT_FOR: Record<WatchCommandName, readonly NowPlayingStatus[]> = {
    pause: ['playing'],
    play: ['paused'],
    next: ['playing', 'paused', 'starting', 'failed', 'resting'],
    startNow: ['resting'],
    moreRest: ['resting'],
    retry: ['failed', 'disconnected'],
    tempo: ['playing', 'paused', 'starting', 'failed', 'resting'],
};

/**
 * Whether a command still fits. It was pressed a moment ago on what the watch
 * showed then: "Pause" pressed just as a rest began must not stop the rest, and
 * "Next" just as the track changed must not skip the new one.
 */
export const stillFits = (command: WatchCommand, state: WatchState, now: number): boolean => {
    if (Math.abs(now - command.at) > COMMAND_EXPIRES_MS) return false;
    if (!MEANT_FOR[command.name].includes(state.status)) return false;
    switch (command.name) {
        case 'tempo':
            // It is about the tracks to come, whatever plays now.
            return state.tempo?.choices.some(({ bpm }) => bpm === command.bpm) ?? false;
        case 'next':
            return state.canNext && command.track === state.track && (command.status === 'resting') === (state.status === 'resting');
        case 'moreRest':
            return state.canExtend && command.track === state.track;
        default:
            return command.track === state.track;
    }
};
