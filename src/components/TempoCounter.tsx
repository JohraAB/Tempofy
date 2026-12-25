import React from 'react';
import { Pressable, StyleProp, StyleSheet, View, ViewStyle } from 'react-native';
import { tempoAdjustments } from '../helpers/tempo';
import { MIN_TOUCH_SIZE, colors, radii, spacing } from '../theme';
import { AppText, useFits } from './ui';

export interface TempoCounterProps {
    /** The tempo to show, a whole number. 0 when there is none yet. */
    tempo: number;
    onTap: () => void;
    /** A tempo set with one of the buttons. */
    onAdjust: (tempo: number) => void;
    /** What to do now, under the circle. */
    hint: string;
    /** The hint is about something that goes wrong. */
    warning?: boolean;
    disabled?: boolean;
}

/** A circle to tap in time with the music, and buttons to correct the result. */
export const TempoCounter = ({ tempo, onTap, onAdjust, hint, warning = false, disabled = false }: TempoCounterProps) => {
    // Without a tempo there is nothing to adjust, so 0 turns the buttons off.
    const next = tempoAdjustments(disabled ? 0 : tempo);
    return (
        <View>
            <Pressable
                onPress={onTap}
                disabled={disabled}
                accessibilityState={{ disabled }}
                accessibilityRole="button"
                accessibilityLabel="Tap in time with the music"
                accessibilityValue={{ text: tempo > 0 ? `${tempo} BPM` : 'No BPM yet' }}
                style={({ pressed }) => [styles.circle, pressed && styles.circlePressed]}
            >
                <AppText variant="tapTempo" color="link" maxFontSizeMultiplier={1.3}>{tempo > 0 ? tempo : '–'}</AppText>
                <AppText variant="secondary" color="textMuted" maxFontSizeMultiplier={1.6}>BPM</AppText>
            </Pressable>
            <AppText variant="line" color={warning ? 'warning' : 'textMuted'} align="center" accessibilityLiveRegion="polite" style={styles.hint}>
                {hint}
            </AppText>
            <View style={styles.buttons}>
                <AdjustButton title="Half" label="Halve tempo" next={next.half} onAdjust={onAdjust} />
                <AdjustButton title="− 1" label="One BPM slower" next={next.down} onAdjust={onAdjust} />
                <AdjustButton title="+ 1" label="One BPM faster" next={next.up} onAdjust={onAdjust} />
                <AdjustButton title="Double" label="Double tempo" next={next.double} onAdjust={onAdjust} />
            </View>
        </View>
    );
};

export type CompactTempoCounterProps = Pick<TempoCounterProps, 'tempo' | 'onTap' | 'onAdjust' | 'disabled'>;

/** The same, with a smaller circle and the buttons beside it: for a card on a page with more on it. */
export const CompactTempoCounter = ({ tempo, onTap, onAdjust, disabled = false }: CompactTempoCounterProps) => {
    const next = tempoAdjustments(disabled ? 0 : tempo);
    // Two buttons beside each other, in points at normal text size. What is left of the window is the circle and the space around.
    const twoInARow = useFits(112, 236);
    const cell = [styles.cell, twoInARow && styles.half];
    return (
        <View style={styles.beside}>
            <Pressable
                onPress={onTap}
                disabled={disabled}
                accessibilityState={{ disabled }}
                accessibilityRole="button"
                accessibilityLabel="Tap in time with the music"
                accessibilityValue={{ text: tempo > 0 ? `${tempo} BPM` : 'No BPM yet' }}
                style={({ pressed }) => [styles.circle, styles.smallCircle, pressed && styles.circlePressed]}
            >
                <AppText variant="timeLeft" color="link" maxFontSizeMultiplier={1.1}>{tempo > 0 ? tempo : '–'}</AppText>
                <AppText variant="secondary" color="textMuted" maxFontSizeMultiplier={1.5}>Tap here</AppText>
            </Pressable>
            <View style={styles.grid}>
                <AdjustButton title="− 1" label="One BPM slower" next={next.down} onAdjust={onAdjust} style={cell} />
                <AdjustButton title="+ 1" label="One BPM faster" next={next.up} onAdjust={onAdjust} style={cell} />
                <AdjustButton title="Half" label="Halve tempo" next={next.half} onAdjust={onAdjust} style={cell} />
                <AdjustButton title="Double" label="Double tempo" next={next.double} onAdjust={onAdjust} style={cell} />
            </View>
        </View>
    );
};

interface AdjustButtonProps {
    title: string;
    label: string;
    next: number | null;
    onAdjust: (tempo: number) => void;
    style?: StyleProp<ViewStyle>;
}

const AdjustButton = ({ title, label, next, onAdjust, style }: AdjustButtonProps) => (
    <Pressable
        onPress={() => {
            if (next !== null) onAdjust(next);
        }}
        disabled={next === null}
        accessibilityRole="button"
        accessibilityLabel={label}
        accessibilityState={{ disabled: next === null }}
        style={({ pressed }) => [styles.button, style, pressed && styles.pressed, next === null && styles.disabled]}
    >
        <AppText variant="numeral" numberOfLines={1} maxFontSizeMultiplier={1.4}>{title}</AppText>
    </Pressable>
);

const styles = StyleSheet.create({
    circle: {
        alignItems: 'center',
        alignSelf: 'center',
        backgroundColor: colors.raised,
        borderColor: colors.primary,
        borderRadius: 120,
        borderWidth: 2,
        height: 240,
        justifyContent: 'center',
        width: 240,
    },
    circlePressed: { backgroundColor: colors.border },
    hint: { marginTop: spacing.lg },
    buttons: { flexDirection: 'row', gap: spacing.sm, marginTop: 20 },
    button: {
        alignItems: 'center',
        backgroundColor: colors.raised,
        borderRadius: radii.control,
        flex: 1,
        justifyContent: 'center',
        minHeight: MIN_TOUCH_SIZE,
    },
    beside: { alignItems: 'center', flexDirection: 'row', gap: spacing.lg },
    smallCircle: { backgroundColor: colors.ground, height: 148, width: 148 },
    grid: { flex: 1, flexDirection: 'row', flexWrap: 'wrap', gap: spacing.sm },
    // On a card, so a step lighter.
    cell: { backgroundColor: colors.border, flexBasis: '100%', flexGrow: 0, minHeight: 48 },
    half: { flexBasis: '40%', flexGrow: 1 },
    pressed: { backgroundColor: colors.borderStrong },
    disabled: { opacity: 0.4 },
});
