import React from 'react';
import { ActivityIndicator, Pressable, StyleProp, StyleSheet, ViewStyle } from 'react-native';
import { ColorName, MIN_TOUCH_SIZE, colors, radii } from '../../theme';
import { Icon, IconName } from './Icon';

export interface IconButtonProps {
    icon: IconName;
    /** What the button does, for screen readers. */
    label: string;
    onPress: () => void;
    /** The side of the button. Never less than 44. */
    size?: number;
    iconSize?: number;
    color?: ColorName;
    /** plain: the icon alone. filled: on a rounded square. solid: dark, on a light circle. rest: dark, on a blue one. */
    variant?: 'plain' | 'filled' | 'solid' | 'rest';
    disabled?: boolean;
    /** Shows a spinner in place of the icon, and cannot be pressed. */
    loading?: boolean;
    /** For a button that is on or off, such as a pin. */
    selected?: boolean;
    accessibilityHint?: string;
    style?: StyleProp<ViewStyle>;
}

export const IconButton = ({
    icon,
    label,
    onPress,
    size = MIN_TOUCH_SIZE,
    iconSize = 24,
    color,
    variant = 'plain',
    disabled = false,
    loading = false,
    selected,
    accessibilityHint,
    style,
}: IconButtonProps) => {
    const side = Math.max(size, MIN_TOUCH_SIZE);
    const tint = color ?? (variant === 'solid' || variant === 'rest' ? 'onLight' : 'text');
    return (
        <Pressable
            onPress={onPress}
            disabled={disabled || loading}
            accessibilityRole="button"
            accessibilityLabel={label}
            accessibilityHint={accessibilityHint}
            accessibilityState={{ disabled: disabled || loading, busy: loading, selected }}
            style={({ pressed }) => [
                styles.base,
                { width: side, height: side },
                variant === 'filled' && styles.filled,
                variant === 'solid' && styles.solid,
                variant === 'rest' && styles.rest,
                pressed && styles.pressed,
                disabled && styles.disabled,
                style,
            ]}
        >
            {loading ? <ActivityIndicator color={colors[tint]} /> : <Icon name={icon} size={iconSize} color={tint} />}
        </Pressable>
    );
};

const styles = StyleSheet.create({
    base: { alignItems: 'center', flexShrink: 0, justifyContent: 'center' },
    filled: { backgroundColor: colors.border, borderRadius: radii.control },
    solid: { backgroundColor: colors.text, borderRadius: radii.full },
    rest: { backgroundColor: colors.info, borderRadius: radii.full },
    pressed: { opacity: 0.6 },
    disabled: { opacity: 0.4 },
});
