import React, { useContext, useEffect, useState } from 'react';
import { Pressable, StyleSheet, View } from 'react-native';
import { BpmPill } from '../components/BpmPill';
import { TimerControls } from '../components/TimerControls';
import { PlayPauseButton } from '../components/player/PlayPauseButton';
import { TempoPanel } from '../components/player/TempoPanel';
import { TimeLeft } from '../components/player/TimeLeft';
import { TrackPosition } from '../components/player/TrackPosition';
import { useNowPlayingView } from '../components/player/useNowPlayingView';
import { useRetry } from '../components/player/useRetry';
import { AppText, Artwork, Banner, Card, Icon, IconButton, Message, ScreenContainer, useLargeText } from '../components/ui';
import { NowPlayingContext } from '../context/NowPlayingContext';
import { QueueContext } from '../context/QueueContext';
import { SettingsContext } from '../context/SettingsContext';
import { AppContext } from '../context/SpotifyContext';
import { TempoContext } from '../context/TempoContext';
import { formatSeconds } from '../helpers/format';
import { tempoOf } from '../helpers/tempo';
import { AutoSkipMode } from '../helpers/types';
import { ColorName, MAX_CONTENT_WIDTH, colors, radii, spacing } from '../theme';

/** What is playing, how long it goes on, and everything a teacher changes in the middle of a class. */
/** Coming back to the app, the connection takes a moment. */
const NO_CONTACT_MS = 3000;

/** Mostly the music just plays on then. When it does not, this is why. */
const NoContact = () => {
    const [lasting, setLasting] = useState(false);
    useEffect(() => {
        const timer = setTimeout(() => setLasting(true), NO_CONTACT_MS);
        return () => clearTimeout(timer);
    }, []);
    return lasting ? (
        <AppText variant="secondary" color="textMuted" style={styles.asleep}>
            No contact with the Spotify app. The buttons here wake it.
        </AppText>
    ) : null;
};

