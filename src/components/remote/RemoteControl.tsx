import React, { useContext, useEffect, useMemo, useRef, useState } from 'react';
import { AppState, StyleSheet, View } from 'react-native';
import { getAnalytics, logEvent } from '@react-native-firebase/analytics';
import { RemoteKeysView } from '../../../modules/expo-remote-keys';
import { NowPlayingContext } from '../../context/NowPlayingContext';
import { RemoteContext } from '../../context/RemoteContext';
import { SettingsContext } from '../../context/SettingsContext';
import { TagsContext } from '../../context/TagsContext';
import { AppContext } from '../../context/SpotifyContext';
import { TempoContext } from '../../context/TempoContext';
import { TEMPO_PATTERN_LIMITS, moveSteps, temposOf } from '../../engine/patterns';
import { patternRoom } from '../../helpers/remote';
import { useRemoteKeys } from '../../helpers/remoteKeys';
import { middleTempo, tempoLimits, tempoOf } from '../../helpers/tempo';
import { filterByTempo, matchesStep } from '../../helpers/trackSelection';
import { useTempoStepper } from '../../helpers/useTempoStepper';
import { useCurrentRoute } from '../../navigation';
import { useStepTagNames } from '../pattern/usePattern';
import { useNowPlayingView } from '../player/useNowPlayingView';
import { HOLD_DELAY_MS, HOLD_REPEAT_MS, useJustMoved } from '../ui';
import { TempoAnnouncement } from './TempoAnnouncement';

/** How long the large tempo stays after the last press. */
export const SHOWN_MS = 5000;
/** A held button stops by itself after this: a remote that goes out of reach never says that it was let go. */
export const HOLD_LIMIT_MS = 3000;

type Shown = { faster: boolean; atLimit: boolean };

/**
 * Listens to the remote control, over every screen. Faster and slower are the
 * plus and minus of the player, for the playlist that plays. With a pattern
 * they move all its tempos together; a step without one stays as it is.
 */
