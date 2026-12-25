import React from 'react';
import { Pressable, StyleSheet } from 'react-native';
import { MIN_TOUCH_SIZE, colors, radii } from '../../theme';
import { AppText } from '../ui';

/** One of a few choices, each as wide as its words. Put them in a View with accessibilityRole="radiogroup". */
export const ChoiceChip = ({ label, selected, onPress }: { label: string; selected: boolean; onPress: () => void }) => (
    <Pressable
        onPress={onPress}
        accessibilityRole="radio"
        accessibilityLabel={label}
        accessibilityState={{ checked: selected, selected }}
        style={({ pressed }) => [styles.chip, selected && styles.selected, pressed && styles.pressed]}
    >
        <AppText variant="rowTitle" color={selected ? 'onLight' : 'text'}>{label}</AppText>
    </Pressable>
);

const styles = StyleSheet.create({
    chip: {
        backgroundColor: colors.raised,
        borderRadius: radii.control,
        justifyContent: 'center',
        maxWidth: '100%',
        minHeight: MIN_TOUCH_SIZE,
        paddingHorizontal: 14,
        paddingVertical: 6,
    },
    selected: { backgroundColor: colors.text },
    pressed: { opacity: 0.75 },
});
