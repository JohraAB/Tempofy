import React from 'react';
import { StyleSheet, View } from 'react-native';
import { colors, radii } from '../theme';
import { AppText } from './ui';

/** The tempo of a track, in a row. Only to read: it is not a button. */
export const BpmPill = ({ tempo }: { tempo: number | null }) => (
    <View style={styles.pill}>
        <AppText variant="numeral">{tempo ?? '–'}</AppText>
    </View>
);

const styles = StyleSheet.create({
    pill: {
        alignItems: 'center',
        backgroundColor: colors.border,
        borderRadius: radii.full,
        minWidth: 52,
        paddingHorizontal: 12,
        paddingVertical: 5,
    },
});
