import React from 'react';
import { StyleSheet, View } from 'react-native';
import { PatternStep } from '../../engine/patterns';
import { spokenStep } from '../../helpers/patternTexts';
import { MIN_TOUCH_SIZE, colors, radii } from '../../theme';
import { AppText } from '../ui';
import { TagName } from './TagName';

/** The steps of the pattern in a row, on a card. */
export const PatternStrip = ({ steps, names }: { steps: readonly PatternStep[]; names: (tagId: string) => string }) => {
    const oneEach = steps.every(({ count }) => count === 1);
    return (
        <View accessible accessibilityLabel={`The pattern: ${steps.map(step => spokenStep(step, names)).join('. ')}`} style={styles.strip}>
            {steps.map(({ count, tempo, tag }, index) => (
                // A step has no other identity than its place.
                <View key={index} style={styles.step}>
                    {!oneEach && <AppText variant="line" color="textMuted">{`${count} ×`}</AppText>}
                    {tempo !== null && <AppText variant="headerTitle" color="link">{tempo}</AppText>}
                    {tag !== null && <TagName name={names(tag)} />}
                    {tempo === null && tag === null && <AppText variant="label">Any track</AppText>}
                </View>
            ))}
        </View>
    );
};

const styles = StyleSheet.create({
    strip: { flexDirection: 'row', flexWrap: 'wrap', gap: 6 },
    step: {
        alignItems: 'center',
        backgroundColor: colors.ground,
        borderRadius: radii.control,
        columnGap: 6,
        flexDirection: 'row',
        maxWidth: '100%',
        minHeight: MIN_TOUCH_SIZE,
        paddingHorizontal: 10,
    },
});
