import React from 'react';
import { StyleSheet, View } from 'react-native';
import { colors, radii, spacing } from '../../theme';
import { AppText } from './AppText';
import { Button } from './Button';
import { Icon, IconName } from './Icon';
import { ScreenContainer } from './ScreenContainer';

export interface MessageProps {
    icon: IconName;
    warning?: boolean;
    title: string;
    text: string;
    action: string;
    onAction: () => void;
}

/** One message in the middle of the screen, with one thing to do about it. */
export const Message = ({ icon, warning = false, title, text, action, onAction }: MessageProps) => (
    <ScreenContainer edges={[]} contentStyle={styles.message}>
        <View style={styles.icon}>
            <Icon name={icon} size={28} color={warning ? 'warning' : 'link'} />
        </View>
        <AppText variant="trackTitle" heading align="center" style={styles.title}>{title}</AppText>
        <AppText variant="line" color="textMuted" align="center" style={styles.text}>{text}</AppText>
        <Button title={action} size="medium" onPress={onAction} style={styles.action} />
    </ScreenContainer>
);

const styles = StyleSheet.create({
    message: { alignItems: 'center', justifyContent: 'center', paddingBottom: 80, paddingHorizontal: spacing.xxl },
    icon: {
        alignItems: 'center',
        backgroundColor: colors.raised,
        borderRadius: radii.card,
        height: 56,
        justifyContent: 'center',
        width: 56,
    },
    title: { marginTop: 20 },
    text: { lineHeight: 22, marginTop: spacing.sm },
    action: { marginTop: spacing.xl },
});
