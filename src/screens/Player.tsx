import React, { useContext } from 'react';
import { Pressable, StyleSheet, View } from 'react-native';
import { BpmPill } from '../components/BpmPill';
import { TIMER_OFF, TimerControls } from '../components/TimerControls';
import { usePatternNow } from '../components/pattern/usePattern';
import { PlayPauseButton } from '../components/player/PlayPauseButton';
import { TempoPanel } from '../components/player/TempoPanel';
import { TimeLeft } from '../components/player/TimeLeft';
import { TrackPosition } from '../components/player/TrackPosition';
import { useNoContact } from '../components/player/useNoContact';
import { useNowPlayingView } from '../components/player/useNowPlayingView';
import { useRetry } from '../components/player/useRetry';
import { SpotifyLink } from '../components/spotify/SpotifyLink';
import { SpotifyLogo } from '../components/spotify/SpotifyLogo';
import { useTeacherRoom } from '../components/teacher/useTeacherRoom';
import { AppText, Artwork, Banner, Button, Card, Icon, IconButton, Message, Reserved, ScreenContainer, useJustMoved, useLargeText, useLowWindow, useWindowControls } from '../components/ui';
import { NowPlayingContext } from '../context/NowPlayingContext';
import { QueueContext } from '../context/QueueContext';
import { SettingsContext } from '../context/SettingsContext';
import { AppContext } from '../context/SpotifyContext';
import { TempoContext } from '../context/TempoContext';
import { formatSeconds } from '../helpers/format';
import { stepWindow } from '../helpers/patternTexts';
import { coverUrlOf } from '../helpers/playlists';
import { trackPlace } from '../helpers/spotifyLinks';
import { tempoOf } from '../helpers/tempo';
import { useCurrentRoute } from '../navigation';
import { ColorName, MAX_CONTENT_WIDTH, colors, radii, spacing } from '../theme';

