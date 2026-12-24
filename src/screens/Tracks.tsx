import React, { useCallback, useContext, useEffect, useMemo, useRef } from 'react';
import { FlatList, Pressable, StyleSheet, View } from 'react-native';
import { getAnalytics, logEvent } from '@react-native-firebase/analytics';
import { TrackFilterHeader } from '../components/TrackFilterHeader';
import { TrackListItem } from '../components/TrackListItem';
import { useNowPlayingView } from '../components/player/useNowPlayingView';
import { UndoToast } from '../components/UndoToast';
import { useRetry } from '../components/player/useRetry';
import {
    AppText,
    Banner,
    Button,
    Icon,
    IconButton,
    Message,
    ScreenContainer,
    ScreenHeader,
    SectionHeading,
    SkeletonRow,
    useFits,
    useAnnouncement,
    useJustMoved,
    useLargeText,
    useLowWindow,
} from '../components/ui';
import { NowPlayingContext } from '../context/NowPlayingContext';
import { SettingsContext } from '../context/SettingsContext';
import { SetupsContext } from '../context/SetupsContext';
import { planOrder } from '../engine/tempoPlan';
import { DanceChoice, danceOf, danceWindow, trackBars, windowText } from '../helpers/dances';
import { countOf } from '../helpers/format';
import { TempoChoice } from '../helpers/settings';
import { setupInUse, unbroken } from '../helpers/setups';
import { closestTempo, middleTempo, tempoLimits } from '../helpers/tempo';
import { filterByTempo, filterByWindows, queueAfter } from '../helpers/trackSelection';
import { TrackObject } from '../helpers/types';
import { useCurrentRoute } from '../navigation';
import { useDanceTempo } from '../helpers/useDanceTempo';
import { usePlaylistTracks } from '../helpers/usePlaylistTracks';
import { useSettingsNow } from '../helpers/useSettingsNow';
import { useTempoStepper } from '../helpers/useTempoStepper';
import { MIN_TOUCH_SIZE, colors, radii, spacing } from '../theme';

const SKELETON_WIDTHS = [160, 120, 180, 140, 170, 130, 150, 110];

interface Row {
    track: TrackObject;
    /** The step of the tempo pattern it is played for; null under one tempo. */
    step: number | null;
}

/** The list's first item: how many tracks there are, and "Any tempo". It stays in view while the rest scrolls. */
const COUNT = 'count';

/** The most rows to draw before the list is shown. Past these the way to the playing track takes a few steps. */
const MOST_AT_ONCE = 100;

