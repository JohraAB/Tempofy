import React, { createContext, useContext, useEffect, useMemo, useRef, useState, useSyncExternalStore } from 'react';
import { AppState, Platform } from 'react-native';
import { systemClock } from '../engine/clock';
import { DeadlineTicker } from '../engine/deadlineTicker';
import { TapGuard } from '../engine/tapGuard';
import { EngineConfig, EnginePhase, EngineSnapshot, PlaybackEngine, TrackSource } from '../engine/engine';
import { danceWindows } from '../helpers/dances';
import { PlayerState, TrackObject } from '../helpers/types';
import { readQueued, rememberQueued } from '../helpers/queueMemory';
import { giveSignal, prepareSignal } from '../helpers/signal';
import { spotifyFader } from '../spotify/fader';
import { Settings } from '../helpers/settings';
import { withSavedTempos } from '../helpers/tempo';
import { takeWaitingTempo } from '../helpers/useTempoStepper';
import { QueueContext } from './QueueContext';
import { SettingsContext } from './SettingsContext';
import { AppContext } from './SpotifyContext';
import { TempoContext } from './TempoContext';
import { useReconnecting } from './useReconnecting';

// The playback engine as the screens see it. The engine itself is plain
// TypeScript (src/engine/engine.ts); this file creates it, hands it the
// settings and what Spotify reports, and passes its state on. No playback
// logic lives here.

type Props = {
  children: React.ReactNode;
}

interface NowPlayingContextValue {
    phase: EnginePhase;
    skipToNext: () => void;
    skipToPrevious: () => void;
    /** The one play and pause button. */
    togglePlayPause: () => void;
    /**
     * Plays a track picked from a playlist; `upcoming` is what plays after it
     * under one tempo. `tempo` and `listed` say what the playlist was narrowed
     * to when the track was picked (null and the whole list when it was not).
     * `step` is the step of the tempo pattern the track was picked for.
     */
    selectTrack: (
        track: TrackObject,
        source: TrackSource,
        upcoming: readonly TrackObject[],
        tempo?: number | null,
        listed?: readonly TrackObject[],
        step?: number | null,
    ) => void;
    /** "Shuffle" for a playlist narrowed to `tempo` (null for every track). */
    playShuffled: (source: TrackSource, tempo: number | null) => void;
    /** "Play" for it, in the playlist's own order. */
    playInOrder: (source: TrackSource, tempo: number | null) => void;
    /** A tempo was chosen on a playlist: its matching tracks become the queue. */
    chooseTempo: (tempo: number | null, source: TrackSource) => void;
    /**
     * Has the engine take settings now, and not after the next render. With a
     * tempo chosen for a playlist, the queue is built from all of it together.
     */
    applySettings: (settings: Settings, chosen?: { tempo: number | null; source: TrackSource }) => void;
    /** Changes the one tempo from anywhere; the queue is rebuilt from the playlist it came from. */
    setSelectedTempo: (tempo: number | null) => void;
    /** Stores a tempo pattern and has it apply at once, so that Next right after it goes by the new one. */
    moveTempoPattern: (pattern: number[]) => void;
    /** The playlist the queue comes from and its matching tracks. */
    selection: EngineSnapshot['selection'];
    /** The track that was on when the tempo was last chosen. The new tempo is for the tracks after it. */
    tempoChosenDuring: string | null;
    /** The track being started or cued, while that is going on. */
    targetTrack: TrackObject | undefined;
    /**
     * What Spotify last said it is on. Kept when the connection to Spotify
     * drops, so that what is on screen does not come and go with it.
     */
    spotifyState: PlayerState | undefined;
    /** What the last Play, Shuffle or tap on a track replaced, for some seconds. */
    replaced: EngineSnapshot['undo'];
    /** Brings it back: the track where it was, its queue and its timer. */
    undoPlay: () => void;
    /** How far the current track has come, in ms; null when that is not known. */
    getPosition: () => number | null;
    /** True during the rest, while playback is paused but about to go on by itself. */
    isAutoPausing: boolean;
    /** When the rest ends, and how long it is in all (ms); null outside a rest. */
    pauseEndsAt: number | null;
    pauseTotal: number | null;
    /** The time of this part or rest was made shorter than what has passed: a few seconds are left. */
    timeIsUp: boolean;
    /** When the countdown reaches zero, and what it started from (ms); null while it is not running. */
    countdownEndsAt: number | null;
    countdownTotal: number | null;
    /** What happens when the countdown reaches zero. */
    countdownEndsWith: EngineSnapshot['countdown']['endsWith'];
    /** During a rest: keep the music paused when the rest ends. */
    cancelAutoResume: () => void;
    /** During a rest: end it now and go on with the music. */
    skipRest: () => void;
    /** During a rest: make this rest longer by `ms`. The rest pattern is not changed. */
    extendRest: (ms: number) => void;
    /** The track that plays when the rest is over; undefined outside a rest. */
    trackAfterRest: TrackObject | undefined;
    /** Whether a new track starts after the rest. False when the same track goes on. */
    restStartsTrack: boolean;
    nextTrack: TrackObject | undefined;
    /** The rest pattern, and which rest comes next. */
    restPattern: EngineSnapshot['restPattern'];
    /** The tempo pattern: the current step, how many there are, the tempo now and next. */
    tempo: EngineSnapshot['tempo'];
    /** The track that could not be played, and why; null when all is well. */
    error: EngineSnapshot['error'];
    /** The engine stopped because Spotify could not be reached; `retry` tries again. */
    connectionLost: boolean;
    retry: () => void;
    /** `retry` is trying to reach Spotify again. */
    reconnecting: boolean;
    /** Brings the connection back when no track is waiting to be tried again. The music stays as it is. */
    reconnect: () => Promise<void>;
}

