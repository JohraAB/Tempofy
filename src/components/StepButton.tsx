import React from 'react';
import { Pressable, StyleSheet } from 'react-native';
import { MIN_TOUCH_SIZE, colors, radii } from '../theme';
import { AppText, Icon, usePressAndHold } from './ui';

export interface StepButtonProps {
    /** What it does, for screen readers. */
    label: string;
    icon?: 'minus' | 'plus';
    text?: string;
    /** One step. False when there is nowhere to go. */
    step: () => boolean;
    disabled: boolean;
    /** raised: on the ground of the screen instead of on a card. */
    raised?: boolean;
}

/** A tempo button. Holding it repeats it. */
export const StepButton = ({ label, icon, text, step, disabled, raised = false }: StepButtonProps) => {
    const hold = usePressAndHold(step);
    return (
        <Pressable
            {...hold}
            disabled={disabled}
            accessibilityRole="button"
            accessibilityLabel={label}
            accessibilityState={{ disabled }}
            style={({ pressed }) => [styles.button, raised && styles.raised, pressed && styles.pressed, disabled && styles.disabled]}
        >
            {icon ? <Icon name={icon} /> : <AppText variant="numeral" maxFontSizeMultiplier={1.4}>{text}</AppText>}
        </Pressable>
    );
};

const styles = StyleSheet.create({
    button: {
        alignItems: 'center',
        backgroundColor: colors.border,
        borderRadius: radii.control,
        height: MIN_TOUCH_SIZE,
        justifyContent: 'center',
        minWidth: 48,
        paddingHorizontal: 4,
    },
    raised: { backgroundColor: colors.raised },
    pressed: { opacity: 0.6 },
    disabled: { opacity: 0.4 },
});
