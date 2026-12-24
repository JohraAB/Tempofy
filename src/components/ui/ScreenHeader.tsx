import React from 'react';
import { StyleSheet, View } from 'react-native';
import { spacing } from '../../theme';
import { AppText } from './AppText';
import { IconButton } from './IconButton';
import { useWindowControls } from './useWindowControls';

export interface ScreenHeaderProps {
    title: string;
    /** A second line that comes and goes. Null keeps its room, so that nothing under the header moves. */
    subtitle?: string | null;
    /** large: the title of a main screen. compact: a smaller title beside the back button. */
    variant?: 'large' | 'compact';
    /** Shows a back button. */
    onBack?: () => void;
    /** Where back goes, for screen readers. */
    backLabel?: string;
    /** Buttons at the right end. */
    actions?: React.ReactNode;
}

export const ScreenHeader = ({ title, subtitle, variant = 'large', onBack, backLabel = 'Back', actions }: ScreenHeaderProps) => {
    const large = variant === 'large';
    const controls = useWindowControls();
    const titleVariant = large ? 'screenTitle' : 'headerTitle';
    const titleText = (
        <AppText variant={titleVariant} heading numberOfLines={subtitle ? 1 : 2} style={subtitle === undefined && styles.title}>
            {title}
        </AppText>
    );
    return (
        <View style={[styles.header, large ? styles.large : styles.compact, !onBack && styles.withoutBack, controls > 0 && { paddingLeft: controls }]}>
            {onBack && <IconButton icon="chevron-left" iconSize={large ? 32 : 28} label={backLabel} onPress={onBack} />}
            {subtitle === undefined ? titleText : (
                <View style={styles.title}>
                    {/* Two lines of the title: the highest it gets, with or without the second line. */}
                    <View testID="title-room" accessible={false} accessibilityElementsHidden importantForAccessibility="no-hide-descendants" style={styles.room}>
                        <AppText variant={titleVariant}>{' \n '}</AppText>
                    </View>
                    <View style={[StyleSheet.absoluteFill, styles.lines]}>
                        {titleText}
                        {subtitle !== null && (
                            <AppText variant="secondary" color="textMuted" numberOfLines={1} accessibilityLiveRegion="polite">{subtitle}</AppText>
                        )}
                    </View>
                </View>
            )}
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
    room: { opacity: 0 },
    lines: { justifyContent: 'center' },
});
