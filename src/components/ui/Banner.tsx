import React from 'react';
import { StyleProp, StyleSheet, View, ViewStyle } from 'react-native';
import { colors, radii, spacing } from '../../theme';
import { AppText } from './AppText';
import { Button } from './Button';
import { useAnnouncement } from './useAnnouncement';
import { useLargeText } from './useLargeText';
import { useLowWindow } from './useLowWindow';

export interface BannerProps {
    title: string;
    message?: string;
    /** No room for the message: it is only read out. */
    brief?: boolean;
    /** warning: a problem. info: something to do with a rest. */
    tone?: 'warning' | 'info';
    /** The way out. */
    actionLabel?: string;
    onAction?: () => void;
    /** Another way out, for a problem that can be left behind. */
    otherLabel?: string;
    onOther?: () => void;
    /** The action is under way. */
    actionLoading?: boolean;
    /** A large button under the text, for a screen where this is the one thing to do. */
    stacked?: boolean;
    /** Leave it to another copy of it to be read out. */
    silent?: boolean;
    style?: StyleProp<ViewStyle>;
}

/** Something that stays true until it is dealt with, with a way out. */
export const Banner = ({ title, message, brief = false, tone = 'warning', actionLabel, onAction, actionLoading, otherLabel, onOther, stacked: big = false, silent = false, style }: BannerProps) => {
    // With large text the button goes under it instead of squeezing it. A
    // phone on its side has the width for both, and not the height.
    const largeText = useLargeText();
    const lowWindow = useLowWindow();
    const stacked = big || (largeText && !lowWindow);
    const spoken = [title, message].filter(Boolean).join('. ');
    useAnnouncement(silent ? '' : spoken);
    return (
        <View style={[styles.banner, stacked && styles.stacked, { borderColor: colors[tone] }, style]}>
            <View accessible accessibilityRole="alert" accessibilityLiveRegion="polite" accessibilityLabel={spoken} style={stacked ? undefined : styles.text}>
                <AppText variant={big ? 'headerTitle' : 'rowTitle'}>{title}</AppText>
                {message !== undefined && !brief && <AppText variant="secondary" color="textMuted">{message}</AppText>}
            </View>
            {actionLabel !== undefined && onAction && (
                <View style={stacked && styles.actions}>
                    <Button title={actionLabel} onPress={onAction} loading={actionLoading} size={stacked ? 'large' : 'small'} style={stacked && styles.action} />
                    {otherLabel !== undefined && onOther && (
                        <Button title={otherLabel} onPress={onOther} variant="tonal" size={stacked ? 'large' : 'small'} style={stacked && styles.action} />
                    )}
                </View>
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
    // Under each other when they do not fit beside each other.
    actions: { flexDirection: 'row', flexWrap: 'wrap', gap: spacing.sm },
    action: { flexGrow: 1 },
    text: { flexBasis: 160, flexGrow: 1, flexShrink: 1 },
});
