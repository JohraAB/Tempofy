import React from 'react';
import { ActivityIndicator, Pressable, StyleProp, StyleSheet, View, ViewStyle } from 'react-native';
import { MIN_TOUCH_SIZE, colors, radii, spacing } from '../../theme';
import { AppText } from './AppText';
import { Icon, IconName } from './Icon';

export type ButtonVariant = 'primary' | 'secondary' | 'tonal' | 'quiet';
export type ButtonSize = 'large' | 'medium' | 'small' | 'compact';

export interface ButtonProps {
    title: string;
    onPress: () => void;
    icon?: IconName;
    /** primary: filled pink. secondary: outlined. tonal: filled grey. quiet: underlined text. */
    variant?: ButtonVariant;
    /** 56, 52, 48 or 44 px high. Compact is also narrow, for a few in a row. A quiet button is always 44. */
    size?: ButtonSize;
    disabled?: boolean;
    /** Shows a spinner, and cannot be pressed. */
    loading?: boolean;
    /** When the title alone does not say what the button does. */
    accessibilityLabel?: string;
    accessibilityHint?: string;
    style?: StyleProp<ViewStyle>;
}

const HEIGHTS: Record<ButtonSize, number> = { large: 56, medium: 52, small: 48, compact: MIN_TOUCH_SIZE };

export const Button = ({
    title,
    icon,
    onPress,
    variant = 'primary',
    size = 'large',
    disabled = false,
    loading = false,
    accessibilityLabel,
    accessibilityHint,
    style,
}: ButtonProps) => {
    const quiet = variant === 'quiet';
    const color = variant === 'primary' ? 'onPrimary' : 'text';
    const inactive = disabled || loading;
    return (
        <Pressable
            onPress={onPress}
            disabled={inactive}
            accessibilityRole="button"
            accessibilityLabel={accessibilityLabel ?? title}
            accessibilityHint={accessibilityHint}
            accessibilityState={{ disabled: inactive, busy: loading }}
            style={({ pressed }) => [
                styles.base,
                { minHeight: quiet ? MIN_TOUCH_SIZE : HEIGHTS[size] },
                quiet ? styles.quiet : styles.solid,
                size === 'compact' && styles.compact,
                variant === 'primary' && styles.primary,
                variant === 'tonal' && styles.tonal,
                variant === 'secondary' && styles.secondary,
                pressed && styles.pressed,
                disabled && styles.disabled,
                style,
            ]}
        >
            {loading && (
                <View style={styles.spinner}>
                    <ActivityIndicator color={colors[color]} />
                </View>
            )}
            {icon && !loading && (
                <View style={styles.icon}>
                    <Icon name={icon} size={18} color={color} />
                </View>
            )}
            <AppText
                variant={size === 'compact' ? 'label' : quiet || size === 'small' ? 'rowTitle' : 'button'}
                color={color}
                align="center"
                style={[styles.title, quiet && styles.underlined]}
            >
                {title}
            </AppText>
        </Pressable>
    );
};

const styles = StyleSheet.create({
    base: {
        alignItems: 'center',
        flexDirection: 'row',
        justifyContent: 'center',
    },
    solid: {
        borderRadius: radii.full,
        paddingHorizontal: spacing.xl,
        paddingVertical: spacing.sm,
    },
    quiet: {
        paddingHorizontal: spacing.md,
        paddingVertical: spacing.sm,
    },
    compact: { paddingHorizontal: spacing.md },
    tonal: { backgroundColor: colors.border },
    primary: { backgroundColor: colors.primary },
    secondary: { borderColor: colors.textSubtle, borderWidth: 1.5 },
    pressed: { opacity: 0.75 },
    disabled: { opacity: 0.4 },
    icon: { marginRight: 6 },
    spinner: { marginRight: spacing.sm },
    title: { flexShrink: 1 },
    underlined: { textDecorationLine: 'underline' },
});
