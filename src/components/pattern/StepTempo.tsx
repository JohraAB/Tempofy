import React, { useEffect, useRef } from 'react';
import { Pressable, StyleSheet, View } from 'react-native';
import { TEMPO_PATTERN_LIMITS } from '../../engine/patterns';
import { MIN_TOUCH_SIZE, spacing } from '../../theme';
import { AppText, Icon, usePressAndHold } from '../ui';

const { editorMinTempo: MIN, editorMaxTempo: MAX, editorStep: STEP } = TEMPO_PATTERN_LIMITS;

export interface StepTempoProps {
    /** Where the window starts. */
    tempo: number;
    /** How far it goes up from there. */
    range: number;
    onChange: (tempo: number) => void;
}

/** The tempo of a step. The buttons stay where they are, however long the words before them get. */
export const StepTempo = ({ tempo, range, onChange }: StepTempoProps) => {
    // While a button is held, the next step can come before the last one was rendered.
    const latestRef = useRef(tempo);
    useEffect(() => {
        latestRef.current = tempo;
    });
    const move = (by: number) => () => {
        const now = latestRef.current;
        const next = Math.min(MAX, Math.max(MIN, now + by));
        // One that was stored outside the limits only moves the way that was pressed.
        if (by > 0 ? next <= now : next >= now) return false;
        latestRef.current = next;
        onChange(next);
        return true;
    };
    const words = (from: number) => `${from} to ${from + range} BPM`;
    return (
        <View style={styles.row}>
            <View
                accessible
                accessibilityRole="adjustable"
                accessibilityLabel="Tempo"
                accessibilityValue={{ text: words(tempo) }}
                accessibilityActions={[{ name: 'increment' }, { name: 'decrement' }]}
                onAccessibilityAction={({ nativeEvent }) => {
                    if (nativeEvent.actionName === 'increment') move(STEP)();
                    if (nativeEvent.actionName === 'decrement') move(-STEP)();
                }}
                style={styles.words}
            >
                {/* As high as the longest, which can need a second line. */}
                <View accessible={false} accessibilityElementsHidden importantForAccessibility="no-hide-descendants" style={styles.room}>
                    <AppText variant="rowTitle">{words(MAX)}</AppText>
                </View>
                <View style={[StyleSheet.absoluteFill, styles.middle]}><AppText variant="rowTitle">{words(tempo)}</AppText></View>
            </View>
            <TempoButton icon="minus" label={`${STEP} BPM slower`} move={move(-STEP)} disabled={tempo <= MIN} />
            <View accessible={false} accessibilityElementsHidden importantForAccessibility="no-hide-descendants" style={styles.number}>
                <AppText variant="headerTitle" style={styles.widest}>{MAX}</AppText>
                <AppText variant="headerTitle" color="link" align="center">{tempo}</AppText>
            </View>
            <TempoButton icon="plus" label={`${STEP} BPM faster`} move={move(STEP)} disabled={tempo >= MAX} />
        </View>
    );
};

const TempoButton = ({ icon, label, move, disabled }: { icon: 'minus' | 'plus'; label: string; move: () => boolean; disabled: boolean }) => {
    const hold = usePressAndHold(move);
    return (
        <Pressable
            {...hold}
            disabled={disabled}
            accessibilityRole="button"
            accessibilityLabel={label}
            accessibilityState={{ disabled }}
            style={({ pressed }) => [styles.button, pressed && styles.pressed, disabled && styles.disabled]}
        >
            <Icon name={icon} color="textMuted" />
        </Pressable>
    );
};

const styles = StyleSheet.create({
    row: { alignItems: 'center', flexDirection: 'row', gap: spacing.xs, minHeight: 60 },
    words: { flex: 1 },
    room: { opacity: 0 },
    middle: { justifyContent: 'center' },
    number: { minWidth: 52 },
    widest: { height: 0, opacity: 0 },
    button: { alignItems: 'center', height: MIN_TOUCH_SIZE, justifyContent: 'center', width: MIN_TOUCH_SIZE },
    pressed: { opacity: 0.6 },
    disabled: { opacity: 0.4 },
});
