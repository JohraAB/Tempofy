import React from 'react';
import { StyleProp, StyleSheet, View, ViewStyle } from 'react-native';
import { colors, radii, spacing } from '../../theme';
import { AppText } from './AppText';
import { Button } from './Button';
import { useAnnouncement } from './useAnnouncement';
import { useLargeText } from './useLargeText';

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
    /** A large button under the text, for a screen where this is the one thing to do. */
    stacked?: boolean;
    /** Leave it to another copy of it to be read out. */
    silent?: boolean;
    style?: StyleProp<ViewStyle>;
}

/** Something that stays true until it is dealt with, with at most one way out. */
export const Banner = ({ title, message, tone = 'warning', actionLabel, onAction, actionLoading, stacked: big = false, silent = false, style }: BannerProps) => {
    // With large text the button goes under it instead of squeezing it.
    const largeText = useLargeText();
    const stacked = big || largeText;
    const spoken = [title, message].filter(Boolean).join('. ');
    useAnnouncement(silent ? '' : spoken);
    return (
        <View style={[styles.banner, stacked && styles.stacked, { borderColor: colors[tone] }, style]}>
            <View accessible accessibilityRole="alert" accessibilityLiveRegion="polite" accessibilityLabel={spoken} style={stacked ? undefined : styles.text}>
                <AppText variant={big ? 'headerTitle' : 'rowTitle'}>{title}</AppText>
                {message !== undefined && <AppText variant="secondary" color="textMuted">{message}</AppText>}
            </View>
            {actionLabel !== undefined && onAction && (
                <Button title={actionLabel} onPress={onAction} loading={actionLoading} size={stacked ? 'large' : 'small'} />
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
    stacked: { alignItems: 'stretch', flexDirection: 'column', flexWrap: 'nowrap', padding: spacing.lg },
    text: { flexBasis: 160, flexGrow: 1, flexShrink: 1 },
});
