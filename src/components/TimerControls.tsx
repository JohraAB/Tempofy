import React, { useContext } from 'react';
import { Pressable, StyleSheet, View } from 'react-native';
import { getAnalytics, logEvent } from '@react-native-firebase/analytics';
import { SettingsContext } from '../context/SettingsContext';
import { REST_PATTERN_LIMITS } from '../engine/patterns';
import { formatRests, formatSeconds } from '../helpers/format';
import { AutoSkipMode } from '../helpers/types';
import { MIN_TOUCH_SIZE, fonts, spacing } from '../theme';
import { AppText, Icon, SegmentOption, SegmentedControl, Stepper } from './ui';

/** The play time a teacher can choose, in seconds. */
const PLAY_SECONDS = { min: 10, max: 300, step: 5 } as const;

const seconds = (value: number) => formatSeconds(value * 1000);

const MODES: SegmentOption<AutoSkipMode>[] = [
    { value: AutoSkipMode.Off, label: 'Off', tone: 'neutral' },
    { value: AutoSkipMode.Skip, label: 'Auto-skip' },
    { value: AutoSkipMode.Pause, label: 'Auto-rest', tone: 'info' },
];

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
    const single = restPattern.length === 1;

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
            {children}
            {autoSkipMode === AutoSkipMode.Off ? (
                <View style={styles.off}>
                    <AppText variant="secondary" color="textMuted">Tracks play to the end.</AppText>
                </View>
            ) : (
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
                            logEvent(getAnalytics(), 'toggle_auto_skip_time');
                        }}
                        style={styles.row}
                    />
                    {single && (
                        <Stepper
                            label="Rest"
                            value={restPattern[0] / 1000}
                            min={REST_PATTERN_LIMITS.minLength / 1000}
                            max={REST_PATTERN_LIMITS.maxLength / 1000}
                            step={REST_PATTERN_LIMITS.step / 1000}
                            format={seconds}
                            unit="seconds"
                            valueColor="info"
                            style={styles.rest}
                            onChange={value => setRestPattern([value * 1000])}
                        />
                    )}
                    <Pressable
                        onPress={onEditRests}
                        accessibilityRole="button"
                        accessibilityLabel={single ? 'Rest pattern' : `Rest pattern, ${formatRests(restPattern)}`}
                        accessibilityHint="Opens the rests, to change them"
                        style={({ pressed }) => [styles.link, pressed && styles.pressed]}
                    >
                        {single ? (
                            <AppText variant="secondary" color="textMuted" style={styles.grow}>{whatFollows(autoSkipMode)}</AppText>
                        ) : (
                            <View style={styles.grow}>
                                <AppText variant="rowTitle">
                                    {'Rest  '}
                                    {restPattern.map((length, index) => (
                                        <AppText
                                            key={index}
                                            variant="numeral"
                                            color={nextRest === undefined || nextRest === index ? 'info' : 'textMuted'}
                                            style={nextRest === index && styles.nextRest}
                                        >
                                            {index > 0 ? ', ' : ''}{length / 1000}{index === restPattern.length - 1 ? ' s' : ''}
                                        </AppText>
                                    ))}
                                </AppText>
                                <AppText variant="secondary" color="textMuted">{whatFollows(autoSkipMode)}</AppText>
                            </View>
                        )}
                        <AppText variant="label" style={styles.linkText}>Rest pattern</AppText>
                        <Icon name="chevron-right" size={20} />
                    </Pressable>
                </>
            )}
        </View>
    );
};

// The two timers rest alike. What follows the rest is the difference.
const whatFollows = (mode: AutoSkipMode): string => (
    mode === AutoSkipMode.Skip ? 'Then the next track' : 'Then the same track goes on'
);

const styles = StyleSheet.create({
    modes: { marginTop: spacing.xs },
    off: { justifyContent: 'center', minHeight: MIN_TOUCH_SIZE },
    row: { marginTop: spacing.xs },
    rest: { marginTop: -spacing.xs },
    link: { alignItems: 'center', columnGap: spacing.sm, flexDirection: 'row', minHeight: MIN_TOUCH_SIZE },
    grow: { flex: 1 },
    linkText: { textDecorationLine: 'underline' },
    nextRest: { fontFamily: fonts.headingBold, textDecorationLine: 'underline' },
    pressed: { opacity: 0.6 },
});
