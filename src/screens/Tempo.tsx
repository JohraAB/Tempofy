import React, { useContext, useEffect, useRef, useState } from 'react';
import { StyleSheet, View } from 'react-native';
import { getDatabase, ref, set } from '@react-native-firebase/database';
import { getAnalytics, logEvent } from '@react-native-firebase/analytics';
import { StackActions } from '@react-navigation/native';
import { AppContext } from '../context/SpotifyContext';
import { useNowPlayingView } from '../components/player/useNowPlayingView';
import { TempoContext } from '../context/TempoContext';
import { BpmCounter } from '../components/BpmCounter';
import { CompactTempoCounter } from '../components/TempoCounter';
import { BottomButton } from '../components/tags/BottomButton';
import { NewTagField } from '../components/tags/NewTagField';
import { TagButton } from '../components/tags/TagButton';
import { NO_TAGS_YET, TagsNotReady } from '../components/tags/TagsNotReady';
import { SpotifyLink } from '../components/spotify/SpotifyLink';
import { AppText, Artwork, Button, Card, Reserved, ScreenContainer, ScreenHeader, SectionHeading, Toast, useFits } from '../components/ui';
import { TagsContext } from '../context/TagsContext';
import { useTempoCounter } from '../helpers/hooks';
import { MAX_TEMPO, MIN_TEMPO, isSavableTempo } from '../helpers/tempo';
import { coverUrlOf } from '../helpers/playlists';
import { trackPlace } from '../helpers/spotifyLinks';
import { TagInfo } from '../helpers/tags';
import { TrackObject } from '../helpers/types';
import { useUnusedTags } from '../helpers/useUnusedTags';
import { spacing } from '../theme';

/** Offline, Firebase keeps a save waiting without an answer. After this the user is told so. */
export const SLOW_SAVE_MS = 8000;

type SaveState = 'idle' | 'saving' | 'waiting' | 'failed';

/** With a track: its tempo and the user's tags on it. Without one: a counter that saves nothing. */
export const TempoScreen = ({ route, navigation }: any) => {
    const track: TrackObject | undefined = route.params?.parent;
    const goBack = () => navigation.goBack();
    return track ? <TagsAndBpm key={track.id} track={track} navigation={navigation} /> : <BpmCounter onBack={goBack} />;
};

const TagsAndBpm = ({ track, navigation }: { track: TrackObject; navigation: any }) => {
    const goBack = () => navigation.goBack();
    // What to do and the way back beside each other, in points at normal text size.
    const beside = useFits(360, 0);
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
    const tempo = bpm > 0 ? Math.round(bpm) : original;
    const changed = tempo !== original;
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
        if (changed && !savable) return `Tempos from ${MIN_TEMPO} to ${MAX_TEMPO} BPM can be saved`;
        if (hearsAnother) return `You hear another track now: ${nowPlaying.title}`;
        if (taps > 1) return changed ? `${taps} taps. Keep going, or save.` : `${taps} taps. The same BPM as before.`;
        return changed ? 'Not saved yet.' : 'Wrong BPM? Tap the circle in time with the music.';
    };

    // A failed save is about the number it had. With another one there is
    // nothing to try again.
    const edit = (change: () => void) => () => {
        if (saveState === 'failed') setSaveState('idle');
        change();
    };

    // A save can take a while. What was opened over this page by then stays: goBack would close that instead.
    const closeThis = () => navigation.dispatch((state: { key: string }) => ({ ...StackActions.pop(), target: state.key }));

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
            if (mountedRef.current) closeThis();
        }, (err: unknown) => {
            // Stay here, with what was tapped still in place.
            console.log('update_tempo failed', err instanceof Error ? err.message : err);
            if (mountedRef.current) setSaveState('failed');
        });
    };

    return (
        <ScreenContainer
            header={<ScreenHeader title="Tags and BPM" variant="compact" onBack={goBack} />}
            footer={(
                <BottomButton
                    title={changed ? `Save ${tempo} BPM` : 'Done'}
                    onPress={changed ? save : goBack}
                    disabled={changed && !savable}
                    loading={busy}
                >
                    {saveState === 'failed' && (
                        <Toast message="Couldn't save the BPM. Nothing was changed." actionLabel="Try again" onAction={save} />
                    )}
                    {saveState === 'waiting' && (
                        <Toast message="Still saving. It goes through when you're online, if Tempofy stays open." />
                    )}
                </BottomButton>
            )}
            clearsKeyboard
            contentStyle={styles.content}
        >
            <View style={styles.track}>
                <Artwork title={track.name} uri={coverUrlOf(track, 56)} size={56} />
                <View style={styles.trackText}>
                    {/* All of it: other places cut a long name. */}
                    <AppText variant="rowTitle">{track.name}</AppText>
                    <AppText variant="secondary" color="textMuted">{artists ? `${artists} · ${known}` : known}</AppText>
                </View>
                <SpotifyLink place={trackPlace(track.uri)} what="this track" />
            </View>

            <SectionHeading title="BPM" style={styles.heading} />
            <Card style={styles.counter}>
                <CompactTempoCounter tempo={tempo} onTap={edit(tap)} onAdjust={next => edit(() => setBpm(next))()} disabled={busy} />
                <View style={[styles.hint, !beside && styles.stacked]}>
                    <View style={beside && styles.fill}>
                        <AppText variant="secondary" color={hearsAnother ? 'warning' : 'textMuted'} accessibilityLiveRegion="polite" style={styles.line}>
                            {hint()}
                        </AppText>
                        {savable && (
                            <AppText variant="secondary" color="textMuted" style={styles.line}>A new BPM is saved for everyone who uses Tempofy.</AppText>
                        )}
                    </View>
                    {/* It keeps its room, so that the tags under it stay where they are. */}
                    {original > 0 && (
                        <Reserved shown={changed}>
                            <Button title={`Back to ${original}`} accessibilityLabel={`Back to ${original} BPM`} variant="quiet" onPress={edit(() => setBpm(0))} disabled={!changed || busy} style={styles.reset} />
                        </Reserved>
                    )}
                </View>
            </Card>

            <TrackTags trackId={track.id} navigation={navigation} onEdit={() => navigation.push('YourTags')} />
        </ScreenContainer>
    );
};