const noop = () => undefined;

const defaultValue: NowPlayingContextValue = {
    phase: 'idle',
    skipToNext: noop,
    skipToPrevious: noop,
    togglePlayPause: noop,
    selectTrack: noop,
    playShuffled: noop,
    playInOrder: noop,
    replaced: null,
    undoPlay: noop,
    chooseTempo: noop,
    applySettings: noop,
    setSelectedTempo: noop,
    moveTempoPattern: noop,
    selection: { sourceId: null, sourceName: null, tracks: [], tempo: null, listed: [], order: [], shuffled: false, revision: 0 },
    tempoChosenDuring: null,
    targetTrack: undefined,
    spotifyState: undefined,
    getPosition: () => null,
    isAutoPausing: false,
    pauseEndsAt: null,
    pauseTotal: null,
    timeIsUp: false,
    countdownEndsAt: null,
    countdownTotal: null,
    countdownEndsWith: null,
    cancelAutoResume: noop,
    skipRest: noop,
    extendRest: noop,
    trackAfterRest: undefined,
    restStartsTrack: false,
    nextTrack: undefined,
    restPattern: { lengths: [], nextIndex: 0, nextLength: 0 },
    tempo: { mode: 'single', selected: null, stepCount: 0, step: null, current: null, nextStep: null, next: null },
    error: null,
    connectionLost: false,
    retry: noop,
    reconnecting: false,
    reconnect: async () => undefined,
};

/** The settings as the engine takes them. To the engine a dance is one tempo with other limits. */
const engineConfig = ({ tempoMode, dance, danceBars, danceHalfDouble, ...settings }: Omit<Settings, 'signalMode'>): EngineConfig => ({
    introSkipTime: settings.introSkipTime,
    outroSkipTime: settings.outroSkipTime,
    autoSkipTime: settings.autoSkipTime,
    timerMode: settings.timerMode,
    afterRest: settings.afterRest,
    restPattern: settings.restPattern,
    bpmRange: settings.bpmRange,
    tempoPattern: settings.tempoPattern,
    softTransitions: settings.softTransitions,
    tempoMode: tempoMode === 'dance' ? 'single' : tempoMode,
    windows: tempoMode === 'dance' ? danceWindows({ dance, bars: danceBars, halfDouble: danceHalfDouble }) : null,
});

export const NowPlayingContext = createContext(defaultValue);

interface TimeLeftValue {
    /** Time left of the countdown as whole seconds, in ms; null when there is none. */
    timeLeft: number | null;
    /** Time left of the rest as whole seconds, in ms; null outside a rest. */
    restTimeLeft: number | null;
}

/** On its own because it changes every second: a long list of tracks has nothing to do with it. */
export const TimeLeftContext = createContext<TimeLeftValue>({ timeLeft: null, restTimeLeft: null });

