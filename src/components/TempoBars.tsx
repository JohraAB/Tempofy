import React from 'react';
import { StyleSheet, View } from 'react-native';
import { colors } from '../theme';

export interface TempoBarsProps {
    /** Of each step; null for one without a tempo, which is as low as a bar gets. */
    tempos: readonly (number | null)[];
    /** The step to point out; the others are grey. All are pink without it. */
    current?: number | null;
}

const HEIGHT = 40;

/** A tempo pattern as a small picture. The text beside it says the same. */
export const TempoBars = ({ tempos, current }: TempoBarsProps) => (
    <View accessible={false} accessibilityElementsHidden importantForAccessibility="no-hide-descendants" style={styles.bars}>
        {tempos.map((tempo, index) => (
            <View
                // A pattern has no other identity than its order.
                key={index}
                style={[
                    styles.bar,
                    tempos.length > 3 && styles.narrow,
                    { height: tempo === null ? 12 : barHeight(tempo, 12, HEIGHT) },
                    typeof current === 'number' && current !== index && styles.other,
                ]}
            />
        ))}
    </View>
);

/** The height of a tempo's bar between two heights: 60 BPM is the lowest, 180 the highest. */
export const barHeight = (tempo: number, lowest: number, highest: number): number => (
    Math.round(lowest + Math.min(1, Math.max(0, (tempo - 60) / 120)) * (highest - lowest))
);

const styles = StyleSheet.create({
    bars: { alignItems: 'flex-end', flexDirection: 'row', gap: 4, height: HEIGHT },
    bar: { backgroundColor: colors.primary, borderRadius: 4, width: 14 },
    narrow: { borderRadius: 3, width: 8 },
    other: { backgroundColor: colors.borderStrong },
});
