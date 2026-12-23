import React from 'react';
import { StyleProp, StyleSheet, View, ViewStyle } from 'react-native';
import { colors, radii, spacing } from '../../theme';

export interface CardProps {
    children: React.ReactNode;
    style?: StyleProp<ViewStyle>;
}

/** A raised panel for things that belong together. */
export const Card = ({ children, style }: CardProps) => <View style={[styles.card, style]}>{children}</View>;

const styles = StyleSheet.create({
    card: { backgroundColor: colors.raised, borderRadius: radii.card, paddingHorizontal: spacing.lg, paddingVertical: spacing.md },
});
