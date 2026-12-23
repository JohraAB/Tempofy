import React, { useContext } from 'react';
import { StyleSheet, View } from 'react-native';
import { NowPlayingContext, TimeLeftContext } from '../../context/NowPlayingContext';
import { SettingsContext } from '../../context/SettingsContext';
import { REST_PATTERN_LIMITS } from '../../engine/patterns';
import { formatClock, formatSeconds } from '../../helpers/format';
import { AutoSkipMode } from '../../helpers/types';
import { ColorName, spacing } from '../../theme';
import { PauseProgressBar } from '../PauseProgressBar';
import { AppText, Button } from '../ui';
import { NowPlayingStatus } from './useNowPlayingView';

/** How much "+15 s" adds to a rest, in ms. */
const MORE_REST = 15000;

/** The time left of this part or of this rest: the number a teacher looks for from across the room. */
export const TimeLeft = ({ status }: { status: NowPlayingStatus }) => {
    const {
        countdownEndsWith, restStartsTrack, extendRest, cancelAutoResume, nextTrack, restPattern,
    } = useContext(NowPlayingContext);
    const { timeLeft, restTimeLeft } = useContext(TimeLeftContext);
    const { autoSkipMode, autoSkipTime } = useContext(SettingsContext);

    if (status === 'resting') {
        const left = restTimeLeft ?? 0;
        return (
            <View style={styles.container}>
                <View style={styles.row}>
                    <Clock
                        label={restStartsTrack ? 'Resting. Next track starts in' : 'Resting. Goes on in'}
                        value={formatClock(left)}
                        color="info"
                    />
                    <Button
                        title="+15 s"
                        variant="tonal"
                        accessibilityLabel="Rest 15 seconds longer"
                        disabled={left >= REST_PATTERN_LIMITS.maxLength}
                        onPress={() => extendRest(MORE_REST)}
                    />
                </View>
                <PauseProgressBar style={styles.bar} />
                <Button
                    title="Stay paused"
                    variant="quiet"
                    accessibilityHint="The music stays off after this rest, until you press Play"
                    onPress={cancelAutoResume}
                    style={styles.stay}
                />
            </View>
        );
    }

    // A track that could not be played has no time to run out.
    if (autoSkipMode === AutoSkipMode.Off || status === 'failed') {
        return null;
    }

    // Both timers come to a rest first. What follows it is the difference.
    const restNext = () => {
        const { lengths, nextLength } = restPattern;
        const then = countdownEndsWith === 'rest' ? 'same track' : 'next track';
        if (lengths.every(length => length === lengths[0])) return `Rest, then ${then}, in`;
        const long = nextLength === Math.max(...lengths);
        return `${long ? 'Long rest' : 'Rest'} of ${formatSeconds(nextLength)}, then ${then}, in`;
    };

    const label = () => {
        if (status === 'paused') return 'Timer paused';
        if (status === 'starting') return 'Starting the track';
        if (countdownEndsWith !== 'rest' && !nextTrack) return 'Last track. Stops in';
        return restNext();
    };

    // No countdown: the last track plays on with nothing after it, or the
    // music is not Tempofy's.
    const running = timeLeft !== null && countdownEndsWith !== null && countdownEndsWith !== 'repeat';
    if (!running && status === 'playing') {
        return (
            <AppText variant="secondary" color="textMuted" style={styles.note}>
                The timer starts with the next track you play from a playlist.
            </AppText>
        );
    }
    // Paused after the last track, or with music of Spotify's own.
    if (!running && status === 'paused') return null;
    const standing = status !== 'playing';
    return (
        <View style={styles.container}>
            <Clock
                label={label()}
                // Until there is a countdown: what it is going to start from.
                value={formatClock(running ? timeLeft : autoSkipTime)}
                color={standing ? 'textSubtle' : countdownEndsWith === 'rest' ? 'info' : 'link'}
            />
            <PauseProgressBar style={styles.bar} />
        </View>
    );
};

const Clock = ({ label, value, color }: { label: string; value: string; color: ColorName }) => (
    <View accessible accessibilityRole="timer" accessibilityLabel={`${label} ${value}`} style={styles.clock}>
        <AppText variant="secondary" color="textMuted">{label}</AppText>
        <AppText variant="timeLeft" color={color} maxFontSizeMultiplier={1.3}>{value}</AppText>
    </View>
);

const styles = StyleSheet.create({
    container: { marginTop: spacing.sm },
    row: { alignItems: 'center', columnGap: spacing.md, flexDirection: 'row', flexWrap: 'wrap' },
    clock: { flexGrow: 1, flexShrink: 1 },
    bar: { marginTop: spacing.xs },
    stay: { alignSelf: 'flex-start', marginTop: spacing.xs, paddingHorizontal: 0 },
    note: { marginTop: spacing.md },
});
