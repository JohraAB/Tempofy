import React, { useContext } from 'react';
import { StyleSheet, View } from 'react-native';
import { TagsContext } from '../context/TagsContext';
import { SetupSettings as Values, setupRows } from '../helpers/setups';
import { colors, spacing } from '../theme';
import { AppText, Card, SectionHeading } from './ui';

/** Everything a setup holds, line by line. */
export const SetupSettings = ({ settings }: { settings: Values }) => {
    const { nameOf } = useContext(TagsContext);
    return (
        <View>
            <SectionHeading title="What is saved" style={styles.heading} />
            <Card style={styles.card}>
                {setupRows(settings, nameOf).map(({ label, value }, index) => (
                    <View key={label} accessible style={[styles.row, index > 0 && styles.divided]}>
                        <AppText variant="rowTitle">{label}</AppText>
                        <AppText variant="line" color="textMuted" align="right" style={styles.value}>{value}</AppText>
                    </View>
                ))}
            </Card>
        </View>
    );
};

const styles = StyleSheet.create({
    heading: { marginTop: spacing.lg, paddingBottom: 6, paddingHorizontal: spacing.xs },
    card: { paddingVertical: 0 },
    // The value goes under its name when they do not fit beside each other.
    row: { alignContent: 'center', alignItems: 'center', columnGap: spacing.md, flexDirection: 'row', flexWrap: 'wrap', minHeight: 52, paddingVertical: spacing.sm },
    divided: { borderTopColor: colors.border, borderTopWidth: 1 },
    value: { flexGrow: 1, flexShrink: 1 },
});
