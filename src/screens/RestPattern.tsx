import React, { useContext } from 'react';
import { StyleSheet, View } from 'react-native';
import { PatternEditor, PatternPreset } from '../components/PatternEditor';
import { AppText } from '../components/ui';
import { SettingsContext } from '../context/SettingsContext';
import { REST_PATTERN_LIMITS } from '../engine/patterns';
import { useKeptDraft } from '../helpers/useKeptDraft';
import { ColorName, colors, fonts, spacing } from '../theme';

const preset = (name: string, values: readonly number[]): PatternPreset => ({ name, values, numbers: `${values.join(', ')} s` });

const PRESETS = [
    preset('Same every time', [20]),
    preset('Short, short, long', [20, 20, 60]),
    preset('Getting longer', [15, 30, 45, 60]),
];

/** The rests of the timer, edited in seconds and stored in ms. */
export const RestPatternScreen = ({ navigation }: any) => {
    const { restPattern, setRestPattern } = useContext(SettingsContext);
    const [stored, setStored] = useKeptDraft(restPattern, setRestPattern, navigation);
    const rests = stored.map(length => length / 1000);

    return (
        <PatternEditor
            title="Rest pattern"
            intro="The timer takes these rests in this order, one each time the music stops. After the last one the pattern starts over."
            values={rests}
            onChange={values => setStored(values.map(value => value * 1000))}
            onDone={() => navigation.goBack()}
            presets={PRESETS}
            noun="Rest"
            unit="seconds"
            format={value => `${value} s`}
            min={REST_PATTERN_LIMITS.minLength / 1000}
            max={REST_PATTERN_LIMITS.maxLength / 1000}
            step={REST_PATTERN_LIMITS.step / 1000}
            minEntries={REST_PATTERN_LIMITS.minEntries}
            maxEntries={REST_PATTERN_LIMITS.maxEntries}
            color="info"
            summary={rests.length === 1
                ? `Every rest is ${rests[0]} s.`
                : `${rests.map(rest => `${rest} s`).join(', ')}, then again from the start.`}
            picture={(
                <View accessible={false} accessibilityElementsHidden importantForAccessibility="no-hide-descendants">
                    <View style={styles.blocks}>
                        {rests.map((rest, index) => (
                            <React.Fragment key={index}>
                                <View style={styles.play} />
                                <View style={[styles.rest, { flexGrow: rest }]}>
                                    <AppText variant="label" color="onLight" numberOfLines={1} allowFontScaling={false} style={styles.length}>{rest}</AppText>
                                </View>
                            </React.Fragment>
                        ))}
                    </View>
                    <View style={styles.legend}>
                        <Key color="primary" text="Music" />
                        <Key color="info" text="Rest, in seconds" />
                    </View>
                </View>
            )}
        />
    );
};

const Key = ({ color, text }: { color: ColorName; text: string }) => (
    <View style={styles.key}>
        <View style={[styles.square, { backgroundColor: colors[color] }]} />
        <AppText variant="secondary" color="textMuted">{text}</AppText>
    </View>
);

const styles = StyleSheet.create({
    blocks: { flexDirection: 'row', gap: spacing.xs, height: 36 },
    play: { backgroundColor: colors.primary, borderRadius: 6, width: 14 },
    rest: { alignItems: 'center', backgroundColor: colors.info, borderRadius: 6, flexBasis: 0, justifyContent: 'center', minWidth: 28 },
    length: { fontFamily: fonts.headingBold },
    legend: { columnGap: spacing.lg, flexDirection: 'row', flexWrap: 'wrap', marginTop: 10 },
    key: { alignItems: 'center', flexDirection: 'row', gap: 6 },
    square: { borderRadius: 3, height: 10, width: 10 },
});
