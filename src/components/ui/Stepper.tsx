import React, { useEffect, useRef } from 'react';
import { Pressable, StyleProp, StyleSheet, View, ViewStyle } from 'react-native';
import { ColorName, MIN_TOUCH_SIZE, colors, radii, spacing } from '../../theme';
import { AppText } from './AppText';
import { Icon } from './Icon';
import { usePressAndHold } from './usePressAndHold';

export interface StepperProps {
    /** What the number is, such as "Play" or "Rest". Always visible. */
    label: string;
    value: number;
    onChange: (value: number) => void;
    min: number;
    max: number;
    step?: number;
    /** Adds buttons for a bigger step, such as −10 and +10. */
    bigStep?: number;
    /** How the value is shown. Default: the number. */
    format?: (value: number) => string;
    /** The unit in words, for the buttons' labels: "Play 5 seconds more". */
    unit?: string;
    valueColor?: ColorName;
    /** plain: bare icons, for a row in a card. filled: each button on a square. */
    variant?: 'plain' | 'filled';
    disabled?: boolean;
    style?: StyleProp<ViewStyle>;
}

/** A labelled number with less and more buttons. Holding a button repeats it. */
export const Stepper = ({
    label,
    value,
    onChange,
    min,
    max,
    step = 1,
    bigStep,
    format = String,
    unit,
    valueColor = 'text',
    variant = 'plain',
    disabled = false,
    style,
}: StepperProps) => {
    const canLess = !disabled && value > min;
    const canMore = !disabled && value < max;

    // Where the number is now. While a button is held the next step can come
    // before the last one has been rendered.
    const latestRef = useRef(value);
    useEffect(() => {
        latestRef.current = value;
    });

    // Moves by `delta`, stopping at the limits. False at a limit.
    const move = (delta: number): boolean => {
        if (disabled) return false;
        const latest = latestRef.current;
        const next = Math.min(max, Math.max(min, latest + delta));
        // A value outside the limits (stored before they changed) only ever
        // moves the way that was pressed.
        if (delta > 0 ? next <= latest : next >= latest) return false;
        latestRef.current = next;
        onChange(next);
        return true;
    };

    const amount = (size: number) => (unit ? `${size} ${unit}` : `${size}`);
    const formatted = format(value);

    return (
        <View style={[styles.row, style]}>
            {/* The number is spoken with the label. The one on screen sits
                between the buttons, where it would be read on its own. */}
            <View
                accessible
                accessibilityRole="adjustable"
                accessibilityLabel={label}
                accessibilityValue={{ text: formatted }}
                accessibilityState={{ disabled }}
                accessibilityActions={[{ name: 'increment' }, { name: 'decrement' }]}
                onAccessibilityAction={({ nativeEvent }) => {
                    if (nativeEvent.actionName === 'increment') move(step);
                    if (nativeEvent.actionName === 'decrement') move(-step);
                }}
                style={styles.label}
            >
                <AppText variant="rowTitle">{label}</AppText>
            </View>
            <View style={styles.controls}>
                {bigStep !== undefined && (
                    <StepButton variant={variant} label={`${label} ${amount(bigStep)} less`} text={`−${bigStep}`} move={() => move(-bigStep)} disabled={!canLess} />
                )}
                <StepButton variant={variant} label={`${label} ${amount(step)} less`} icon="minus" move={() => move(-step)} disabled={!canLess} />
                <View accessible={false} accessibilityElementsHidden importantForAccessibility="no-hide-descendants" style={styles.value}>
                    <AppText variant="numeral" color={valueColor} align="center">{formatted}</AppText>
                </View>
                <StepButton variant={variant} label={`${label} ${amount(step)} more`} icon="plus" move={() => move(step)} disabled={!canMore} />
                {bigStep !== undefined && (
                    <StepButton variant={variant} label={`${label} ${amount(bigStep)} more`} text={`+${bigStep}`} move={() => move(bigStep)} disabled={!canMore} />
                )}
            </View>
        </View>
    );
};

interface StepButtonProps {
    label: string;
    icon?: 'minus' | 'plus';
    text?: string;
    variant: 'plain' | 'filled';
    move: () => boolean;
    disabled: boolean;
}

const StepButton = ({ label, icon, text, variant, move, disabled }: StepButtonProps) => {
    const hold = usePressAndHold(move);
    return (
        <Pressable
            {...hold}
            disabled={disabled}
            accessibilityRole="button"
            accessibilityLabel={label}
            accessibilityState={{ disabled }}
            style={({ pressed }) => [styles.button, variant === 'filled' && styles.filled, pressed && styles.pressed, disabled && styles.disabled]}
        >
            {icon ? <Icon name={icon} color={variant === 'filled' ? 'text' : 'textMuted'} /> : <AppText variant="numeral" maxFontSizeMultiplier={1.4}>{text}</AppText>}
        </Pressable>
    );
};

const styles = StyleSheet.create({
    // With large text the buttons move under the label as one group.
    row: { alignItems: 'center', columnGap: spacing.sm, flexDirection: 'row', flexWrap: 'wrap', minHeight: MIN_TOUCH_SIZE },
    label: { flexGrow: 1, justifyContent: 'center', maxWidth: '100%', minHeight: MIN_TOUCH_SIZE },
    controls: { alignItems: 'center', flexDirection: 'row', gap: spacing.xs, marginLeft: 'auto' },
    value: { minWidth: 52 },
    button: {
        alignItems: 'center',
        justifyContent: 'center',
        minHeight: MIN_TOUCH_SIZE,
        minWidth: MIN_TOUCH_SIZE,
        paddingHorizontal: spacing.xs,
    },
    filled: { backgroundColor: colors.border, borderRadius: radii.control },
    pressed: { opacity: 0.6 },
    disabled: { opacity: 0.4 },
});