export const NowPlayingContextProvider = (props: Props) => {
    const { playerState, remote, isConnected, reconnect: connect, reportUnreachable } = useContext(AppContext);
    const {
        introSkipTime, outroSkipTime, autoSkipTime, timerMode, afterRest, restPattern, bpmRange, tempoMode, tempoPattern, softTransitions, signalMode,
        dance, danceBars, danceHalfDouble,
        setTempoPattern,
    } = useContext(SettingsContext);

    const { allTempos } = useContext(TempoContext);

    const config = useMemo(() => engineConfig({
        introSkipTime, outroSkipTime, autoSkipTime, timerMode, afterRest, restPattern, bpmRange, tempoMode, tempoPattern, softTransitions,
        dance, danceBars, danceHalfDouble,
    }), [
        introSkipTime, outroSkipTime, autoSkipTime, timerMode, afterRest, restPattern, bpmRange, tempoMode, tempoPattern, softTransitions,
        dance, danceBars, danceHalfDouble,
    ]);

    // One engine for the life of the app, with its two display tickers.
    const [{ engine, taps, nextTaps, countdownTicker, restTicker }] = useState(() => {
        const created = new PlaybackEngine({
            player: remote,
            clock: systemClock,
            config,
            fader: spotifyFader,
            log: (message, detail) => console.log(message, detail),
            onQueued: rememberQueued,
        });
        return {
            engine: created,
            taps: new TapGuard(created.subscribe, () => created.getSnapshot().phase === 'resting', systemClock),
            // Next is only another button around a rest in which the next track waits.
            nextTaps: new TapGuard(created.subscribe, () => created.getSnapshot().rest?.startsTrack ?? false, systemClock),
            countdownTicker: new DeadlineTicker(created.subscribe, () => created.getSnapshot().countdown, systemClock),
            restTicker: new DeadlineTicker(
                created.subscribe,
                () => ({ endsAt: created.getSnapshot().rest?.endsAt ?? null, remaining: null }),
                systemClock,
            ),
        };
    });

    const snapshot = useSyncExternalStore(engine.subscribe, engine.getSnapshot);
    const timeLeft = useSyncExternalStore(countdownTicker.subscribe, countdownTicker.getSnapshot);
    const restTimeLeft = useSyncExternalStore(restTicker.subscribe, restTicker.getSnapshot);

    const configRef = useRef(config);
    useEffect(() => {
        configRef.current = config;
        engine.configure(config);
    }, [engine, config]);

    useEffect(() => {
        engine.setSignal(() => { giveSignal(signalMode); });
        prepareSignal(signalMode).catch(err => console.log('could not get the signal ready', err));
    }, [engine, signalMode]);

    // The app may have been closed while Spotify had tracks of ours waiting.
    useEffect(() => {
        let isCurrent = true;
        readQueued().then((uris) => {
            if (isCurrent && uris.length > 0) {
                engine.restoreQueued(uris);
            }
        });
        return () => {
            isCurrent = false;
        };
    }, [engine]);

    // The saved tempos can come after the music has started.
    useEffect(() => {
        engine.updateTracks(tracks => withSavedTempos(tracks, allTempos));
    }, [engine, allTempos, snapshot.selection.sourceId]);

    useEffect(() => {
        if (playerState) {
            engine.handlePlayerState(playerState);
        }
    }, [engine, playerState]);

    // The session ended (the user disconnected, or Spotify no longer accepts
    // it): the engine stops and forgets everything.
    useEffect(() => {
        if (!isConnected) {
            engine.reset();
        }
    }, [engine, isConnected]);

    // Back from the background: whatever came due meanwhile happens now. On
    // the way there Spotify gets what it needs to go on by itself.
    useEffect(() => {
        const subscription = AppState.addEventListener('change', (state) => {
            if (state === 'active') {
                engine.sync();
                countdownTicker.refresh();
                restTicker.refresh();
            } else if (state === 'background') {
                engine.leave();
            }
        });
        return () => subscription.remove();
    }, [engine, countdownTicker, restTicker]);

    // The last report outlives the connection it came over, but not the session.
    const [spotifyState, setSpotifyState] = useState<PlayerState | undefined>(undefined);
    const latestState = isConnected ? playerState ?? spotifyState : undefined;
    if (latestState !== spotifyState) {
        setSpotifyState(latestState);
    }

    const [tempoChosenDuring, setTempoChosenDuring] = useState<string | null>(null);

    const { reconnecting, retry } = useReconnecting(engine, reportUnreachable);

    const commands = useMemo(() => {
        const tempoChosen = () => {
            const { targetTrack, currentTrack } = engine.getSnapshot();
            setTempoChosenDuring((targetTrack ?? currentTrack)?.uri ?? null);
        };
        const acted = () => {
            taps.act();
            nextTaps.act();
        };
        return {
            skipToNext: () => {
                if (!nextTaps.accept()) return;
                taps.act();
                // A tempo pressed just before counts. When it leaves nothing to go
                // to, Next still goes to the track that it promised.
                const promised = engine.getSnapshot().nextTrack;
                takeWaitingTempo();
                engine.next(promised);
            },
            skipToPrevious: () => {
                acted();
                engine.previous();
            },
            togglePlayPause: () => {
                if (!taps.accept()) return;
                nextTaps.act();
                engine.togglePlayPause();
            },
            selectTrack: (
                track: TrackObject,
                source: TrackSource,
                upcoming: readonly TrackObject[],
                tempo: number | null = null,
                listed?: readonly TrackObject[],
                step?: number | null,
            ) => {
                acted();
                engine.selectTrack(track, source, upcoming, tempo, listed, step);
            },
            getPosition: () => engine.getPosition(),
            playShuffled: (source: TrackSource, tempo: number | null) => {
                acted();
                engine.playShuffled(source, tempo);
            },
            playInOrder: (source: TrackSource, tempo: number | null) => {
                acted();
                engine.playInOrder(source, tempo);
            },
            undoPlay: () => {
                acted();
                engine.undo();
            },
            chooseTempo: (tempo: number | null, source: TrackSource) => {
                tempoChosen();
                engine.chooseTempo(tempo, source);
            },
            applySettings: (settings: Settings, chosen?: { tempo: number | null; source: TrackSource }) => {
                if (chosen) tempoChosen();
                engine.configure(engineConfig(settings), chosen);
            },
            setSelectedTempo: (tempo: number | null) => {
                tempoChosen();
                engine.setTempo(tempo);
            },
            moveTempoPattern: (pattern: number[]) => {
                setTempoPattern(pattern);
                engine.configure({ ...configRef.current, tempoPattern: pattern });
            },
            cancelAutoResume: () => {
                acted();
                engine.holdRest();
            },
            skipRest: () => {
                if (!taps.accept()) return;
                nextTaps.act();
                engine.skipRest();
            },
            extendRest: (ms: number) => engine.extendRest(ms),
            retry,
            reconnect: async () => {
                if (engine.getSnapshot().error?.connection) {
                    retry();
                } else if (Platform.OS === 'ios') {
                    await engine.reconnect(connect);
                } else {
                    await connect();
                }
            },
        };
    }, [engine, taps, nextTaps, setTempoPattern, retry, connect]);

    const value = useMemo<NowPlayingContextValue>(() => ({
        ...commands,
        phase: snapshot.phase,
        selection: snapshot.selection,
        tempoChosenDuring,
        targetTrack: snapshot.targetTrack,
        spotifyState: latestState,
        isAutoPausing: snapshot.phase === 'resting',
        pauseEndsAt: snapshot.rest?.endsAt ?? null,
        pauseTotal: snapshot.rest?.total ?? null,
        replaced: snapshot.undo,
        timeIsUp: snapshot.rest?.timeIsUp ?? snapshot.countdown.timeIsUp,
        countdownEndsAt: snapshot.countdown.endsAt,
        countdownTotal: snapshot.countdown.total,
        countdownEndsWith: snapshot.countdown.endsWith,
        nextTrack: snapshot.nextTrack,
        restPattern: snapshot.restPattern,
        tempo: snapshot.tempo,
        error: snapshot.error,
        connectionLost: snapshot.error?.connection ?? false,
        reconnecting,
        trackAfterRest: snapshot.rest?.trackAfter,
        restStartsTrack: snapshot.rest?.startsTrack ?? false,
    }), [commands, snapshot, latestState, tempoChosenDuring, reconnecting]);

    const timeValue = useMemo(() => ({ timeLeft, restTimeLeft }), [timeLeft, restTimeLeft]);

    const queueValue = useMemo(() => ({
        queue: snapshot.queue,
        canSkipNext: snapshot.canSkipNext,
        canSkipPrevious: snapshot.canSkipPrevious,
        currentTrack: snapshot.currentTrack,
    }), [snapshot]);

    return (
        <NowPlayingContext.Provider value={value}>
            <QueueContext.Provider value={queueValue}>
                <TimeLeftContext.Provider value={timeValue}>
                    {props.children}
                </TimeLeftContext.Provider>
            </QueueContext.Provider>
        </NowPlayingContext.Provider>
    );
};
