import React from 'react';
import { StyleSheet, View } from 'react-native';
import { spacing } from '../../theme';
import { AppText } from './AppText';
import { IconButton } from './IconButton';
import { useWindowControls } from './useWindowControls';

export interface ScreenHeaderProps {
    title: string;
    /** large: the title of a main screen. compact: a smaller title beside the back button. */
    variant?: 'large' | 'compact';
    /** Shows a back button. */
    onBack?: () => void;
    /** Where back goes, for screen readers. */
    backLabel?: string;
    /** Buttons at the right end. */
    actions?: React.ReactNode;
}

export const ScreenHeader = ({ title, variant = 'large', onBack, backLabel = 'Back', actions }: ScreenHeaderProps) => {
    const large = variant === 'large';
    const controls = useWindowControls();
    return (
        <View style={[styles.header, large ? styles.large : styles.compact, !onBack && styles.withoutBack, controls > 0 && { paddingLeft: controls }]}>
            {onBack && <IconButton icon="chevron-left" iconSize={large ? 32 : 28} label={backLabel} onPress={onBack} />}
            <AppText variant={large ? 'screenTitle' : 'headerTitle'} heading numberOfLines={2} style={styles.title}>
                {title}
            </AppText>
            {actions}
        </View>
    );
};

const styles = StyleSheet.create({
    header: { alignItems: 'center', flexDirection: 'row', paddingHorizontal: spacing.sm },
    large: { minHeight: 56 },
    compact: { minHeight: 48 },
    withoutBack: { paddingLeft: spacing.lg },
    title: { flex: 1 },
});