export const TrackScreen = ({ route, navigation }: any) => {
    const { id: playlistId, name }: { id: string; name: string } = route.params.parent;
    const { status, message, tracks, reload } = usePlaylistTracks(playlistId);
    const { selectTrack, playShuffled, playInOrder, chooseTempo, applySettings, selection } = useContext(NowPlayingContext);
    const settings = useContext(SettingsContext);
    const { bpmRange, tempoMode, setTempoMode, tempoPattern, setDanceHalfDouble } = settings;
    const nowPlaying = useNowPlayingView();
    const { retry, retrying } = useRetry();
    const connectionLost = nowPlaying.status === 'disconnected';
    const inFront = useCurrentRoute();
    // The teacher view lies over the player.
    const playerInFront = inFront === 'Player' || inFront === 'Teacher';

    // This playlist as the engine takes it: the queue is built from these
    // tracks, and built again from them when the tempo changes, whether or
    // not this screen is still open.
    const source = useMemo(() => ({ id: playlistId, name, tracks }), [playlistId, name, tracks]);
    const pattern = tempoMode === 'pattern';
    const isDance = tempoMode === 'dance';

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
    const { shown: tempo, cancel, choose, flush } = stepper;
    const { stepper: bars, choice: danceChoice, windows } = useDanceTempo();
    const { flush: flushBars } = bars;
    const pending = isDance ? bars.pending : stepper.pending;
    /** The tracks at the tempo that is on screen: the dance's, or the one that is chosen. */
    const atTempo = useCallback((list: readonly TrackObject[]) => (
        windows ? filterByWindows(list, windows) : filterByTempo(list, tempo, bpmRange)
    ), [windows, tempo, bpmRange]);

    // The saved setup these settings are, until one of them is changed.
    const { setups, lastUsed } = useContext(SetupsContext);
    const inUse = setupInUse(setups, useSettingsNow(tempo, danceChoice.bars), lastUsed[playlistId]);
    const setupName = setups.length === 0 ? undefined : inUse ? `Setup: ${inUse.name}` : null;
    useAnnouncement(setupName ?? '');
    // A double tap on a setup comes back here with its second tap.
    const justBack = useJustMoved(inFront === 'Setups' ? 'setups' : 'tracks');

    // Both buttons with their longest names on one line, in points at normal text size.
    const oneLine = useFits(326, 2 * spacing.lg);
    const largeText = useLargeText();
    const lowWindow = useLowWindow();

    // The order they are played in: the playlist's own until Shuffle is
    // pressed. The engine can know the playlist from an earlier visit; what is
    // new in it since comes last then.
    const shuffled = own && selection.shuffled;
    const inOrder = useMemo(() => {
        if (!shuffled) return tracks;
        const place = new Map(selection.order.map((track, index) => [track.id, index]));
        const placeOf = (track: TrackObject) => place.get(track.id) ?? place.size;
        return [...tracks].sort((a, b) => placeOf(a) - placeOf(b));
    }, [shuffled, tracks, selection.order]);

    const rows = useMemo<Row[]>(() => {
        if (pattern) {
            return planOrder(tracks, tempoPattern, bpmRange);
        }
        if (!own || pending) {
            return atTempo(inOrder).map(track => ({ track, step: null }));
        }
        // A track whose tempo was corrected out of the window stays while it is in the queue.
        const listed = new Set(selection.listed.map(track => track.id));
        const fitting = new Set(atTempo(inOrder));
        return inOrder.filter(track => fitting.has(track) || listed.has(track.id)).map(track => ({ track, step: null }));
    }, [pattern, tracks, inOrder, tempoPattern, bpmRange, own, pending, atTempo, selection.listed]);

    const none = rows.length === 0;
    // With no step of the pattern or no track in the window, the slider being
    // dragged is still under the finger: nothing around it may move.
    const settledNone = none && !pending;
    const active = nowPlaying.status !== 'none';
    const hasButtons = !connectionLost && !settledNone;
    // They come where "Any tempo" and "Go to" were, and the mini-player moves them up, more so with its "Try again".
    const buttonsMoved = useJustMoved(status !== 'loaded' || tracks.length === 0 ? null : hasButtons ? `there ${active} ${nowPlaying.status === 'failed'}` : 'gone');

    const data = useMemo<(Row | typeof COUNT)[]>(() => [COUNT, ...rows], [rows]);

    // Opened while one of its tracks plays, the list shows where that is.
    // Once: after that the list is the user's to move.
    const listRef = useRef<FlatList<Row | typeof COUNT>>(null);
    const toPlayingRef = useRef(true);
    const countHeightRef = useRef(0);
    const playingAt = rows.findIndex(({ track }) => track.uri === nowPlaying.uri);
    const showPlaying = () => {
        if (!toPlayingRef.current) return;
        toPlayingRef.current = false;
        // The first one is under the controls already.
        if (playingAt < 1) return;
        listRef.current?.scrollToIndex({ index: playingAt + 1, viewOffset: countHeightRef.current, animated: false });
    };
    // Too far down to be known yet: as far as it goes now, and again when more is there.
    const latestShowRef = useRef(showPlaying);
    useEffect(() => {
        latestShowRef.current = showPlaying;
    });
    const retryRef = useRef<ReturnType<typeof setTimeout> | undefined>(undefined);
    useEffect(() => () => clearTimeout(retryRef.current), []);
    const onTooFar = ({ averageItemLength, highestMeasuredFrameIndex }: { averageItemLength: number; highestMeasuredFrameIndex: number }) => {
        toPlayingRef.current = true;
        listRef.current?.scrollToOffset({ offset: averageItemLength * highestMeasuredFrameIndex, animated: false });
        clearTimeout(retryRef.current);
        retryRef.current = setTimeout(() => latestShowRef.current(), 100);
    };
    const leaveList = () => {
        toPlayingRef.current = false;
    };

    const playFrom = useCallback((index: number) => {
        const picked = rows[index];
        if (!picked) return;
        // A tempo that was pressed a moment ago is what these rows show; the
        // pick takes it along.
        cancel();
        flushBars();
        const listed = rows.map(row => row.track);
        if (pattern) {
            selectTrack(picked.track, source, [], own ? selection.tempo : null, listed, picked.step);
        } else {
            // A track whose tempo was corrected out of the window is still in the
            // list while it is in the queue. It is not played from here again.
            const fitting = new Set(atTempo(listed).concat(picked.track).map(track => track.id));
            const queue = queueAfter(listed, index).filter(track => fitting.has(track.id));
            selectTrack(picked.track, source, queue, isDance && !own ? null : tempo, listed.filter(track => fitting.has(track.id)));
        }
    }, [rows, cancel, flushBars, pattern, isDance, selectTrack, source, own, selection.tempo, tempo, atTempo]);

    const onPressTrack = useCallback((_track: TrackObject, index: number) => {
        playFrom(index);
        logEvent(getAnalytics(), 'click_track');
    }, [playFrom]);

    const onCorrectBpm = useCallback((track: TrackObject) => navigation.navigate('Tempo', { parent: track }), [navigation]);

    const onPlay = () => {
        // A tempo that was pressed a moment ago counts.
        cancel();
        flushBars();
        playInOrder(source, tempo);
        logEvent(getAnalytics(), 'play');
    };

    const onShuffle = () => {
        cancel();
        flushBars();
        playShuffled(source, tempo);
        logEvent(getAnalytics(), 'shuffle');
    };

    const onSlideEnd = (value: number) => {
        choose(value);
        logEvent(getAnalytics(), 'set_tempo', { value });
    };

    const onChangeMode = (mode: TempoChoice) => {
        flush();
        flushBars();
        setTempoMode(mode);
        logEvent(getAnalytics(), 'set_tempo_mode', { mode });
    };

    const onAnyTempo = () => {
        cancel();
        if (isDance) {
            bars.cancel();
            setTempoMode('single');
            // What another playlist plays, and its tempo, is not changed from here.
            if (own) applySettings({ ...settings, tempoMode: 'single' }, { tempo: null, source });
            return;
        }
        chooseTempo(null, source);
    };

    const editTempos = () => navigation.navigate('TempoPattern', { tracks });
    const chooseDance = () => {
        // Bars that wait to be stored belong to the dance of now, not to the next one.
        flushBars();
        navigation.navigate('Dances', { tracks });
    };
    const editRests = () => navigation.navigate('RestPattern');
    const openSetups = () => {
        // A tempo that was pressed a moment ago counts.
        flush();
        flushBars();
        navigation.navigate('Setups', { parent: { id: playlistId, name }, tracks });
    };

    const header = (
        <>
            <ScreenHeader
                title={name}
                subtitle={largeText ? undefined : setupName}
                variant="compact"
                onBack={() => navigation.goBack()}
                backLabel="Back to playlists"
                actions={(
                    <>
                        {/* A setup is for the tracks, so it waits for them. Large text leaves no room for it here. */}
                        {!largeText && (
                            <Button title="Setups" icon="bookmark-outline" variant="tonal" size="compact" onPress={openSetups} disabled={status !== 'loaded' || tracks.length === 0} />
                        )}
                        <IconButton icon="tune-variant" label="Settings" onPress={() => navigation.navigate('Settings')} />
                    </>
                )}
            />
            {/* Not in the list, which can be scrolled away from it: here the mini-player leaves "Reconnect" to this. */}
            {connectionLost && (
                <Banner
                    title="Lost the connection to Spotify"
                    // It would leave no room for the list then. The mini-player names the track.
                    brief={largeText || lowWindow}
                    message={`Playback has stopped. Reconnect to play ${nowPlaying.title}.`}
                    actionLabel="Reconnect"
                    onAction={retry}
                    actionLoading={retrying}
                    // The player says it too.
                    silent={playerInFront}
                    style={styles.banner}
                />
            )}
        </>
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

    const total = countOf(tracks.length, 'track');
    const moving = nowPlaying.status === 'playing' || nowPlaying.status === 'starting';
    const standing = nowPlaying.status === 'paused' || nowPlaying.status === 'resting';

    const countText = () => {
        if (pattern) {
            return `${rows.length} of ${total}, ${shuffled && nowPlaying.track !== undefined ? 'shuffled' : 'in pattern order'}`;
        }
        const of = tempo === null && !isDance ? total : `${rows.length} of ${total}`;
        if (connectionLost && isDance) return `${of} · ${danceOf(danceChoice.dance).name}`;
        if (connectionLost && tempo !== null) return `${of} · ${tempo} to ${tempo + bpmRange} BPM`;
        return shuffled && rows.length > 1 ? `${of}, shuffled` : of;
    };

    const showsAny = !connectionLost && !pattern && (isDance || tempo !== null) && !none;
    const count = (
        <View
            testID="list-count"
            onLayout={({ nativeEvent }) => {
                countHeightRef.current = nativeEvent.layout.height;
            }}
            style={styles.count}
        >
            <AppText variant="secondary" color="textMuted" accessibilityLiveRegion="polite" style={styles.fill}>{countText()}</AppText>
            {showsAny && <Button title="Any tempo" variant="quiet" size="compact" onPress={onAnyTempo} style={styles.any} />}
        </View>
    );

    // It is also the way back from Shuffle.
    const playName = shuffled ? 'Play in order' : active ? 'Play from top' : 'Play';
    // Under the list, so that they are in reach wherever it is. Once something
    // is on, both of them take its place, and say so.
    const footer = !hasButtons ? undefined : (
        <View pointerEvents={buttonsMoved || justBack ? 'none' : 'auto'} style={[styles.buttons, !oneLine && styles.stacked]}>
            <Button title={playName} icon="play" size="compact" onPress={onPlay} disabled={none} accessibilityLabel={shuffled ? playName : 'Play from top'} style={styles.button} />
            <Button title={active ? 'Shuffle and restart' : 'Shuffle'} icon="shuffle-variant" variant="tonal" size="compact" onPress={onShuffle} disabled={none} style={styles.button} />
        </View>
    );

    return (
        <ScreenContainer scroll={false} padded={false} header={header} footer={footer}>
            <FlatList<Row | typeof COUNT>
                ref={listRef}
                // Down to the playing track at once, so that the list can open there.
                initialNumToRender={Math.min(MOST_AT_ONCE, Math.max(10, playingAt + 12))}
                testID="tracks"
                pointerEvents={justBack ? 'none' : 'auto'}
                onContentSizeChange={showPlaying}
                onScrollToIndexFailed={onTooFar}
                onScrollBeginDrag={leaveList}
                data={data}
                keyExtractor={item => (item === COUNT ? COUNT : item.track.id)}
                // The controls above the list are 0, when they are there.
                stickyHeaderIndices={connectionLost ? [0] : [1]}
                contentContainerStyle={styles.list}
                ListHeaderComponent={connectionLost ? undefined : (
                    <>
                        {largeText && (
                            <Pressable
                                onPress={openSetups}
                                accessibilityRole="button"
                                accessibilityLabel={['Setups', inUse?.name].filter(Boolean).join(', in use: ')}
                                style={({ pressed }) => [styles.setups, pressed && styles.pressed]}
                            >
                                <Icon name="bookmark-outline" />
                                {/* One line whatever the name is, so that the buttons under it stay. */}
                                <AppText variant="rowTitle" numberOfLines={1} style={styles.fill}>{setupName ?? 'Setups'}</AppText>
                                <Icon name="chevron-right" />
                            </Pressable>
                        )}
                        <TrackFilterHeader
                            stepper={stepper}
                            limits={limits}
                            bars={bars}
                            onChooseDance={chooseDance}
                            onChangeMode={onChangeMode}
                            onSlideEnd={onSlideEnd}
                            onEditTempos={editTempos}
                            onEditRests={editRests}
                            showTimer={!settledNone}
                        />
                    </>
                )}
                renderItem={({ item, index }) => (item === COUNT ? count : (
                    <TrackListItem
                        item={item.track}
                        index={index - 1}
                        step={item.step}
                        bars={isDance ? trackBars(item.track.tempo, danceChoice) : null}
                        playing={nowPlaying.uri === item.track.uri && moving}
                        paused={nowPlaying.uri === item.track.uri && standing}
                        onPress={onPressTrack}
                        onCorrectBpm={onCorrectBpm}
                    />
                ))}
                ListFooterComponent={none && isDance ? (
                    <NoDanceTracks
                        tracks={tracks}
                        choice={danceChoice}
                        carriesOn={active}
                        onHalfDouble={() => setDanceHalfDouble(true)}
                        onChooseDance={chooseDance}
                        onAny={onAnyTempo}
                    />
                ) : none ? (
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
                        Wrong BPM on a track? Hold its row to correct it.
                    </AppText>
                )}
            />
            {/* A tempo that was pressed a moment ago went with the choice that is undone. */}
            <UndoToast hidden={connectionLost} onUndo={cancel} />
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

interface NoDanceTracksProps {
    tracks: TrackObject[];
    choice: DanceChoice;
    carriesOn: boolean;
    onHalfDouble: () => void;
    onChooseDance: () => void;
    onAny: () => void;
}

/** No track has the tempo of the dance. It may be saved at half or double that. */
const NoDanceTracks = ({ tracks, choice, carriesOn, onHalfDouble, onChooseDance, onAny }: NoDanceTracksProps) => {
    const others = choice.halfDouble ? [] : [
        { factor: 0.5, name: 'half that' },
        { factor: 2, name: 'double that' },
    ].flatMap(({ factor, name }) => {
        const window = danceWindow(choice, factor);
        const count = filterByWindows(tracks, [window]).length;
        return count > 0 ? [`${countOf(count, 'track')} ${count === 1 ? 'is' : 'are'} saved at ${name}, ${windowText(window)}.`] : [];
    });
    const { min, max } = danceWindow(choice);
    const closest = closestTempo(tracks, min, max - min);
    const texts = [
        ...(others.length > 0 ? others : [closest === null ? 'No track in this playlist has a BPM yet.' : `The closest tempo in this playlist is ${closest} BPM, ${trackBars(closest, choice)} bars a minute.`]),
        ...(carriesOn ? ['What is playing now carries on.'] : []),
    ];
    return (
        <View style={styles.none}>
            <AppText variant="trackTitle" heading align="center" accessibilityLiveRegion="polite">
                {`No tracks at ${windowText(danceWindow(choice))}`}
            </AppText>
            <AppText variant="line" color="textMuted" align="center" style={styles.noneText}>{unbroken(texts.join(' '))}</AppText>
            {others.length > 0
                ? <Button title="Include those too" size="medium" onPress={onHalfDouble} style={styles.noneAction} />
                : <Button title="Choose another dance" size="medium" onPress={onChooseDance} style={styles.noneAction} />}
            <Button title={`Any tempo, all ${countOf(tracks.length, 'track')}`} variant="quiet" onPress={onAny} style={styles.noneSecond} />
        </View>
    );
};

const styles = StyleSheet.create({
    list: { paddingBottom: spacing.sm },
    skeleton: { flex: 1, overflow: 'hidden' },
    banner: { marginHorizontal: spacing.lg, marginTop: spacing.sm },
    count: {
        alignItems: 'center',
        backgroundColor: colors.ground,
        flexDirection: 'row',
        // As high as with "Any tempo" in it.
        minHeight: MIN_TOUCH_SIZE,
        paddingHorizontal: spacing.lg,
    },
    fill: { flex: 1 },
    setups: {
        alignItems: 'center',
        backgroundColor: colors.border,
        borderRadius: radii.control,
        flexDirection: 'row',
        gap: spacing.sm,
        marginHorizontal: spacing.lg,
        marginTop: spacing.sm,
        minHeight: 52,
        paddingHorizontal: spacing.md,
    },
    pressed: { opacity: 0.6 },
    buttons: {
        borderTopColor: colors.raised,
        borderTopWidth: 1,
        flexDirection: 'row',
        gap: spacing.sm,
        paddingHorizontal: spacing.lg,
        paddingVertical: spacing.sm,
    },
    // Decided by the window and not by the names, which change when something starts to play.
    stacked: { flexDirection: 'column' },
    button: { flexGrow: 1 },
    any: { paddingHorizontal: spacing.sm },
    tip: { paddingHorizontal: spacing.xl, paddingVertical: spacing.md },
    none: { alignItems: 'center', paddingHorizontal: spacing.xxl, paddingTop: spacing.lg },
    noneText: { lineHeight: 22, marginTop: spacing.sm },
    noneAction: { marginTop: spacing.xl },
    noneSecond: { marginTop: spacing.sm },
});
