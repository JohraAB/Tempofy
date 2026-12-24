import React from 'react';
import { Pressable, StyleProp, StyleSheet, View, ViewStyle } from 'react-native';
import { ColorName, colors, radii, spacing } from '../../theme';
import { AppText } from './AppText';

type SegmentTone = 'primary' | 'info' | 'light';

const TONES: Record<SegmentTone, { fill: ColorName; text: ColorName }> = {
    primary: { fill: 'primary', text: 'onPrimary' },
    info: { fill: 'info', text: 'onLight' },
    light: { fill: 'text', text: 'onLight' },
};

export interface SegmentOption<T extends string | number> {
    value: T;
    label: string;
    /** The colour when it is chosen: pink, blue for a rest, or light. */
    tone?: SegmentTone;
}

export interface SegmentedControlProps<T extends string | number> {
    /** What is being chosen, for screen readers. */
    label: string;
    options: readonly SegmentOption<T>[];
    value: T;
    onChange: (value: T) => void;
    disabled?: boolean;
    /** It lies on a card, so its own ground is the darker one. */
    onCard?: boolean;
    /** One under the other: for large text, where a word would break in the middle. */
    stacked?: boolean;
    style?: StyleProp<ViewStyle>;
}

/** One choice out of a few. Every segment is 48 px high. */
export const SegmentedControl = <T extends string | number>({
    label,
    options,
    value,
    onChange,
    disabled = false,
    onCard = false,
    stacked = false,
    style,
}: SegmentedControlProps<T>) => (
    <View accessibilityRole="radiogroup" accessibilityLabel={label} style={[styles.group, onCard && styles.onCard, stacked && styles.stacked, disabled && styles.disabled, style]}>
        {options.map((option) => {
            const selected = option.value === value;
            const tone = TONES[option.tone ?? 'primary'];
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
                        stacked && styles.stackedSegment,
                        selected && { backgroundColor: colors[tone.fill] },
                        pressed && !selected && styles.pressed,
                    ]}
                >
                    <AppText
                        variant="label"
                        align="center"
                        color={selected ? tone.text : 'textMuted'}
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
    onCard: { backgroundColor: colors.ground },
    stacked: { flexDirection: 'column' },
    stackedSegment: { flex: 0 },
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
