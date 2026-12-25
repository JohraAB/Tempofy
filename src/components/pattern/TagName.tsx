import React from 'react';
import { StyleProp, StyleSheet, TextStyle, View, ViewStyle } from 'react-native';
import { ColorName, TypographyName, colors, fonts, typography } from '../../theme';
import { AppText } from '../ui';

export interface TagNameProps {
    /** The full name. */
    name: string;
    variant?: TypographyName;
    color?: ColorName;
    textStyle?: StyleProp<TextStyle>;
    /** False where the text has a size of its own, for reading from afar. */
    scales?: boolean;
    style?: StyleProp<ViewStyle>;
}

/** The name of a tag on one line. What stands before the slash is cut first, so that the sub tag can be read. */
export const TagName = ({ name, variant = 'label', color, textStyle, scales = true, style }: TagNameProps) => {
    const slash = name.indexOf('/');
    const { fontSize = typography[variant].fontSize } = StyleSheet.flatten(textStyle) ?? {};
    // Room for a letter and the dots, and no more than a short word needs.
    const least = Math.min(slash * 0.3, 1.6) * fontSize;
    const text = { variant, color, numberOfLines: 1, ...(!scales && { allowFontScaling: false }) };
    return (
        <View style={[styles.name, style]}>
            {slash > 0 && <AppText {...text} style={[textStyle, styles.above, { minWidth: least }]}>{name.slice(0, slash)}</AppText>}
            <AppText {...text} style={[textStyle, styles.own]}>{slash > 0 ? name.slice(slash) : name}</AppText>
        </View>
    );
};

/** The outline is as pink as the tempo: both are what the step asks for. */
export const TagChip = ({ name, size = 16, border = 1, scales = true, style }: { name: string; size?: number; border?: number; scales?: boolean; style?: StyleProp<ViewStyle> }) => (
    <TagName
        name={name}
        scales={scales}
        textStyle={{ fontFamily: fonts.bodyMedium, fontSize: size, lineHeight: Math.round(size * (scales ? 1.5 : 1.25)) }}
        style={[styles.chip, { borderRadius: size > 30 ? 16 : 8, borderWidth: border, paddingHorizontal: Math.round(size * 0.55) }, style]}
    />
);

const styles = StyleSheet.create({
    name: { flexDirection: 'row', flexShrink: 1, maxWidth: '100%', minWidth: 0 },
    // Of what is too wide, this gives way first.
    above: { flexShrink: 1000 },
    own: { flexShrink: 1 },
    chip: { borderColor: colors.link },
});
