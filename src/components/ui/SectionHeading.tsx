import React from 'react';
import { StyleProp, StyleSheet, View, ViewStyle } from 'react-native';
import { spacing } from '../../theme';
import { AppText } from './AppText';

export interface SectionHeadingProps {
    title: string;
    style?: StyleProp<ViewStyle>;
}

/** The heading of a group of rows. */
export const SectionHeading = ({ title, style }: SectionHeadingProps) => (
    <View style={[styles.container, style]}>
        <AppText variant="label" color="textMuted" heading>{title}</AppText>
    </View>
);

const styles = StyleSheet.create({
    container: { justifyContent: 'flex-end', minHeight: 32, paddingHorizontal: spacing.lg },
});
