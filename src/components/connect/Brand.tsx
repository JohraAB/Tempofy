import React from 'react';
import { StyleSheet, View } from 'react-native';
import { colors, radii, spacing } from '../../theme';
import { AppText } from '../ui';

/** The app's mark and name. */
export const Brand = () => (
    <View style={styles.row}>
        <View style={styles.mark}>
            <View style={styles.ring} />
            <View style={styles.dot} />
        </View>
        <AppText variant="brand" style={styles.name}>Tempofy</AppText>
    </View>
);

const styles = StyleSheet.create({
    row: { alignItems: 'center', flex: 1, flexDirection: 'row', gap: spacing.md },
    mark: { backgroundColor: colors.primary, borderRadius: radii.card, height: 56, width: 56 },
    ring: { borderColor: colors.onPrimary, borderRadius: 17, borderWidth: 3, height: 34, left: 11, position: 'absolute', top: 11, width: 34 },
    dot: { backgroundColor: colors.onPrimary, borderRadius: 5, height: 10, left: 23, position: 'absolute', top: 23, width: 10 },
    name: { flexShrink: 1 },
});