/** What is playing, how long it goes on, and everything a teacher changes in the middle of a class. */
export const PlayerScreen = ({ navigation }: any) => {
    const {
        skipToNext, skipToPrevious, skipRest, restStartsTrack, selection, nextTrack, restPattern,
    } = useContext(NowPlayingContext);
    const { canSkipNext, canSkipPrevious } = useContext(QueueContext);
    const { timerMode, autoSkipTime, bpmRange } = useContext(SettingsContext);
    const { allTempos } = useContext(TempoContext);
    const { retry, retrying } = useRetry();
    const { remoteConnected } = useContext(AppContext);
    const view = useNowPlayingView();
    const pattern = usePatternNow();
    // "Done" of a screen over this one lies over Pause and Next: its second tap is not for those.
    const justBack = useJustMoved(useCurrentRoute() ?? '');
    const largeText = useLargeText();
    const teacherRoom = useTeacherRoom();
    const controls = useWindowControls();
    const { status, title, artist, track, duration } = view;
    // Large text and a low window push the timer off the screen. The time left stays in sight.
    const lowWindow = useLowWindow();
    const timeFirst = largeText || lowWindow;
    const noContact = useNoContact(status === 'playing' && !remoteConnected);

    const resting = status === 'resting';
    /** The next track waits for the rest to end. */
    const waiting = resting && restStartsTrack;
    const disconnected = status === 'disconnected';

    // A tempo can be chosen in another playlist while this track plays on.
    const fromHere = track !== undefined && selection.tracks.some(({ uri }) => uri === track.uri);
    // The screens this opens can be under it already: each gets a new one on
    // top, and Back leads here again.
    const header = (
        <View style={[styles.header, teacherRoom && styles.wideHeader, controls > 0 && { paddingLeft: controls }]}>
            <IconButton icon="chevron-down" iconSize={30} label="Close the player" onPress={() => navigation.goBack()} />
            <View accessible style={styles.from}>
                <AppText variant="secondary" color="textMuted" align="center">{track && !fromHere ? 'Next tracks from' : 'Playing from'}</AppText>
                <AppText variant="label" align="center" numberOfLines={1}>{(track && selection.sourceName) || 'Spotify'}</AppText>
            </View>
            {teacherRoom && (
                <Button
                    title="Teacher view"
                    icon="human-male-board"
                    variant="tonal"
                    size="small"
                    accessibilityHint="The tempo and the time left, large enough to read from across the room"
                    onPress={() => navigation.push('Teacher')}
                />
            )}
            <IconButton icon="tune-variant" label="Settings" onPress={() => navigation.push('Settings')} />
        </View>
    );

    if (status === 'none') {
        return (
            <ScreenContainer scroll={false} padded={false} header={header}>
                <Message
                    icon="music-note-off-outline"
                    title="Nothing is playing"
                    text="Pick a track in one of your playlists."
                    action="Back"
                    onAction={() => navigation.goBack()}
                />
            </ScreenContainer>
        );
    }

    const state: { label: string; color: ColorName } = {
        starting: { label: 'Starting', color: 'textMuted' as const },
        // Mostly the music just plays on then. When it does not, this is why.
        playing: { label: noContact ? 'No contact with Spotify' : 'Now playing', color: 'textMuted' as const },
        paused: { label: 'Paused', color: 'textMuted' as const },
        resting: { label: restStartsTrack ? 'Next up' : 'Resting', color: 'info' as const },
        failed: { label: 'Not playing', color: 'warning' as const },
        disconnected: { label: 'Stopped', color: 'warning' as const },
    }[status];

    const editRests = () => navigation.push('RestPattern');
    const footer = disconnected ? undefined : (
        <View pointerEvents={justBack ? 'none' : 'auto'} style={styles.transport}>
            <IconButton icon="skip-previous" label="Previous track" size={56} iconSize={36} onPress={skipToPrevious} disabled={!canSkipPrevious} />
            <View style={styles.main}>
                {resting ? (
                    <Pressable
                        onPress={skipRest}
                        accessibilityRole="button"
                        accessibilityLabel={restStartsTrack ? 'Start the next track now' : 'Start the music now'}
                        style={({ pressed }) => [styles.startNow, pressed && styles.pressed]}
                    >
                        <Icon name="play" size={30} color="onLight" />
                        <AppText variant="button" color="onLight" maxFontSizeMultiplier={1.6}>Start now</AppText>
                    </Pressable>
                ) : (
                    <PlayPauseButton status={status} size={72} iconSize={38} />
                )}
            </View>
            {/* While the next track waits, "Start now" is what Next would do. */}
            <Reserved shown={!waiting}>
                <IconButton icon="skip-next" label="Next track" size={56} iconSize={36} onPress={skipToNext} disabled={waiting || !canSkipNext} />
            </Reserved>
        </View>
    );

    // While the next track waits for the rest to end, that one is the next up.
    // Nothing follows a track that Spotify plays by itself.
    const showNext = nextTrack !== undefined && track !== undefined && !waiting;
    const nextPlace = pattern?.nextPlace;
    const nextWindow = nextPlace && stepWindow(nextPlace.step, bpmRange, pattern.names);
    const nextCaption = nextPlace ? `Next up · step ${nextPlace.index + 1}${nextWindow ? `: ${nextWindow}` : ''}` : 'Next up';

    return (
        <ScreenContainer header={header} footer={footer} contentStyle={styles.content}>
            {disconnected && (
                <Banner
                    stacked
                    title="Lost the connection to Spotify"
                    message={`Playback has stopped. Reconnect to play ${title}.`}
                    actionLabel="Reconnect"
                    onAction={retry}
                    actionLoading={retrying}
                    style={styles.problem}
                />
            )}
            {status === 'failed' && (
                <Banner
                    stacked
                    title={`Couldn't play ${title}`}
                    message="Spotify did not start it."
                    actionLabel="Try again"
                    onAction={retry}
                    otherLabel={canSkipNext ? 'Next track' : undefined}
                    onOther={skipToNext}
                    actionLoading={retrying}
                    style={styles.problem}
                />
            )}

            <View style={styles.track}>
                {!largeText && (
                    <Artwork title={title} uri={coverUrlOf(view, 72)} size={72} />
                )}
                <View style={styles.trackText}>
                    <View style={styles.trackLine}>
                        <AppText variant="label" color={state.color} numberOfLines={1} style={styles.fill}>{state.label}</AppText>
                        <SpotifyLogo />
                    </View>
                    {/* One line each, whatever their length: the buttons under them must not move with the track. */}
                    <AppText variant="trackTitle" numberOfLines={1} maxFontSizeMultiplier={1.5}>{title}</AppText>
                    <View style={styles.trackLine}>
                        <AppText variant="line" color="textMuted" numberOfLines={1} style={styles.fill}>{artist}</AppText>
                        <SpotifyLink variant="words" place={trackPlace(view.uri)} what="this track" />
                    </View>
                </View>
            </View>

            {timeFirst && !disconnected && <TimeLeft status={status} margins={48} />}

            <View style={styles.section}>
                <TrackPosition duration={duration} stopped={disconnected} waiting={waiting} />
            </View>

            <View style={styles.section}>
                <TempoPanel
                    view={view}
                    onEditPattern={() => navigation.push('TempoPattern', { tracks: selection.tracks })}
                    onEditTrack={() => navigation.push('Tempo', { parent: track })}
                />
            </View>

            <Card style={[styles.section, styles.timer]}>
                {disconnected ? (
                    <>
                        <AppText variant="label" color="textMuted" heading>Timer</AppText>
                        <AppText variant="body" style={styles.stoppedTimer}>
                            {timerMode === 'off'
                                ? TIMER_OFF
                                : `Stopped. ${timerMode === 'skip' ? 'Auto-skip' : 'Auto-rest'}, play ${formatSeconds(autoSkipTime)}. It starts again when you reconnect.`}
                        </AppText>
                    </>
                ) : (
                    <TimerControls onEditRests={editRests} nextRest={restPattern.nextIndex}>
                        {!timeFirst && <TimeLeft status={status} margins={80} />}
                    </TimerControls>
                )}
            </Card>

            {showNext && (
                <View
                    accessible
                    accessibilityLabel={`${nextCaption}: ${nextTrack.name}`}
                    style={styles.next}
                >
                    <Artwork title={nextTrack.name} uri={coverUrlOf(nextTrack, 44)} size={44} />
                    <View style={styles.trackText}>
                        <AppText variant="secondary" color="textMuted">{nextCaption}</AppText>
                        <AppText variant="rowTitle" numberOfLines={2}>{nextTrack.name}</AppText>
                    </View>
                    <BpmPill tempo={tempoOf(nextTrack, allTempos)} />
                </View>
            )}
        </ScreenContainer>
    );
};

