import React, { useContext, useEffect, useRef, useState } from 'react';
import { StyleSheet, View } from 'react-native';
import { getDatabase, ref, set } from '@react-native-firebase/database';
import { getAnalytics, logEvent } from '@react-native-firebase/analytics';
import { AppContext } from '../context/SpotifyContext';
import { useNowPlayingView } from '../components/player/useNowPlayingView';
import { TempoContext } from '../context/TempoContext';
import { BpmCounter } from '../components/BpmCounter';
import { TempoCounter } from '../components/TempoCounter';
import { AppText, Artwork, Button, Icon, ScreenContainer, ScreenHeader, Toast } from '../components/ui';
import { useTempoCounter } from '../helpers/hooks';
import { MAX_TEMPO, MIN_TEMPO, isSavableTempo } from '../helpers/tempo';
import { TrackObject } from '../helpers/types';
import { spacing } from '../theme';

/** Offline, Firebase keeps a save waiting without an answer. After this the user is told so. */
export const SLOW_SAVE_MS = 8000;

type SaveState = 'idle' | 'saving' | 'waiting' | 'failed';

/** With a track: corrects its tempo. Without one: a counter that saves nothing. */
export const TempoScreen = ({ route, navigation }: any) => {
    const track: TrackObject | undefined = route.params?.parent;
    const goBack = () => navigation.goBack();
    return track ? <TrackTempo key={track.id} track={track} goBack={goBack} /> : <BpmCounter onBack={goBack} />;
};

const TrackTempo = ({ track, goBack }: { track: TrackObject; goBack: () => void }) => {
    const { user } = useContext(AppContext);
    const { allTempos } = useContext(TempoContext);
    const { bpm, taps, tap, setBpm } = useTempoCounter();
    const [saveState, setSaveState] = useState<SaveState>('idle');
    const mountedRef = useRef(true);

    useEffect(() => {
        mountedRef.current = true;
        return () => {
            mountedRef.current = false;
        };
    }, []);

    useEffect(() => {
        if (saveState !== 'saving') return;
        const timer = setTimeout(() => setSaveState('waiting'), SLOW_SAVE_MS);
        return () => clearTimeout(timer);
    }, [saveState]);

    // What the tempo was when the screen opened, and whose it is. Read once: a
    // save shows up in allTempos at once, before it has gone through.
    const [{ original, source }] = useState(() => {
        const saved = Math.trunc(Number(allTempos[track.id]?.tempo));
        return saved > 0
            ? { original: saved, source: 'saved' as const }
            : { original: track.tempo ?? 0, source: 'spotify' as const };
    });
    const changed = bpm > 0;
    const tempo = changed ? Math.round(bpm) : original;
    const savable = changed && isSavableTempo(tempo);
    const busy = saveState === 'saving' || saveState === 'waiting';

    const artists = (track.artists ?? []).map(artist => artist.name).join(', ');
    const known = original > 0
        ? (source === 'saved' ? `Saved as ${original} BPM` : `Spotify says ${original} BPM`)
        : 'No BPM yet';

    // Somebody taps along to what they hear.
    const nowPlaying = useNowPlayingView();
    const hearsAnother = nowPlaying.status === 'playing' && nowPlaying.uri !== track.uri;

    const hint = () => {
        if (hearsAnother) return `You hear another track now: ${nowPlaying.title}`;
        if (changed && !savable) return `Tempos from ${MIN_TEMPO} to ${MAX_TEMPO} BPM can be saved`;
        if (taps > 1) return `${taps} taps. Keep going, or save.`;
        return 'Tap the circle in time with the music';
    };

    // A failed save is about the number it had. With another one there is
    // nothing to try again.
    const edit = (change: () => void) => () => {
        if (saveState === 'failed') setSaveState('idle');
        change();
    };

    const save = () => {
        if (!savable || busy) return;
        setSaveState('saving');
        logEvent(getAnalytics(), 'update_tempo', { value: tempo });
        set(ref(getDatabase(), '/tempo/' + track.id), {
            tempo,
            updatedAt: new Date().toISOString(),
            updatedBy: user.id,
        }).then(() => {
            // The track list shows this same object, so it follows along.
            track.tempo = tempo;
            if (mountedRef.current) goBack();
        }, (err: unknown) => {
            // Stay here, with what was tapped still in place.
            console.log('update_tempo failed', err instanceof Error ? err.message : err);
            if (mountedRef.current) setSaveState('failed');
        });
    };

    return (
        <ScreenContainer
            header={<ScreenHeader title="Correct this track's BPM" variant="compact" onBack={goBack} />}
            contentStyle={styles.content}
        >
            <View style={styles.track}>
                <Artwork title={track.name} size={48} />
                <View style={styles.trackText}>
                    <AppText variant="rowTitle" numberOfLines={2}>{track.name}</AppText>
                    <AppText variant="secondary" color="textMuted">{artists ? `${artists} · ${known}` : known}</AppText>
                </View>
            </View>

            <View style={styles.counter}>
                <TempoCounter
                    tempo={tempo}
                    onTap={edit(tap)}
                    onAdjust={next => edit(() => setBpm(next))()}
                    hint={hint()}
                    warning={hearsAnother}
                    disabled={busy}
                />
            </View>

            <View style={styles.spacer} />

            {saveState === 'failed' && (
                <Toast message="Couldn't save the BPM. Nothing was changed." actionLabel="Try again" onAction={save} style={styles.toast} />
            )}
            {saveState === 'waiting' && (
                <Toast message="Still saving. It goes through when you're online, if Tempofy stays open." style={styles.toast} />
            )}
            <View style={styles.note}>
                <Icon name="information-outline" size={20} color="textMuted" />
                <AppText variant="secondary" color="textMuted" style={styles.noteText}>
                    Saved for everyone who uses Tempofy. The music itself does not change.
                </AppText>
            </View>
            <Button
                title={tempo > 0 ? `Save ${tempo} BPM` : 'Save BPM'}
                onPress={save}
                disabled={!savable}
                loading={busy}
                style={styles.save}
            />
            {original > 0 && (
                <Button
                    title={source === 'saved' ? `Back to the saved ${original} BPM` : `Back to Spotify's ${original} BPM`}
                    variant="quiet"
                    onPress={edit(() => setBpm(0))}
                    disabled={!changed || busy}
                    style={styles.reset}
                />
            )}
        </ScreenContainer>
    );
};

const styles = StyleSheet.create({
    content: { paddingTop: spacing.sm },
    track: { alignItems: 'center', flexDirection: 'row', gap: spacing.md, minHeight: 64 },
    trackText: { flex: 1 },
    counter: { marginTop: 20 },
    spacer: { flexGrow: 1, minHeight: spacing.xl },
    toast: { marginBottom: spacing.md },
    note: { flexDirection: 'row', gap: 10 },
    noteText: { flex: 1, lineHeight: 20 },
    save: { marginTop: spacing.md },
    reset: { marginTop: spacing.xs },
});
