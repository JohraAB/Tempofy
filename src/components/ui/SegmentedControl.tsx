import React from 'react';
import { Pressable, StyleProp, StyleSheet, View, ViewStyle } from 'react-native';
import { colors, radii, spacing } from '../../theme';
import { AppText } from './AppText';

export interface SegmentOption<T extends string | number> {
    value: T;
    label: string;
    /** The colour when it is chosen: pink, or blue for a rest. */
    tone?: 'primary' | 'info';
}

export interface SegmentedControlProps<T extends string | number> {
    /** What is being chosen, for screen readers. */
    label: string;
    options: readonly SegmentOption<T>[];
    value: T;
    onChange: (value: T) => void;
    disabled?: boolean;
    style?: StyleProp<ViewStyle>;
}

/** One choice out of a few. Every segment is 48 px high. */
export const SegmentedControl = <T extends string | number>({
    label,
    options,
    value,
    onChange,
    disabled = false,
    style,
}: SegmentedControlProps<T>) => (
    <View accessibilityRole="radiogroup" accessibilityLabel={label} style={[styles.group, disabled && styles.disabled, style]}>
        {options.map((option) => {
            const selected = option.value === value;
            const tone = option.tone ?? 'primary';
            return (
                <Pressable
                    key={option.value}
                    onPress={() => {
                        if (!selected) onChange(option.value);
                    }}
                    disabled={disabled}
                    accessibilityRole="radio"
                    accessibilityLabel={option.label}
                    accessibilityState={{ checked: selected, selected, disabled }}
                    style={({ pressed }) => [
                        styles.segment,
                        selected && { backgroundColor: colors[tone] },
                        pressed && !selected && styles.pressed,
                    ]}
                >
                    <AppText
                        variant="label"
                        align="center"
                        color={selected ? (tone === 'info' ? 'onLight' : 'onPrimary') : 'textMuted'}
                    >
                        {option.label}
                    </AppText>
                </Pressable>
            );
        })}
    </View>
);

const styles = StyleSheet.create({
    group: {
        backgroundColor: colors.raised,
        borderRadius: radii.control,
        flexDirection: 'row',
        padding: spacing.xs,
    },
    segment: {
        alignItems: 'center',
        borderRadius: radii.artwork,
        flex: 1,
        justifyContent: 'center',
        minHeight: 48,
        paddingHorizontal: spacing.xs,
    },
    pressed: { backgroundColor: colors.border },
    disabled: { opacity: 0.4 },
});
