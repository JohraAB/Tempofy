import React, { useContext, useState } from 'react';
import { Pressable, StyleSheet, View } from 'react-native';
import { getAnalytics, logEvent } from '@react-native-firebase/analytics';
import { NowPlayingContext } from '../context/NowPlayingContext';
import { SettingsContext } from '../context/SettingsContext';
import { REST_PATTERN_LIMITS } from '../engine/patterns';
import { formatRests, formatSeconds } from '../helpers/format';
import { AutoSkipMode } from '../helpers/types';
import { MIN_TOUCH_SIZE, fonts, spacing } from '../theme';
import { AppText, Icon, SegmentOption, SegmentedControl, Stepper, useAnnouncement } from './ui';

/** The play time a teacher can choose, in seconds. */
const PLAY_SECONDS = { min: 10, max: 300, step: 5 } as const;

const seconds = (value: number) => formatSeconds(value * 1000);

const MODES: SegmentOption<AutoSkipMode>[] = [
    { value: AutoSkipMode.Off, label: 'Off', tone: 'light' },
    { value: AutoSkipMode.Skip, label: 'Auto-skip' },
    { value: AutoSkipMode.Pause, label: 'Auto-rest', tone: 'info' },
];

export const TIMER_OFF = 'Plays the track to the end, then stops.';

/** What the timer does, in one sentence. The line break keeps it still while the times change. */
const timerSentence = (mode: AutoSkipMode, playTime: number, rests: readonly number[], next: boolean): string => (
    mode === AutoSkipMode.Off
        ? TIMER_OFF
        : `${next ? 'Next round: plays' : 'Plays'} ${formatSeconds(playTime)}, rests ${formatRests(rests)},\nthen ${mode === AutoSkipMode.Skip ? 'the next track' : 'the same track goes on'}.`
);

export interface TimerControlsProps {
    onEditRests: () => void;
    /** Which rest of the pattern comes next, to point it out. */
    nextRest?: number;
    /** Between the choice of timer and its times: the time left, in the player. */
    children?: React.ReactNode;
}

/** The timer: off, on to the next track, or a rest and the same track again; and how long each part is. */
export const TimerControls = ({ onEditRests, nextRest, children }: TimerControlsProps) => {
    const { autoSkipMode, setAutoSkipMode, autoSkipTime, setAutoSkipTime, restPattern, setRestPattern } = useContext(SettingsContext);
    const { phase, countdownTotal, isAutoPausing } = useContext(NowPlayingContext);
    const single = restPattern.length === 1;

    // The part or the rest that is running keeps the time it started with.
    const running = isAutoPausing || ((phase === 'playing' || phase === 'paused') && countdownTotal !== null);
    const [changed, setChanged] = useState<{ resting: boolean } | null>(null);
    if (changed && (!running || changed.resting !== isAutoPausing)) {
        setChanged(null);
    }
    useAnnouncement(changed ? 'From the next round' : '');
    const fromNextRound = () => {
        if (running) setChanged({ resting: isAutoPausing });
    };

    return (
        <View>
            <AppText variant="label" color="textMuted" heading>Timer</AppText>
            <SegmentedControl
                label="Timer"
                options={MODES}
                value={autoSkipMode}
                onChange={(mode) => {
                    setAutoSkipMode(mode);
                    logEvent(getAnalytics(), 'toggle_auto_skip_mode');
                }}
                onCard
                style={styles.modes}
            />
            <AppText variant="body" style={[styles.sentence, autoSkipMode === AutoSkipMode.Off && styles.alone]}>{timerSentence(autoSkipMode, autoSkipTime, restPattern, changed !== null)}</AppText>
            {children}
            {autoSkipMode !== AutoSkipMode.Off && (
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
                </>
            )}
        </View>
    );
};

const styles = StyleSheet.create({
    modes: { marginTop: spacing.xs },
    alone: { marginBottom: spacing.sm },
    sentence: { marginTop: spacing.sm },
    row: { marginTop: spacing.sm },
    link: { alignItems: 'center', columnGap: spacing.xs, flexDirection: 'row', minHeight: MIN_TOUCH_SIZE },
    grow: { flex: 1 },
    linkText: { textDecorationLine: 'underline' },
    nextRest: { fontFamily: fonts.headingBold, textDecorationLine: 'underline' },
    pressed: { opacity: 0.6 },
});
