import React from 'react';
import { ActivityIndicator, Pressable, StyleProp, StyleSheet, View, ViewStyle } from 'react-native';
import { MIN_TOUCH_SIZE, colors, radii, spacing } from '../../theme';
import { AppText } from './AppText';

export type ButtonVariant = 'primary' | 'secondary' | 'quiet';
export type ButtonSize = 'large' | 'medium' | 'small';

export interface ButtonProps {
    title: string;
    onPress: () => void;
    /** primary: filled pink. secondary: outlined. quiet: underlined text. */
    variant?: ButtonVariant;
    /** 56, 52 or 48 px high. A quiet button is always 44. */
    size?: ButtonSize;
    disabled?: boolean;
    /** Shows a spinner, and cannot be pressed. */
    loading?: boolean;
    /** When the title alone does not say what the button does. */
    accessibilityLabel?: string;
    accessibilityHint?: string;
    style?: StyleProp<ViewStyle>;
}

const HEIGHTS: Record<ButtonSize, number> = { large: 56, medium: 52, small: 48 };

export const Button = ({
    title,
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
                variant === 'primary' && styles.primary,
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
            <AppText
                variant={quiet || size === 'small' ? 'rowTitle' : 'button'}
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
    primary: { backgroundColor: colors.primary },
    secondary: { borderColor: colors.textSubtle, borderWidth: 1.5 },
    pressed: { opacity: 0.75 },
    disabled: { opacity: 0.4 },
    spinner: { marginRight: spacing.sm },
    title: { flexShrink: 1 },
    underlined: { textDecorationLine: 'underline' },
});
