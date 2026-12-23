import React, { useEffect, useRef } from 'react';
import { Pressable, StyleProp, StyleSheet, View, ViewStyle } from 'react-native';
import { MIN_TOUCH_SIZE, colors, fonts, radii, spacing } from '../../theme';
import { AppText } from './AppText';
import { useAnnouncement } from './useAnnouncement';

export interface ToastProps {
    message: string;
    actionLabel?: string;
    onAction?: () => void;
    /** Called after `duration`. The toast stays until it is removed without it. */
    onDismiss?: () => void;
    /** How long it stays, in ms. */
    duration?: number;
    style?: StyleProp<ViewStyle>;
}

/** A short message about something that just happened. Never shown together with a banner. */
export const Toast = ({ message, actionLabel, onAction, onDismiss, duration = 6000, style }: ToastProps) => {
    useAnnouncement(message);

    const dismissRef = useRef(onDismiss);
    useEffect(() => {
        dismissRef.current = onDismiss;
    });

    const dismisses = onDismiss !== undefined;
    useEffect(() => {
        if (!dismisses) return;
        const timer = setTimeout(() => dismissRef.current?.(), duration);
        return () => clearTimeout(timer);
    }, [message, dismisses, duration]);

    return (
        <View style={[styles.toast, style]}>
            <View accessible accessibilityRole="alert" accessibilityLiveRegion="polite" accessibilityLabel={message} style={styles.text}>
                <AppText variant="secondary" color="onLight" style={styles.message}>{message}</AppText>
            </View>
            {actionLabel !== undefined && onAction && (
                <Pressable
                    onPress={onAction}
                    accessibilityRole="button"
                    accessibilityLabel={actionLabel}
                    style={({ pressed }) => [styles.action, pressed && styles.pressed]}
                >
                    <AppText variant="label" color="onLight" style={styles.actionText}>{actionLabel}</AppText>
                </Pressable>
            )}
        </View>
    );
};

const styles = StyleSheet.create({
    toast: {
        alignItems: 'center',
        backgroundColor: colors.text,
        borderRadius: radii.control,
        flexDirection: 'row',
        gap: spacing.sm,
        minHeight: 52,
        paddingLeft: spacing.lg,
        paddingRight: 6,
        paddingVertical: spacing.xs,
    },
    text: { flex: 1, paddingVertical: spacing.sm },
    message: { fontFamily: fonts.bodyMedium, lineHeight: 20 },
    action: { alignItems: 'center', justifyContent: 'center', minHeight: MIN_TOUCH_SIZE, minWidth: MIN_TOUCH_SIZE, paddingHorizontal: 10 },
    actionText: { textDecorationLine: 'underline' },
    pressed: { opacity: 0.6 },
});
