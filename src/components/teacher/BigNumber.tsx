import React from 'react';
import { StyleSheet, Text, View } from 'react-native';
import { lineHeightOf } from '../../helpers/teacherLayout';
import { ColorName, colors, fonts } from '../../theme';

/** The height that Space Grotesk asks for, in parts of the font size. */
const FONT_LINE = 1.28;

/**
 * A number as high as its digits. The font leaves room above and below them,
 * for letters that are not here, and a line height without that room cuts the
 * digits off on iOS: the text keeps its own height, in a box that is lower.
 */
export const BigNumber = ({ children, size, color = 'text' }: { children: string; size: number; color?: ColorName }) => {
    // Said outright: a text without a height takes that of the box.
    const height = Math.ceil(size * FONT_LINE);
    return (
        <View style={[styles.box, { height: lineHeightOf(size) }]}>
            <Text allowFontScaling={false} numberOfLines={1} style={[styles.number, { color: colors[color], fontSize: size, height, lineHeight: height }]}>{children}</Text>
        </View>
    );
};

const styles = StyleSheet.create({
    box: { justifyContent: 'center' },
    number: { flexShrink: 0, fontFamily: fonts.headingBold, fontVariant: ['tabular-nums'], includeFontPadding: false },
});
