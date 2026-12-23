import React from 'react';
import { Pressable, StyleSheet, View } from 'react-native';
import { tempoAdjustments } from '../helpers/tempo';
import { MIN_TOUCH_SIZE, colors, radii, spacing } from '../theme';
import { AppText } from './ui';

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

interface AdjustButtonProps {
    title: string;
    label: string;
    next: number | null;
    onAdjust: (tempo: number) => void;
}

const AdjustButton = ({ title, label, next, onAdjust }: AdjustButtonProps) => (
    <Pressable
        onPress={() => {
            if (next !== null) onAdjust(next);
        }}
        disabled={next === null}
        accessibilityRole="button"
        accessibilityLabel={label}
        accessibilityState={{ disabled: next === null }}
        style={({ pressed }) => [styles.button, pressed && styles.pressed, next === null && styles.disabled]}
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
    pressed: { backgroundColor: colors.border },
    disabled: { opacity: 0.4 },
});
