import React from 'react';
import { StyleProp, StyleSheet, TextInput, View, ViewStyle } from 'react-native';
import { MIN_TOUCH_SIZE, colors, fonts, radii, spacing } from '../../theme';
import { Icon } from './Icon';
import { IconButton } from './IconButton';

export interface SearchFieldProps {
    value: string;
    onChangeText: (value: string) => void;
    /** Shown while the field is empty, and its name for screen readers. */
    placeholder: string;
    style?: StyleProp<ViewStyle>;
}

export const SearchField = ({ value, onChangeText, placeholder, style }: SearchFieldProps) => (
    <View style={[styles.field, style]}>
        <Icon name="magnify" size={22} color="textMuted" />
        <TextInput
            value={value}
            onChangeText={onChangeText}
            placeholder={placeholder}
            placeholderTextColor={colors.textMuted}
            accessibilityLabel={placeholder}
            accessibilityRole="search"
            autoCapitalize="none"
            autoCorrect={false}
            returnKeyType="search"
            selectionColor={colors.link}
            style={styles.input}
        />
        {value !== '' && (
            <IconButton icon="close-circle" iconSize={20} color="textMuted" label="Clear search" onPress={() => onChangeText('')} />
        )}
    </View>
);

const styles = StyleSheet.create({
    field: {
        alignItems: 'center',
        backgroundColor: colors.raised,
        borderRadius: radii.control,
        flexDirection: 'row',
        gap: spacing.sm,
        minHeight: MIN_TOUCH_SIZE,
        paddingLeft: spacing.md,
    },
    // No lineHeight: iOS places the text of a one-line field too low with one.
    input: {
        color: colors.text,
        flex: 1,
        fontFamily: fonts.body,
        fontSize: 15,
        minHeight: MIN_TOUCH_SIZE,
        minWidth: 0,
        paddingRight: spacing.md,
        paddingVertical: spacing.sm,
    },
});
