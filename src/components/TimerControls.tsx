import React, { useContext, useState } from 'react';
import { Pressable, StyleSheet, View } from 'react-native';
import { getAnalytics, logEvent } from '@react-native-firebase/analytics';
import { NowPlayingContext } from '../context/NowPlayingContext';
import { SettingsContext } from '../context/SettingsContext';
import { REST_PATTERN_LIMITS } from '../engine/patterns';
import { formatRests, formatSeconds } from '../helpers/format';
import { AfterRest, TimerMode } from '../helpers/types';
import { MIN_TOUCH_SIZE, fonts, spacing } from '../theme';
import { AppText, Icon, SegmentOption, SegmentedControl, Stepper, useAnnouncement } from './ui';

/** The play time a teacher can choose, in seconds. */
const PLAY_SECONDS = { min: 10, max: 300, step: 5 } as const;

const seconds = (value: number) => formatSeconds(value * 1000);

const MODES: SegmentOption<TimerMode>[] = [
    { value: 'off', label: 'Off', tone: 'light' },
    { value: 'skip', label: 'Auto-skip' },
    { value: 'rest', label: 'Auto-rest', tone: 'info' },
];

const AFTER_REST: SegmentOption<AfterRest>[] = [
    { value: 'nextTrack', label: 'Next track', tone: 'light' },
    { value: 'sameTrack', label: 'Same track', tone: 'light' },
];

export const TIMER_OFF = 'Plays each track to its end,\nthen the next track.';

/** What the timer does, in one sentence. The line break keeps it still while the times change. */
const timerSentence = (mode: TimerMode, afterRest: AfterRest, playTime: number, rests: readonly number[]): string => {
    if (mode === 'off') return TIMER_OFF;
    const plays = `Plays ${formatSeconds(playTime)},`;
    if (mode === 'skip') return `${plays}\nthen the next track.`;
    // "In turn": one rest each time the music stops, not all of them in a row.
    return `${plays} rests ${formatRests(rests)}${rests.length > 1 ? ' in turn' : ''},\nthen ${afterRest === 'nextTrack' ? 'the next track' : 'the same track goes on'}.`;
};

export interface TimerControlsProps {
    onEditRests: () => void;
    /** Which rest of the pattern comes next, to point it out. */
    nextRest?: number;
    /** Between the choice of timer and its times: the time left, in the player. */
    children?: React.ReactNode;
}

