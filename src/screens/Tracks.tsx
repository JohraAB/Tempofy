import React, { useCallback, useContext, useMemo } from 'react';
import { FlatList, StyleSheet, View } from 'react-native';
import { getAnalytics, logEvent } from '@react-native-firebase/analytics';
import { TrackFilterHeader } from '../components/TrackFilterHeader';
import { TrackListItem } from '../components/TrackListItem';
import { useNowPlayingView } from '../components/player/useNowPlayingView';
import { useRetry } from '../components/player/useRetry';
import {
    AppText,
    Banner,
    Button,
    IconButton,
    Message,
    ScreenContainer,
    ScreenHeader,
    SectionHeading,
    SkeletonRow,
} from '../components/ui';
import { NowPlayingContext } from '../context/NowPlayingContext';
import { SettingsContext } from '../context/SettingsContext';
import { TempoMode } from '../engine/patterns';
import { planOrder } from '../engine/tempoPlan';
import { countOf } from '../helpers/format';
import { closestTempo, middleTempo, tempoLimits } from '../helpers/tempo';
import { filterByTempo, queueAfter } from '../helpers/trackSelection';
import { TrackObject } from '../helpers/types';
import { useCurrentRoute } from '../navigation';
import { usePlaylistTracks } from '../helpers/usePlaylistTracks';
import { useTempoStepper } from '../helpers/useTempoStepper';
import { colors, spacing } from '../theme';

const SKELETON_WIDTHS = [160, 120, 180, 140, 170, 130, 150, 110];

interface Row {
    track: TrackObject;
    /** The step of the tempo pattern it is played for; null under one tempo. */
    step: number | null;
}

/** The list's first item: how many tracks there are, and Play and Shuffle. It stays in view while the rest scrolls. */
const ACTIONS = 'actions';