export const PlayerScreen = ({ navigation }: any) => {
    const {
        skipToNext, skipToPrevious, skipRest, restStartsTrack, selection, nextTrack, restPattern, tempo,
    } = useContext(NowPlayingContext);
    const { canSkipNext, canSkipPrevious } = useContext(QueueContext);
    const { autoSkipMode, autoSkipTime, bpmRange } = useContext(SettingsContext);
    const { allTempos } = useContext(TempoContext);
    const { retry, retrying } = useRetry();
    const { remoteConnected } = useContext(AppContext);
    const view = useNowPlayingView();
    const largeText = useLargeText();
    const { status, title, artist, track, duration } = view;

    const resting = status === 'resting';
    const disconnected = status === 'disconnected';

    // A tempo can be chosen in another playlist while this track plays on.
    const fromHere = track !== undefined && selection.tracks.some(({ uri }) => uri === track.uri);
    // The screens this opens can be under it already: each gets a new one on
    // top, and Back leads here again.
    const header = (
        <View style={styles.header}>
            <IconButton icon="chevron-down" iconSize={30} label="Close the player" onPress={() => navigation.goBack()} />
            <View accessible style={styles.from}>
                <AppText variant="secondary" color="textMuted" align="center">{track && !fromHere ? 'Next tracks from' : 'Playing from'}</AppText>
                <AppText variant="label" align="center" numberOfLines={1}>{(track && selection.sourceName) || 'Spotify'}</AppText>
            </View>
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
        playing: { label: 'Now playing', color: 'textMuted' as const },
        paused: { label: 'Paused', color: 'textMuted' as const },
        resting: { label: restStartsTrack ? 'Next up' : 'Resting, then it goes on', color: 'info' as const },
        failed: { label: 'Not playing', color: 'warning' as const },
        disconnected: { label: 'Stopped', color: 'warning' as const },
    }[status];

    const editRests = () => navigation.push('RestPattern');
    const footer = disconnected ? undefined : (
        <View style={styles.transport}>
            <IconButton icon="skip-previous" label="Previous track" size={56} iconSize={36} onPress={skipToPrevious} disabled={!canSkipPrevious} />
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
            <IconButton icon="skip-next" label="Next track" size={56} iconSize={36} onPress={skipToNext} disabled={!canSkipNext} />
        </View>
    );

    // While the next track waits for the rest to end, that one is the next up.
    // Nothing follows a track that Spotify plays by itself.
    const showNext = nextTrack !== undefined && track !== undefined && !(resting && restStartsTrack);
    const nextCaption = tempo.mode === 'pattern' && tempo.nextStep !== null && tempo.next !== null
        ? `Next up, tempo ${tempo.nextStep + 1}: ${tempo.next} to ${tempo.next + bpmRange}`
        : 'Next up';

    return (
        <ScreenContainer header={header} footer={footer} contentStyle={styles.content}>
            {disconnected && (
                <Banner
                    stacked
                    title="Lost the connection to Spotify"
                    message="Playback has stopped. Reconnect to carry on where you were."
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
                    message={canSkipNext ? 'Spotify did not start it. Try again, or go on to the next track.' : 'Spotify did not start it.'}
                    actionLabel="Try again"
                    onAction={retry}
                    actionLoading={retrying}
                    style={styles.problem}
                />
            )}

            <View style={styles.track}>
                {!largeText && (
                    <View style={(resting || disconnected) && styles.dimmed}>
                        <Artwork title={title} size={72} radius={radii.control} />
                    </View>
                )}
                <View accessible style={styles.trackText}>
                    <AppText variant="label" color={state.color}>{state.label}</AppText>
                    <AppText variant="trackTitle" numberOfLines={2} maxFontSizeMultiplier={1.5}>{title}</AppText>
                    <AppText variant="line" color="textMuted" numberOfLines={2}>{artist}</AppText>
                </View>
            </View>

            {/* Large text pushes the timer off the screen. The time left stays in sight. */}
            {largeText && !disconnected && <TimeLeft status={status} />}

            <View style={styles.section}>
                <TrackPosition duration={duration} stopped={disconnected} />
                {status === 'playing' && !remoteConnected && <NoContact />}
            </View>

            <View style={styles.section}>
                <TempoPanel
                    view={view}
                    onEditPattern={() => navigation.push('TempoPattern', { tracks: selection.tracks })}
                    onFixTempo={() => navigation.push('Tempo', { parent: track })}
                />
            </View>

            <Card style={[styles.section, styles.timer]}>
                {disconnected ? (
                    <>
                        <AppText variant="label" color="textMuted" heading>Timer</AppText>
                        <AppText variant="body" style={styles.stoppedTimer}>
                            {autoSkipMode === AutoSkipMode.Off
                                ? 'Off. Tracks play to the end.'
                                : `Stopped. ${autoSkipMode === AutoSkipMode.Skip ? 'Auto-skip' : 'Auto-rest'}, play ${formatSeconds(autoSkipTime)}. It starts again when you reconnect.`}
                        </AppText>
                    </>
                ) : (
                    <TimerControls onEditRests={editRests} nextRest={restPattern.nextIndex}>
                        {!largeText && <TimeLeft status={status} />}
                    </TimerControls>
                )}
            </Card>

            {showNext && (
                <View
                    accessible
                    accessibilityLabel={`${nextCaption}: ${nextTrack.name}`}
                    style={styles.next}
                >
                    <Artwork title={nextTrack.name} size={44} />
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
    from: { flex: 1, minWidth: 0 },
    content: { paddingTop: spacing.sm },
    problem: { marginBottom: spacing.lg },
    track: { alignItems: 'center', flexDirection: 'row', gap: spacing.md },
    trackText: { flex: 1, minWidth: 0 },
    dimmed: { opacity: 0.45 },
    section: { marginTop: spacing.md },
    asleep: { marginTop: spacing.xs },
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