/** The timer: off, on to the next track, or a rest first; how long each part is, and what a rest leads to. */
export const TimerControls = ({ onEditRests, nextRest, children }: TimerControlsProps) => {
    const { timerMode, setTimerMode, afterRest, setAfterRest, autoSkipTime, setAutoSkipTime, restPattern, setRestPattern } = useContext(SettingsContext);
    const { phase, countdownTotal, isAutoPausing } = useContext(NowPlayingContext);
    const single = restPattern.length === 1;

    // The part or the rest that is running keeps the time it started with.
    const running = isAutoPausing || ((phase === 'playing' || phase === 'paused') && countdownTotal !== null);
    const [changed, setChanged] = useState<{ resting: boolean } | null>(null);
    if (changed && (!running || changed.resting !== isAutoPausing)) {
        setChanged(null);
    }
    // Beside the heading, so that the button under the finger does not move.
    const note = changed ? 'From the next round' : '';
    useAnnouncement(note);
    const fromNextRound = () => {
        if (running) setChanged({ resting: isAutoPausing });
    };

    return (
        <View>
            <View style={styles.heading}>
                <AppText variant="label" color="textMuted" heading>Timer</AppText>
                <AppText variant="label" color="link" align="right" numberOfLines={1} accessibilityLiveRegion="polite" style={styles.grow}>{note}</AppText>
            </View>
            <SegmentedControl
                label="Timer"
                options={MODES}
                value={timerMode}
                onChange={(mode) => {
                    setTimerMode(mode);
                    // This rest ends as it began. A part ends the new way.
                    if (isAutoPausing) fromNextRound();
                    logEvent(getAnalytics(), 'toggle_auto_skip_mode');
                }}
                onCard
                style={styles.modes}
            />
            <View style={[styles.sentence, timerMode === 'off' && styles.alone]}>
                {/* Always as high as with the longest times, so that the buttons under it stay while those change. */}
                <View accessible={false} accessibilityElementsHidden importantForAccessibility="no-hide-descendants" style={styles.longest}>
                    <AppText variant="body">{timerSentence(timerMode, afterRest, PLAY_SECONDS.max * 1000, single ? [REST_PATTERN_LIMITS.maxLength] : restPattern)}</AppText>
                </View>
                <View style={StyleSheet.absoluteFill}>
                    <AppText variant="body">{timerSentence(timerMode, afterRest, autoSkipTime, restPattern)}</AppText>
                </View>
            </View>
            {children}
            {timerMode !== 'off' && (
                <>
                    <Stepper
                        label="Play"
                        value={autoSkipTime / 1000}
                        min={PLAY_SECONDS.min}
                        max={PLAY_SECONDS.max}
                        step={PLAY_SECONDS.step}
                        format={seconds}
                        unit="seconds"
                        onChange={(value) => {
                            setAutoSkipTime(value * 1000);
                            fromNextRound();
                            logEvent(getAnalytics(), 'toggle_auto_skip_time');
                        }}
                        style={styles.row}
                    />
                    {timerMode === 'rest' && (
                        <>
                            {single ? (
                                <Stepper
                                    label="Rest"
                                    aside={(
                                        <Pressable
                                            onPress={onEditRests}
                                            accessibilityRole="button"
                                            accessibilityLabel="Rest pattern"
                                            accessibilityHint="Opens the rests, to change them"
                                            style={({ pressed }) => [styles.link, pressed && styles.pressed]}
                                        >
                                            <AppText variant="label" style={styles.linkText}>Pattern</AppText>
                                            <Icon name="chevron-right" size={20} />
                                        </Pressable>
                                    )}
                                    value={restPattern[0] / 1000}
                                    min={REST_PATTERN_LIMITS.minLength / 1000}
                                    max={REST_PATTERN_LIMITS.maxLength / 1000}
                                    step={REST_PATTERN_LIMITS.step / 1000}
                                    format={seconds}
                                    unit="seconds"
                                    valueColor="info"
                                    onChange={(value) => {
                                        setRestPattern([value * 1000]);
                                        // During a part this is for the rest that is coming: no surprise.
                                        if (isAutoPausing) fromNextRound();
                                    }}
                                    style={styles.row}
                                />
                            ) : (
                                <Pressable
                                    onPress={onEditRests}
                                    accessibilityRole="button"
                                    accessibilityLabel={`Rest pattern, ${formatRests(restPattern)}`}
                                    accessibilityHint="Opens the rests, to change them"
                                    style={({ pressed }) => [styles.link, styles.row, pressed && styles.pressed]}
                                >
                                    <AppText variant="rowTitle" style={styles.grow}>
                                        {'Rest  '}
                                        {restPattern.map((length, index) => (
                                            <React.Fragment key={index}>
                                                {index > 0 ? ', ' : ''}
                                                <AppText
                                                    variant="numeral"
                                                    color={nextRest === undefined || nextRest === index ? 'info' : 'textMuted'}
                                                    style={nextRest === index && styles.nextRest}
                                                >
                                                    {length / 1000}{index === restPattern.length - 1 ? ' s' : ''}
                                                </AppText>
                                            </React.Fragment>
                                        ))}
                                    </AppText>
                                    <AppText variant="label" style={styles.linkText}>Rest pattern</AppText>
                                    <Icon name="chevron-right" size={20} />
                                </Pressable>
                            )}
                            <View style={[styles.row, styles.after]}>
                                <AppText variant="rowTitle">After the rest</AppText>
                                <SegmentedControl
                                    label="After the rest"
                                    options={AFTER_REST}
                                    value={afterRest}
                                    onChange={(value) => {
                                        setAfterRest(value);
                                        if (isAutoPausing) fromNextRound();
                                        logEvent(getAnalytics(), 'toggle_after_rest');
                                    }}
                                    onCard
                                    style={styles.afterChoice}
                                />
                            </View>
                        </>
                    )}
                </>
            )}
        </View>
    );
};

const styles = StyleSheet.create({
    // Beside each other, or under each other with large text.
    after: { alignItems: 'center', columnGap: spacing.md, flexDirection: 'row', flexWrap: 'wrap', justifyContent: 'space-between', rowGap: spacing.xs },
    afterChoice: { flexGrow: 1, maxWidth: 320, minWidth: 196 },
    heading: { columnGap: spacing.md, flexDirection: 'row' },
    modes: { marginTop: spacing.xs },
    longest: { opacity: 0 },
    alone: { marginBottom: spacing.sm },
    sentence: { marginTop: spacing.sm },
    row: { marginTop: spacing.sm },
    link: { alignItems: 'center', columnGap: spacing.xs, flexDirection: 'row', minHeight: MIN_TOUCH_SIZE },
    grow: { flex: 1 },
    linkText: { textDecorationLine: 'underline' },
    nextRest: { fontFamily: fonts.headingBold, textDecorationLine: 'underline' },
    pressed: { opacity: 0.6 },
});