export const TrackScreen = ({ route, navigation }: any) => {
    const { id: playlistId, name }: { id: string; name: string } = route.params.parent;
    const { status, message, tracks, reload } = usePlaylistTracks(playlistId);
    const { selectTrack, playShuffled, chooseTempo, selection } = useContext(NowPlayingContext);
    const { bpmRange, tempoMode, setTempoMode, tempoPattern } = useContext(SettingsContext);
    const nowPlaying = useNowPlayingView();
    const { retry, retrying } = useRetry();
    const connectionLost = nowPlaying.status === 'disconnected';
    const playerInFront = useCurrentRoute() === 'Player';

    // This playlist as the engine takes it: the queue is built from these
    // tracks, and built again from them when the tempo changes, whether or
    // not this screen is still open.
    const source = useMemo(() => ({ id: playlistId, name, tracks }), [playlistId, name, tracks]);
    const pattern = tempoMode === 'pattern';

    // While the queue comes from this playlist, its tempo and its list are the
    // engine's, also when they were changed in the player or in Settings.
    // Until then every track is listed, whatever another playlist plays at.
    const own = selection.sourceId === playlistId;
    const limits = useMemo(() => tempoLimits(tracks), [tracks]);
    const middle = useMemo(() => middleTempo(tracks), [tracks]);
    const stepper = useTempoStepper({
        tempo: own ? selection.tempo : null,
        fallback: middle,
        ...limits,
        onChoose: tempo => chooseTempo(tempo, source),
    });
    const { shown: tempo, pending, cancel, choose, flush } = stepper;

    const rows = useMemo<Row[]>(() => {
        if (pattern) {
            return planOrder(tracks, tempoPattern, bpmRange);
        }
        if (!own || pending) {
            return filterByTempo(tracks, tempo, bpmRange).map(track => ({ track, step: null }));
        }
        // The engine's order, for as far as it knows the playlist: it can hold
        // it from an earlier visit, and tracks come and go in Spotify.
        const missing = new Map(filterByTempo(tracks, tempo, bpmRange).map(track => [track.id, track]));
        const byId = new Map(tracks.map(track => [track.id, track]));
        const listed = selection.listed.flatMap((track) => {
            const loaded = byId.get(track.id);
            missing.delete(track.id);
            return loaded ? [{ track: loaded, step: null }] : [];
        });
        // Not one that the engine left out for another reason: only a track that
        // is new, or whose tempo was corrected into the window.
        const known = new Set(filterByTempo(selection.tracks, tempo, bpmRange).map(track => track.id));
        const added = [...missing.values()].filter(track => !known.has(track.id));
        return [...listed, ...added.map(track => ({ track, step: null }))];
    }, [pattern, tracks, tempoPattern, bpmRange, own, pending, tempo, selection.listed, selection.tracks]);

    const data = useMemo<(Row | typeof ACTIONS)[]>(() => [ACTIONS, ...rows], [rows]);

    const playFrom = useCallback((index: number) => {
        const picked = rows[index];
        if (!picked) return;
        // A tempo that was pressed a moment ago is what these rows show; the
        // pick takes it along.
        cancel();
        const listed = rows.map(row => row.track);
        if (pattern) {
            // The pattern goes on with the rows below, and then from the top.
            const inPlan = new Set(listed.map(track => track.id));
            const reordered = [
                ...listed.slice(index),
                ...listed.slice(0, index),
                ...tracks.filter(track => !inPlan.has(track.id)),
            ];
            selectTrack(picked.track, { ...source, tracks: reordered }, [], own ? selection.tempo : null, listed, picked.step);
        } else {
            // A track whose tempo was corrected out of the window is still in the
            // list while it is in the queue. It is not played from here again.
            const fitting = new Set(filterByTempo(listed, tempo, bpmRange).concat(picked.track).map(track => track.id));
            const queue = queueAfter(listed, index).filter(track => fitting.has(track.id));
            selectTrack(picked.track, source, queue, tempo, listed.filter(track => fitting.has(track.id)));
        }
    }, [rows, cancel, pattern, tracks, selectTrack, source, own, selection.tempo, tempo, bpmRange]);

    const onPressTrack = useCallback((_track: TrackObject, index: number) => {
        playFrom(index);
        logEvent(getAnalytics(), 'click_track');
    }, [playFrom]);

    const onFixTempo = useCallback((track: TrackObject) => navigation.navigate('Tempo', { parent: track }), [navigation]);

    const onPlay = () => {
        const fitting = pattern ? null : new Set(filterByTempo(rows.map(row => row.track), tempo, bpmRange));
        playFrom(fitting ? Math.max(0, rows.findIndex(row => fitting.has(row.track))) : 0);
        logEvent(getAnalytics(), 'play');
    };

    const onShuffle = () => {
        cancel();
        playShuffled(source, tempo);
        logEvent(getAnalytics(), 'shuffle');
    };

    const onSlideEnd = (value: number) => {
        choose(value);
        logEvent(getAnalytics(), 'set_tempo', { value });
    };

    const onChangeMode = (mode: TempoMode) => {
        flush();
        setTempoMode(mode);
        logEvent(getAnalytics(), 'set_tempo_mode', { mode });
    };

    const onAnyTempo = () => {
        cancel();
        chooseTempo(null, source);
    };

    const editTempos = () => navigation.navigate('TempoPattern', { tracks });
    const editRests = () => navigation.navigate('RestPattern');

    const header = (
        <ScreenHeader
            title={name}
            variant="compact"
            onBack={() => navigation.goBack()}
            backLabel="Back to playlists"
            actions={<IconButton icon="tune-variant" label="Settings" onPress={() => navigation.navigate('Settings')} />}
        />
    );

    if (status !== 'loaded' || tracks.length === 0) {
        return (
            <ScreenContainer scroll={false} padded={false} header={header}>
                {status === 'loading' ? (
                    <View style={styles.skeleton}>
                        <SectionHeading title="Loading the tracks from Spotify" />
                        {SKELETON_WIDTHS.map((width, index) => (
                            <SkeletonRow key={width} titleWidth={width} opacity={Math.max(0.2, 1 - index * 0.11)} />
                        ))}
                    </View>
                ) : status === 'failed' ? (
                    <Message icon="alert-outline" warning title="Couldn't load the tracks" text={message} action="Try again" onAction={reload} />
                ) : (
                    <Message
                        icon="playlist-music-outline"
                        title="No tracks here yet"
                        text="Add tracks to this playlist in Spotify, then load it again."
                        action="Load again"
                        onAction={reload}
                    />
                )}
            </ScreenContainer>
        );
    }

    const none = rows.length === 0;
    const total = countOf(tracks.length, 'track');
    // With no step of the pattern or no track in the window, the slider being
    // dragged is still under the finger: nothing around it may move.
    const settledNone = none && !pending;
    const active = nowPlaying.status !== 'none';
    const moving = nowPlaying.status === 'playing' || nowPlaying.status === 'starting';
    const standing = nowPlaying.status === 'paused' || nowPlaying.status === 'resting';

    const countText = () => {
        if (pattern) {
            const shuffled = own && selection.shuffled && nowPlaying.track !== undefined;
            return `${rows.length} of ${total}, ${shuffled ? 'shuffled' : 'in pattern order'}`;
        }
        if (tempo === null) return total;
        const range = connectionLost ? ` · ${tempo} to ${tempo + bpmRange} BPM` : '';
        return `${rows.length} of ${total}${range}`;
    };

    const actions = (
        <View style={styles.actions}>
            <AppText variant="secondary" color="textMuted" accessibilityLiveRegion="polite" style={styles.count}>{countText()}</AppText>
            {!connectionLost && (
                <View style={styles.buttons}>
                    {!pattern && tempo !== null && !none && (
                        <Button title="Any tempo" variant="quiet" size="compact" onPress={onAnyTempo} style={styles.any} />
                    )}
                    {!none && (
                        <>
                            <Button title="Play" icon="play" size="compact" onPress={onPlay} accessibilityLabel="Play from the top" />
                            <Button title="Shuffle" icon="shuffle-variant" variant="tonal" size="compact" onPress={onShuffle} />
                        </>
                    )}
                </View>
            )}
        </View>
    );

    return (
        <ScreenContainer scroll={false} padded={false} header={header}>
            <FlatList<Row | typeof ACTIONS>
                testID="tracks"
                data={data}
                keyExtractor={item => (item === ACTIONS ? ACTIONS : item.track.id)}
                // The header above the list is 0.
                stickyHeaderIndices={[1]}
                contentContainerStyle={styles.list}
                ListHeaderComponent={connectionLost ? (
                    <Banner
                        title="Lost the connection to Spotify"
                        message="Playback has stopped. Reconnect to carry on where you were."
                        actionLabel="Reconnect"
                        onAction={retry}
                        actionLoading={retrying}
                        // The player says it too.
                        silent={playerInFront}
                        style={styles.banner}
                    />
                ) : (
                    <TrackFilterHeader
                        stepper={stepper}
                        limits={limits}
                        onChangeMode={onChangeMode}
                        onSlideEnd={onSlideEnd}
                        onEditTempos={editTempos}
                        onEditRests={editRests}
                        showTimer={!settledNone}
                    />
                )}
                renderItem={({ item, index }) => (item === ACTIONS ? actions : (
                    <TrackListItem
                        item={item.track}
                        index={index - 1}
                        step={item.step}
                        playing={nowPlaying.uri === item.track.uri && moving}
                        paused={nowPlaying.uri === item.track.uri && standing}
                        onPress={onPressTrack}
                        onFixTempo={onFixTempo}
                    />
                ))}
                ListFooterComponent={none ? (
                    <NoTracks
                        tracks={tracks}
                        tempo={pattern ? null : tempo}
                        range={bpmRange}
                        carriesOn={active}
                        onGoTo={choose}
                        onAny={onAnyTempo}
                        onEditTempos={editTempos}
                    />
                ) : (
                    <AppText variant="secondary" color="textMuted" align="center" style={styles.tip}>
                        Wrong BPM on a track? Hold its row to fix it.
                    </AppText>
                )}
            />
        </ScreenContainer>
    );
};

