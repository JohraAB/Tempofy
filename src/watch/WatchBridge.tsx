import { useContext, useEffect, useMemo, useRef, useState } from 'react';
import { AppState } from 'react-native';
import { isWatchLinkAvailable, listenToWatch, publishToWatch } from '../../modules/watch-link';
import { useStepTagNames } from '../components/pattern/usePattern';
import { useNoContact } from '../components/player/useNoContact';
import { useNowPlayingView } from '../components/player/useNowPlayingView';
import { NowPlayingContext, TimeLeftContext } from '../context/NowPlayingContext';
import { QueueContext } from '../context/QueueContext';
import { SettingsContext } from '../context/SettingsContext';
import { AppContext } from '../context/SpotifyContext';
import { tempoLimits } from '../helpers/tempo';
import { MORE_REST, WatchAnswer, WatchTempo, readCommand, stamped, stillFits, watchState, watchTempoChoices } from './protocol';

/**
 * Keeps the Tempofy app on Apple Watch up to date, and does what its buttons
 * say. It only uses what the player's own buttons use. It draws nothing, and on
 * Android and in a build without the native module it is not there at all.
 */
export const WatchBridge = () => (isWatchLinkAvailable ? <Bridge /> : null);

const isInFront = () => AppState.currentState !== 'background';

/** Whether Tempofy is on screen. Control Center or a call on top of it does not stop the timer. */
const useInFront = () => {
    const [inFront, setInFront] = useState(isInFront);
    useEffect(() => {
        const subscription = AppState.addEventListener('change', state => setInFront(state !== 'background'));
        return () => subscription.remove();
    }, []);
    return inFront;
};

const Bridge = () => {
    const now = useContext(NowPlayingContext);
    const { timeLeft, restTimeLeft } = useContext(TimeLeftContext);
    const { canSkipNext } = useContext(QueueContext);
    const { timerMode, autoSkipTime, bpmRange } = useContext(SettingsContext);
    const { remoteConnected } = useContext(AppContext);
    const { status, title, uri, tempo: bpm } = useNowPlayingView();
    const noContact = useNoContact(status === 'playing' && !remoteConnected);
    const inFront = useInFront();

    const { tracks, sourceId } = now.selection;
    const choices = useMemo(() => watchTempoChoices(tracks, bpmRange, tempoLimits(tracks)), [tracks, bpmRange]);
    // Only the one tempo. A pattern has several: that is for the phone.
    const oneTempo = now.tempo.mode === 'single' && sourceId !== null && choices.length > 0;
    const chosen = now.tempo.current;
    const tempo = useMemo<WatchTempo | null>(
        () => (oneTempo ? { chosen, range: bpmRange, choices } : null),
        [oneTempo, chosen, bpmRange, choices],
    );

    const names = useStepTagNames();
    const { place } = now.tempo;
    const state = watchState({
        inFront,
        status,
        title,
        uri,
        bpm,
        noContact,
        timerMode,
        partLength: autoSkipTime,
        countdown: { endsAt: now.countdownEndsAt, left: timeLeft, total: now.countdownTotal, endsWith: now.countdownEndsWith },
        rest: { endsAt: now.pauseEndsAt, left: restTimeLeft, total: now.pauseTotal, startsTrack: now.restStartsTrack },
        canSkipNext,
        tempo,
        pattern: place && { place, stepCount: now.tempo.stepCount, tag: place.step.tag === null ? null : names(place.step.tag) },
    });

    // While the time runs, the watch counts by itself towards `endsAt`: nothing
    // is sent for a second that passes.
    const json = JSON.stringify(state);
    useEffect(() => publishToWatch(stamped(json, Date.now())), [json]);

    const latest = useRef({ state, now });
    useEffect(() => {
        latest.current = { state, now };
    });

    useEffect(() => listenToWatch((text): WatchAnswer => {
        const command = readCommand(text);
        if (!command) return 'unknown';
        // Asked of the system here, because a render can be behind.
        if (!isInFront()) return 'away';
        const { state: shown, now: player } = latest.current;
        if (!stillFits(command, shown, Date.now())) return 'late';
        switch (command.name) {
            case 'pause':
            case 'play':
                player.togglePlayPause();
                break;
            case 'next':
                player.skipToNext();
                break;
            case 'startNow':
                player.skipRest();
                break;
            case 'moreRest':
                player.extendRest(MORE_REST);
                break;
            case 'retry':
                player.retry();
                break;
            case 'tempo':
                if (command.bpm !== shown.tempo?.chosen) player.setSelectedTempo(command.bpm ?? null);
                break;
        }
        return 'done';
    }), []);

    return null;
};
