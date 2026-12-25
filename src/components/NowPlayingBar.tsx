import React, { useContext } from 'react';
import { Pressable, StyleSheet, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { getAnalytics, logEvent } from '@react-native-firebase/analytics';
import { NowPlayingContext, TimeLeftContext } from '../context/NowPlayingContext';
import { QueueContext } from '../context/QueueContext';
import { SettingsContext } from '../context/SettingsContext';
import { AppContext } from '../context/SpotifyContext';
import { formatClock } from '../helpers/format';
import { shortPlaceText } from '../helpers/patternTexts';
import { coverUrlOf } from '../helpers/playlists';
import { navigationRef, useCurrentRoute } from '../navigation';
import { colors, radii, spacing } from '../theme';
import { PauseProgressBar } from './PauseProgressBar';
import { SpotifyLogo } from './spotify/SpotifyLogo';
import { PlayPauseButton } from './player/PlayPauseButton';
import { useNowPlayingView } from './player/useNowPlayingView';
import { useRetry } from './player/useRetry';
import { AppText, Artwork, Button, IconButton, Reserved, Toast, useFits, useJustMoved } from './ui';

/** The mini-player, under every screen but the player itself and the teacher view. */
export const NowPlayingBar = () => {
    const { isConnected } = useContext(AppContext);
    const { countdownEndsWith, restStartsTrack, skipToNext, skipRest, tempo } = useContext(NowPlayingContext);
    const { timeLeft, restTimeLeft } = useContext(TimeLeftContext);
    const { canSkipNext } = useContext(QueueContext);
    const { retry, retrying } = useRetry();
    const view = useNowPlayingView();
    const route = useCurrentRoute();
    // Android, on its side: App only clears the bottom there.
    const { left, right } = useSafeAreaInsets();
    const { patternSteps } = useContext(SettingsContext);
    // "No connection" and "Reconnect" on one line, also while that turns.
    const beside = useFits(170, 147);
    // It comes up where something else was pressed.
    const justCame = useJustMoved(view.status === 'none' ? 'gone' : view.status === 'failed' ? 'with a message' : 'there');

    if (!isConnected || view.status === 'none' || route === 'Player' || route === 'Teacher') {
        return null;
    }

    const { status, title, artist } = view;
    const resting = status === 'resting';
    const disconnected = status === 'disconnected';
    // The track list has a banner with it.
    const reconnect = disconnected && route !== 'Tracks'
        ? <Button title="Reconnect" size="compact" onPress={retry} loading={retrying} style={!beside && styles.reconnectUnder} />
        : null;

    const openPlayer = () => {
        if (navigationRef.isReady()) navigationRef.navigate('Player');
        logEvent(getAnalytics(), 'show_fullscreen');
    };

    /** What the timer is about to do, in a few words. */
    const timer = () => {
        if (timeLeft === null || countdownEndsWith === null || countdownEndsWith === 'repeat') return null;
        return `${countdownEndsWith === 'nextTrack' ? 'Next' : 'Rest'} in ${formatClock(timeLeft)}`;
    };

    const timeLeftText = resting ? `Resting ${formatClock(restTimeLeft ?? 0)}` : status === 'playing' ? timer() : null;
    const firstLine = timeLeftText ?? title;
    const waiting = resting && restStartsTrack;
    // Last on its line: a long title may cut it off, never the other way round.
    const place = tempo.place ? ` · ${shortPlaceText(tempo.place, patternSteps.every(({ count }) => count === 1))}` : '';
    const secondLine = {
        none: '',
        starting: `Starting · ${artist}`,
        playing: `${timeLeftText === null ? artist : title}${place}`,
        paused: `Paused · ${artist}`,
        resting: restStartsTrack ? `Next: ${title}` : `Then on with ${title}`,
        failed: `Couldn't play it · ${artist}`,
        disconnected: `No connection · ${artist}`,
    }[status];

    return (
        <View pointerEvents={justCame ? 'none' : 'auto'} style={[styles.container, { marginLeft: left, marginRight: right }]}>
            {status === 'failed' && (
                <Toast
                    message={retrying ? `Trying ${title} again` : `Couldn't play ${title}`}
                    actionLabel={retrying ? undefined : 'Try again'}
                    onAction={retry}
                    style={styles.toast}
                />
            )}
            <View style={styles.bar}>
                <PauseProgressBar height={3} style={styles.progress} />
                <View style={styles.row}>
                    <Pressable
                        onPress={openPlayer}
                        accessibilityRole="button"
                        accessibilityLabel={`Open the player. ${firstLine}. ${secondLine}`}
                        style={({ pressed }) => [styles.track, pressed && styles.pressed]}
                    >
                        <Artwork title={title} uri={coverUrlOf(view, 44)} size={44} />
                        <View style={styles.text}>
                            {/* Beside the buttons there is no room for very large text, and the
                                time left must never be what is cut off. */}
                            <AppText
                                variant={timeLeftText !== null ? 'trackTitle' : 'rowTitle'}
                                color={resting ? 'info' : 'text'}
                                numberOfLines={1}
                                maxFontSizeMultiplier={1.5}
                                adjustsFontSizeToFit={timeLeftText !== null}
                                minimumFontScale={0.45}
                            >
                                {firstLine}
                            </AppText>
                            <AppText variant="secondary" color="textMuted" numberOfLines={1} maxFontSizeMultiplier={1.5}>{secondLine}</AppText>
                        </View>
                        <SpotifyLogo icon style={styles.logo} />
                    </Pressable>
                    {beside && reconnect}
                    {!disconnected && (
                        <>
                            {resting
                                ? <IconButton icon="play" label={waiting ? 'Start the next track now' : 'Start the music now'} variant="rest" onPress={skipRest} />
                                : <PlayPauseButton status={status} size={44} iconSize={24} />}
                            {/* While the next track waits, "start" is what Next would do. */}
                            <Reserved shown={!waiting}>
                                <IconButton icon="skip-next" label="Next track" iconSize={28} onPress={skipToNext} disabled={waiting || !canSkipNext} />
                            </Reserved>
                        </>
                    )}
                </View>
                {!beside && reconnect}
            </View>
        </View>
    );
};

const styles = StyleSheet.create({
    container: { backgroundColor: colors.ground, paddingBottom: spacing.xs, paddingHorizontal: spacing.sm, paddingTop: spacing.xs },
    toast: { marginBottom: spacing.sm, marginHorizontal: spacing.sm },
    bar: { backgroundColor: colors.border, borderRadius: radii.card, overflow: 'hidden' },
    progress: { borderRadius: 0 },
    row: { alignItems: 'center', flexDirection: 'row', gap: spacing.xs, minHeight: 64, paddingHorizontal: 10 },
    track: { alignItems: 'center', flex: 1, flexDirection: 'row', gap: spacing.md, minHeight: 64, paddingVertical: spacing.xs },
    text: { flex: 1, minWidth: 0 },
    logo: { marginRight: 6 },
    pressed: { opacity: 0.7 },
    // Beside it, large text would leave no room for what happened.
    reconnectUnder: { marginBottom: 10, marginHorizontal: 10 },
});
