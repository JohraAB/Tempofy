import React from 'react';
import { StyleProp, StyleSheet, View, ViewStyle } from 'react-native';
import { colors, radii, spacing } from '../../theme';
import { AppText } from './AppText';
import { Button } from './Button';
import { useAnnouncement } from './useAnnouncement';

export interface BannerProps {
    title: string;
    message?: string;
    /** warning: a problem. info: something to do with a rest. */
    tone?: 'warning' | 'info';
    /** The one way out. */
    actionLabel?: string;
    onAction?: () => void;
    /** The action is under way. */
    actionLoading?: boolean;
    style?: StyleProp<ViewStyle>;
}

/** Something that stays true until it is dealt with, with at most one way out. */
export const Banner = ({ title, message, tone = 'warning', actionLabel, onAction, actionLoading, style }: BannerProps) => {
    const spoken = [title, message].filter(Boolean).join('. ');
    useAnnouncement(spoken);
    return (
        <View style={[styles.banner, { borderColor: colors[tone] }, style]}>
            <View accessible accessibilityRole="alert" accessibilityLiveRegion="polite" accessibilityLabel={spoken} style={styles.text}>
                <AppText variant="rowTitle">{title}</AppText>
                {message !== undefined && <AppText variant="secondary" color="textMuted">{message}</AppText>}
            </View>
            {actionLabel !== undefined && onAction && (
                <Button title={actionLabel} onPress={onAction} loading={actionLoading} size="small" />
            )}
        </View>
    );
};

const styles = StyleSheet.create({
    banner: {
        alignItems: 'center',
        backgroundColor: colors.raised,
        borderRadius: radii.card,
        borderWidth: 1,
        flexDirection: 'row',
        flexWrap: 'wrap',
        gap: spacing.md,
        paddingHorizontal: spacing.lg,
        paddingVertical: 14,
    },
    // With large text the button moves to its own line instead of squeezing this.
    text: { flexBasis: 160, flexGrow: 1, flexShrink: 1 },
});
