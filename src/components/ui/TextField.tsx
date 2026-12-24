import React from 'react';
import { StyleSheet, TextInput, TextInputProps, View } from 'react-native';
import { colors, fonts, radii, spacing } from '../../theme';
import { AppText } from './AppText';

export interface TextFieldProps extends Pick<TextInputProps, 'autoFocus' | 'maxLength' | 'onSubmitEditing' | 'placeholder'> {
    label: string;
    value: string;
    onChangeText: (value: string) => void;
}

/** One line to type in, with its name above it. */
export const TextField = ({ label, ...input }: TextFieldProps) => (
    <View>
        <AppText variant="label" color="textMuted" accessible={false} importantForAccessibility="no">{label}</AppText>
        <TextInput
            {...input}
            placeholderTextColor={colors.textMuted}
            accessibilityLabel={label}
            autoCapitalize="sentences"
            returnKeyType="done"
            selectionColor={colors.link}
            style={styles.input}
        />
    </View>
);

const styles = StyleSheet.create({
    // No lineHeight: iOS places the text of a one-line field too low with one.
    input: {
        backgroundColor: colors.raised,
        borderColor: colors.textSubtle,
        borderRadius: radii.control,
        borderWidth: 1.5,
        color: colors.text,
        fontFamily: fonts.body,
        fontSize: 17,
        marginTop: spacing.sm,
        minHeight: 56,
        paddingHorizontal: spacing.lg,
        paddingVertical: spacing.sm,
    },
});
