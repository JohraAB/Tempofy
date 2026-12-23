import React from 'react';
import { StyleProp, Text, TextProps, TextStyle } from 'react-native';
import { ColorName, TypographyName, colors, typography } from '../../theme';

export interface AppTextProps extends Omit<TextProps, 'style'> {
    /** The text style, by its name in the theme. */
    variant?: TypographyName;
    color?: ColorName;
    align?: TextStyle['textAlign'];
    /** Announce it as a heading. */
    heading?: boolean;
    style?: StyleProp<TextStyle>;
}

// Titles are large to begin with, so they stop growing before one word fills
// the screen. All other text follows the user's text size all the way.
const LARGE_FONT_SIZE = 24;
const LARGE_MAX_MULTIPLIER = 1.5;

/** Text in the app's fonts. It grows with the user's text size. */
export const AppText = ({ variant = 'body', color = 'text', align, heading, style, ...rest }: AppTextProps) => (
    <Text
        maxFontSizeMultiplier={typography[variant].fontSize >= LARGE_FONT_SIZE ? LARGE_MAX_MULTIPLIER : undefined}
        accessibilityRole={heading ? 'header' : undefined}
        {...rest}
        style={[typography[variant], { color: colors[color] }, align && { textAlign: align }, style]}
    />
);