export const RemoteControl = () => {
    const { step: size, buttons } = useContext(RemoteContext);
    const { selection, setSelectedTempo, movePattern, tempo, nextTrack, restStartsTrack, skipToNext, togglePlayPause } = useContext(NowPlayingContext);
    const { bpmRange, patternSteps } = useContext(SettingsContext);
    const { trackTags } = useContext(TagsContext);
    const { allTempos } = useContext(TempoContext);
    const { isConnected } = useContext(AppContext);
    const names = useStepTagNames();
    const view = useNowPlayingView();
    const [shown, setShown] = useState<Shown | null>(null);

    const hasSource = selection.sourceId !== null;
    const pattern = tempo.mode === 'pattern';
    const limits = useMemo(() => tempoLimits(selection.tracks), [selection.tracks]);
    const middle = useMemo(() => middleTempo(selection.tracks), [selection.tracks]);
    const one = useTempoStepper({
        tempo: pattern ? null : tempo.current,
        fallback: view.tempo ?? middle,
        ...limits,
        onChoose: setSelectedTempo,
    });

    // The pattern goes by its slowest tempo; the others keep their distance.
    const patternTempos = temposOf(patternSteps);
    const hasTempo = patternTempos.length > 0;
    const slowest = hasTempo ? Math.min(...patternTempos) : 0;
    const { editorMinTempo, editorMaxTempo, editorStep } = TEMPO_PATTERN_LIMITS;
    const room = patternRoom(patternTempos, limits, { min: editorMinTempo, max: editorMaxTempo }, editorStep);
    const moved = (to: number) => moveSteps(patternSteps, to - slowest);
    const all = useTempoStepper({
        tempo: hasTempo ? slowest : null,
        fallback: null,
        min: slowest - room.down,
        max: slowest + room.up,
        onChoose: to => movePattern(moved(to)),
    });
    const stepper = pattern ? all : one;
    // The editor stores its own copy when it is left, over anything done here.
    const route = useCurrentRoute();
    const editing = pattern && route === 'TempoPattern';

    const change = (faster: boolean): boolean => {
        const by = pattern ? Math.max(size, TEMPO_PATTERN_LIMITS.editorStep) : size;
        const took = !editing && hasSource && stepper.at !== null && stepper.step(faster ? by : -by);
        setShown({ faster, atLimit: !took });
        if (took) logEvent(getAnalytics(), 'remote_tempo');
        return took;
    };

    // ---- Holding a button --------------------------------------------------

    const changeRef = useRef(change);
    useEffect(() => {
        changeRef.current = change;
    });
    const holdRef = useRef<{ key: string; delay?: ReturnType<typeof setTimeout>; repeat?: ReturnType<typeof setInterval> } | null>(null);
    const release = () => {
        clearTimeout(holdRef.current?.delay);
        clearInterval(holdRef.current?.repeat);
        holdRef.current = null;
    };
    useEffect(() => {
        const subscription = AppState.addEventListener('change', release);
        return () => {
            subscription.remove();
            release();
        };
    }, []);

    const press = (key: string, faster: boolean) => {
        release();
        if (!change(faster)) return;
        const hold: NonNullable<typeof holdRef.current> = { key };
        holdRef.current = hold;
        hold.delay = setTimeout(() => {
            const until = Date.now() + HOLD_LIMIT_MS;
            hold.repeat = setInterval(() => {
                if (Date.now() >= until || !changeRef.current(faster)) release();
            }, HOLD_REPEAT_MS);
        }, HOLD_DELAY_MS);
    };

    const keys = useMemo(() => Object.keys(buttons), [buttons]);
    useRemoteKeys(keys, isConnected, ({ key, down }) => {
        if (!down) {
            if (holdRef.current?.key === key) release();
            return;
        }
        switch (buttons[key]) {
            case 'faster':
            case 'slower':
                press(key, buttons[key] === 'faster');
                break;
            case 'next':
                skipToNext();
                break;
            case 'playPause':
                togglePlayPause();
                break;
        }
    });

    // ---- What is on screen --------------------------------------------------

    // It covers Pause and Next. A tap that comes just after it has gone, or the
    // second tap of two, was meant for it and not for what is under it.
    const justGone = useJustMoved(shown ? 'there' : 'gone') && !shown;

    useEffect(() => {
        if (!shown) return;
        const timer = setTimeout(() => setShown(null), SHOWN_MS);
        return () => clearTimeout(timer);
    }, [shown]);

    const announcement = () => {
        if (!shown) return null;
        const close = () => setShown(null);
        if (!hasSource) {
            return <TempoAnnouncement icon="playlist-music" headline="No playlist yet" tempos={[]} when="Play one first. Then the remote changes the tempo." onDismiss={close} />;
        }
        if (editing) {
            return <TempoAnnouncement icon="pencil" headline="Pattern is open" tempos={[]} when="Press Done on the screen first. Then the remote changes the tempo." onDismiss={close} />;
        }
        if (pattern && !hasTempo) {
            return <TempoAnnouncement icon="alert-outline" headline="No tempo in this pattern" tempos={[]} when="The remote moves the steps that have one." warning onDismiss={close} />;
        }
        const at = stepper.shown ?? stepper.at;
        if (at === null) {
            return <TempoAnnouncement icon="alert-outline" headline="No BPM" tempos={[]} when="No track in this playlist has a BPM yet." warning onDismiss={close} />;
        }
        if (stepper.shown === null && shown.atLimit) {
            return (
                <TempoAnnouncement
                    icon={shown.faster ? 'arrow-collapse-up' : 'arrow-collapse-down'}
                    headline={shown.faster ? 'No faster tracks' : 'No slower tracks'}
                    tempos={[]}
                    when={`No tempo is chosen. Press ${shown.faster ? 'slower' : 'faster'} to choose one.`}
                    onDismiss={close}
                />
            );
        }
        const steps = pattern ? moved(at) : [];
        const tempos = pattern ? temposOf(steps) : [at];
        const tags = steps.flatMap(({ tempo: its, tag }) => (its === null ? [] : [tag === null ? null : names(tag)]));
        // The steps that the remote does not change, each of them once.
        const still = [...new Set(steps.flatMap(({ tempo: its, tag }) => (its !== null ? [] : [tag === null ? 'Any track' : names(tag)])))];
        // Said when the presses have stopped: on the way there it would only flicker.
        const none = !stepper.pending && (pattern
            ? !selection.tracks.some(track => steps.some(step => matchesStep(track, step, bpmRange, trackTags)))
            : filterByTempo(selection.tracks, at, bpmRange).length === 0);
        const range = pattern ? undefined : `to ${at + bpmRange} BPM`;
        if (none) {
            return <TempoAnnouncement icon="alert-outline" headline="No tracks" tempos={tempos} tags={tags} unit={range} when="The tracks from before play on" warning onDismiss={close} />;
        }
        const { faster, atLimit } = shown;
        // The track that waits for the rest to end keeps its place.
        const waiting = view.status === 'resting' && restStartsTrack;
        const from = view.uri === null ? 'When the music starts' : waiting ? 'After the next track' : 'From the next track';
        const nextStep = tempo.nextPlace?.step;
        const nextTag = nextStep && nextStep.tag !== null ? names(nextStep.tag) : null;
        // After a tempo was taken. Before that the next track is one at the old tempo.
        const next = !stepper.pending && nextTrack
            ? { tempo: tempoOf(nextTrack, allTempos), tag: nextTag, title: nextTrack.name }
            : undefined;
        return (
            <TempoAnnouncement
                icon={atLimit ? (faster ? 'arrow-collapse-up' : 'arrow-collapse-down') : (faster ? 'arrow-up' : 'arrow-down')}
                headline={atLimit ? (faster ? 'No faster tracks' : 'No slower tracks') : (faster ? 'Faster' : 'Slower')}
                tempos={tempos}
                tags={tags}
                unit={range}
                still={still}
                when={from}
                next={next}
                onDismiss={close}
            />
        );
    };

    return (
        <>
            {/* Signed out there is nothing to change, and a sign-in page may want the keyboard. */}
            {RemoteKeysView && (isConnected || route === 'Remote') && <RemoteKeysView style={styles.keys} />}
            {announcement()}
            {justGone && <View testID="remote-gone" collapsable={false} style={StyleSheet.absoluteFill} />}
        </>
    );
};

const styles = { keys: { height: 1, left: 0, position: 'absolute', top: 0, width: 1 } } as const;
