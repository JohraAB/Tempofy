import React, { useContext } from 'react';
import { StyleSheet, View } from 'react-native';
import { NowPlayingContext, TimeLeftContext } from '../../context/NowPlayingContext';
import { SettingsContext } from '../../context/SettingsContext';
import { REST_PATTERN_LIMITS } from '../../engine/patterns';
import { formatClock, formatSeconds } from '../../helpers/format';
import { ColorName, spacing } from '../../theme';
import { PauseProgressBar } from '../PauseProgressBar';
import { AppText, Button, Reserved } from '../ui';
import { NowPlayingStatus } from './useNowPlayingView';

/** How much "+15 s" adds to a rest, in ms. */
const MORE_REST = 15000;

/** The time left of this part or of this rest: the number a teacher looks for from across the room. */
export const TimeLeft = ({ status }: { status: NowPlayingStatus }) => {
    const {
        countdownEndsWith, restStartsTrack, extendRest, cancelAutoResume, nextTrack, restPattern,
    } = useContext(NowPlayingContext);
    const { timeLeft, restTimeLeft } = useContext(TimeLeftContext);
    const { timerMode, autoSkipTime } = useContext(SettingsContext);

    const resting = status === 'resting';

    // A track that could not be played has no time to run out.
    if (!resting && (timerMode === 'off' || status === 'failed')) {
        return null;
    }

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

    // All of them fit on one line, also with large text: what is under it must
    // not move when a rest starts or ends.
    const label = () => {
        if (resting) return restStartsTrack ? 'Next track starts in' : 'The music goes on in';
        if (status === 'paused') return 'Timer paused';
        if (status === 'starting') return 'Starting the track';
        if (countdownEndsWith !== 'restThenSame' && !nextTrack) return 'Last track. Stops in';
        if (countdownEndsWith === 'nextTrack') return 'Next track starts in';
        const { lengths, nextLength } = restPattern;
        const alike = lengths.every(length => length === lengths[0]);
        return alike ? 'Rest starts in' : `${formatSeconds(nextLength)} rest starts in`;
    };

    // Pink is music and blue is rest, whatever comes after.
    const left = resting ? restTimeLeft ?? 0 : running ? timeLeft : autoSkipTime;
    const color = resting ? 'info' : status !== 'playing' ? 'textSubtle' : 'link';
    return (
        <View style={styles.container}>
            <AppText variant="secondary" color="textMuted" accessible={false} accessibilityElementsHidden importantForAccessibility="no">{label()}</AppText>
            <View style={styles.row}>
                {/* Until there is a countdown: what it is going to start from. */}
                <Clock label={label()} value={formatClock(left)} color={color} />
                <Reserved shown={resting} style={styles.buttons}>
                    <Button
                        title="Stay paused"
                        variant="quiet"
                        size="compact"
                        accessibilityHint="The music stays off after this rest, until you press Play"
                        disabled={!resting}
                        onPress={cancelAutoResume}
                        style={styles.stay}
                    />
                    <Button
                        title="+15 s"
                        variant="tonal"
                        size="small"
                        accessibilityLabel="Rest 15 seconds longer"
                        disabled={!resting || left >= REST_PATTERN_LIMITS.maxLength}
                        onPress={() => extendRest(MORE_REST)}
                        style={styles.more}
                    />
                </Reserved>
            </View>
            <PauseProgressBar style={styles.bar} />
        </View>
    );
};

const Clock = ({ label, value, color }: { label: string; value: string; color: ColorName }) => (
    <View accessible accessibilityRole="timer" accessibilityLabel={`${label} ${value}`} style={styles.clock}>
        <AppText variant="timeLeft" color={color} maxFontSizeMultiplier={1.3}>{value}</AppText>
    </View>
);

const styles = StyleSheet.create({
    container: { marginTop: spacing.sm },
    row: { alignItems: 'flex-end', columnGap: spacing.sm, flexDirection: 'row', flexWrap: 'wrap', justifyContent: 'space-between' },
    buttons: { alignItems: 'center', columnGap: spacing.sm, flexDirection: 'row' },
    clock: { flexGrow: 1, flexShrink: 1 },
    bar: { marginTop: spacing.xs },
    stay: { paddingHorizontal: 0 },
    more: { paddingHorizontal: spacing.lg },
    note: { marginTop: spacing.md },
});
