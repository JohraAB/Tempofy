import React from 'react';
import { Pressable, StyleSheet } from 'react-native';
import { MIN_TOUCH_SIZE, colors, radii, spacing } from '../../theme';
import { AppText } from './AppText';

export interface SortChipProps {
    label: string;
    selected: boolean;
    onPress: () => void;
}

/** One of a row of choices. Put the row in a View with accessibilityRole="radiogroup". */
export const SortChip = ({ label, selected, onPress }: SortChipProps) => (
    <Pressable
        onPress={onPress}
        accessibilityRole="radio"
        accessibilityLabel={label}
        accessibilityState={{ checked: selected, selected }}
        style={({ pressed }) => [styles.chip, selected && styles.selected, pressed && styles.pressed]}
    >
        <AppText variant="label" color={selected ? 'onLight' : 'text'}>{label}</AppText>
    </Pressable>
);

const styles = StyleSheet.create({
    chip: {
        alignItems: 'center',
        backgroundColor: colors.raised,
        borderRadius: radii.full,
        justifyContent: 'center',
        minHeight: MIN_TOUCH_SIZE,
        paddingHorizontal: spacing.lg,
    },
    selected: { backgroundColor: colors.text },
    pressed: { opacity: 0.75 },
});