interface NoTracksProps {
    tracks: TrackObject[];
    /** The chosen tempo; null under a tempo pattern. */
    tempo: number | null;
    range: number;
    /** Something is playing, and goes on. */
    carriesOn: boolean;
    onGoTo: (tempo: number) => void;
    onAny: () => void;
    onEditTempos: () => void;
}

/** No track has the chosen tempo: where to go instead. */
const NoTracks = ({ tracks, tempo, range, carriesOn, onGoTo, onAny, onEditTempos }: NoTracksProps) => {
    const closest = tempo === null ? null : closestTempo(tracks, tempo, range);
    const goesOn = carriesOn ? ' What is playing now carries on.' : '';
    if (tempo === null) {
        return (
            <View style={styles.none}>
                <AppText variant="trackTitle" heading align="center">No tracks at these tempos</AppText>
                <AppText variant="line" color="textMuted" align="center" style={styles.noneText}>
                    {`No track in this playlist is at any tempo of the pattern.${goesOn}`}
                </AppText>
                <Button title="Edit the pattern" size="medium" onPress={onEditTempos} style={styles.noneAction} />
            </View>
        );
    }
    return (
        <View style={styles.none}>
            <AppText variant="trackTitle" heading align="center" accessibilityLiveRegion="polite">
                {`No tracks between ${tempo} and ${tempo + range} BPM`}
            </AppText>
            <AppText variant="line" color="textMuted" align="center" style={styles.noneText}>
                {closest === null
                    ? `No track in this playlist has a BPM yet.${goesOn}`
                    : `The closest tempo in this playlist is ${closest} BPM.${goesOn}`}
            </AppText>
            {closest !== null && (
                <Button title={`Go to ${closest} BPM`} size="medium" onPress={() => onGoTo(closest)} style={styles.noneAction} />
            )}
            <Button title={`Any tempo, all ${countOf(tracks.length, 'track')}`} variant="quiet" onPress={onAny} style={styles.noneSecond} />
        </View>
    );
};

const styles = StyleSheet.create({
    list: { paddingBottom: spacing.sm },
    skeleton: { flex: 1, overflow: 'hidden' },
    banner: { marginHorizontal: spacing.lg, marginTop: spacing.sm },
    actions: {
        alignItems: 'center',
        backgroundColor: colors.ground,
        columnGap: 6,
        flexDirection: 'row',
        flexWrap: 'wrap',
        minHeight: 52,
        paddingHorizontal: spacing.lg,
        paddingVertical: spacing.xs,
    },
    count: { flexBasis: 80, flexGrow: 1, flexShrink: 1 },
    buttons: { alignItems: 'center', flexDirection: 'row', flexWrap: 'wrap', gap: 6 },
    any: { paddingHorizontal: spacing.sm },
    tip: { paddingHorizontal: spacing.xl, paddingVertical: spacing.md },
    none: { alignItems: 'center', paddingHorizontal: spacing.xxl, paddingTop: spacing.lg },
    noneText: { lineHeight: 22, marginTop: spacing.sm },
    noneAction: { marginTop: spacing.xl },
    noneSecond: { marginTop: spacing.sm },
});