/** The user's tags, to put on the track and take off. Each is saved at once. */
const TrackTags = ({ trackId, navigation, onEdit }: { trackId: string; navigation: any; onEdit: () => void }) => {
    const { status, tags, tagsOf, setTag } = useContext(TagsContext);
    const on = tagsOf(trackId);
    const takenOff = useUnusedTags(navigation);

    const flip = (tag: TagInfo) => {
        setTag(trackId, tag.id, !on.includes(tag));
        if (on.includes(tag)) takenOff(tag.id);
        logEvent(getAnalytics(), 'tag_track');
    };
    const onAdded = (tag: TagInfo) => {
        setTag(trackId, tag.id, true);
        return `${tag.fullName} is on this track.`;
    };

    return (
        <>
            <SectionHeading title={tags.length > 0 ? 'Your tags. Tap as many as you like.' : 'Your tags'} style={styles.heading} />
            <TagsNotReady inline />
            {status === 'ready' && (
                <>
                    {tags.length > 0 ? (
                        <View style={styles.tags}>
                            {tags.map(tag => <TagButton key={tag.id} tag={tag} selected={on.includes(tag)} onPress={flip} />)}
                        </View>
                    ) : (
                        <AppText variant="line" color="textMuted" style={styles.none}>{NO_TAGS_YET}</AppText>
                    )}
                    <View style={styles.newTag}><NewTagField onAdded={onAdded} /></View>
                </>
            )}
            <View style={styles.end}>
                <AppText variant="secondary" color="textMuted" style={styles.only}>Your tags are only for you.</AppText>
                {tags.length > 0 && <Button title="Edit tags" variant="quiet" onPress={onEdit} style={styles.edit} />}
            </View>
        </>
    );
};

const styles = StyleSheet.create({
    content: { paddingHorizontal: spacing.lg },
    track: { alignItems: 'center', flexDirection: 'row', gap: spacing.md, minHeight: 64 },
    trackText: { flex: 1 },
    heading: { paddingBottom: spacing.sm, paddingHorizontal: spacing.xs, paddingTop: spacing.md },
    counter: { paddingVertical: spacing.lg },
    // Three lines, so that the first change of the BPM moves nothing.
    hint: { alignItems: 'center', flexDirection: 'row', gap: spacing.sm, marginTop: spacing.md, minHeight: 60 },
    stacked: { alignItems: 'stretch', flexDirection: 'column' },
    fill: { flex: 1 },
    line: { lineHeight: 20 },
    reset: { alignSelf: 'flex-start', paddingHorizontal: spacing.xs },
    tags: { flexDirection: 'row', flexWrap: 'wrap', gap: spacing.sm },
    none: { lineHeight: 22, marginHorizontal: spacing.xs },
    newTag: { marginTop: spacing.md },
    end: { alignItems: 'center', columnGap: spacing.md, flexDirection: 'row', flexWrap: 'wrap', justifyContent: 'space-between', marginLeft: spacing.xs, minHeight: 44 },
    only: { flexShrink: 1 },
    edit: { paddingHorizontal: spacing.xs },
});