const styles = StyleSheet.create({
    header: { alignItems: 'center', flexDirection: 'row', minHeight: 48, paddingHorizontal: spacing.sm },
    wideHeader: { columnGap: spacing.sm, minHeight: 60 },
    from: { flex: 1, minWidth: 0 },
    content: { paddingTop: spacing.sm },
    problem: { marginBottom: spacing.lg },
    track: { alignItems: 'center', flexDirection: 'row', gap: spacing.md },
    trackText: { flex: 1, minWidth: 0 },
    trackLine: { alignItems: 'center', columnGap: spacing.md, flexDirection: 'row' },
    fill: { flex: 1 },
    section: { marginTop: spacing.md },
    timer: { paddingBottom: spacing.xs, paddingTop: spacing.sm },
    stoppedTimer: { marginTop: spacing.xs },
    next: { alignItems: 'center', flexDirection: 'row', gap: spacing.md, marginTop: spacing.sm, minHeight: 56 },
    transport: {
        alignItems: 'center',
        alignSelf: 'center',
        borderTopColor: colors.raised,
        borderTopWidth: 1,
        flexDirection: 'row',
        justifyContent: 'space-evenly',
        maxWidth: MAX_CONTENT_WIDTH,
        paddingHorizontal: spacing.lg,
        paddingVertical: spacing.sm,
        width: '100%',
    },
    // As wide for one button as for the other, so that those beside it stay.
    main: { alignItems: 'center', flex: 1, maxWidth: 240 },
    startNow: {
        alignItems: 'center',
        backgroundColor: colors.info,
        borderRadius: radii.full,
        flexDirection: 'row',
        flexShrink: 1,
        gap: spacing.sm,
        minHeight: 72,
        paddingHorizontal: spacing.xl,
    },
    pressed: { opacity: 0.75 },
});
