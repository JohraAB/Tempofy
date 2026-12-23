import React from 'react';
import { DimensionValue, StyleSheet, View } from 'react-native';
import { colors, radii, spacing } from '../../theme';

export interface SkeletonRowProps {
    /** The width of the bar that stands in for the title. */
    titleWidth?: DimensionValue;
    /** Rows further down are fainter. */
    opacity?: number;
}

/** A row-shaped placeholder while a list loads. Say what is loading in text beside it. */
export const SkeletonRow = ({ titleWidth = 160, opacity = 1 }: SkeletonRowProps) => (
    <View
        testID="skeleton-row"
        accessible={false}
        accessibilityElementsHidden
        importantForAccessibility="no-hide-descendants"
        style={[styles.row, { opacity }]}
    >
        <View style={styles.artwork} />
        <View style={styles.text}>
            <View style={[styles.title, { width: titleWidth }]} />
            <View style={styles.subtitle} />
        </View>
    </View>
);

const styles = StyleSheet.create({
    row: { alignItems: 'center', flexDirection: 'row', gap: spacing.md, height: 60, paddingHorizontal: spacing.lg },
    artwork: { backgroundColor: colors.raised, borderRadius: radii.artwork, height: 48, width: 48 },
    text: { flex: 1, gap: 10 },
    title: { backgroundColor: colors.border, borderRadius: 6, height: 12, maxWidth: '100%' },
    subtitle: { backgroundColor: colors.raised, borderRadius: 5, height: 10, width: 72 },
});
