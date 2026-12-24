import React from 'react';
import { Image, StyleSheet, View } from 'react-native';
import { spacing } from '../../theme';
import { AppText } from '../ui';

/** The app's mark and name. The mark is made from logo/directions by logo/make.mjs. */
export const Brand = () => (
    <View style={styles.row}>
        <Image source={require('../../../assets/mark.png')} style={styles.mark} accessible={false} />
        <AppText variant="brand" style={styles.name}>Tempofy</AppText>
    </View>
);

const styles = StyleSheet.create({
    row: { alignItems: 'center', flex: 1, flexDirection: 'row', gap: spacing.md },
    mark: { height: 56, width: 56 },
    name: { flexShrink: 1 },
});
