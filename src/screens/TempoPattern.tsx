import React, { useContext } from 'react';
import { StyleSheet, View } from 'react-native';
import { PatternEditor, PatternPreset } from '../components/PatternEditor';
import { barHeight } from '../components/TempoBars';
import { AppText } from '../components/ui';
import { SettingsContext } from '../context/SettingsContext';
import { TEMPO_PATTERN_LIMITS, stepsFromTempos, temposOf } from '../engine/patterns';
import { countOf } from '../helpers/format';
import { filterByTempo } from '../helpers/trackSelection';
import { TrackObject } from '../helpers/types';
import { useKeptDraft } from '../helpers/useKeptDraft';
import { colors, spacing } from '../theme';

const preset = (name: string, values: readonly number[]): PatternPreset => ({ name, values, numbers: values.join(', ') });

const PRESETS = [
    preset('Fast, slow', [150, 110]),
    preset('Build up', [110, 125, 140, 155]),
    preset('Pyramid', [110, 130, 150, 130]),
];

/** The tempos of the tempo pattern. With a playlist it says how many of its tracks each tempo has. */
export const TempoPatternScreen = ({ route, navigation }: any) => {
    const { patternSteps, setPatternSteps, bpmRange } = useContext(SettingsContext);
    const [steps, setSteps] = useKeptDraft(patternSteps, setPatternSteps, navigation);
    // This editor only knows tempos: one track at each, without a tag.
    const tempos = temposOf(steps);
    const setTempos = (values: number[]) => setSteps(stepsFromTempos(values));
    const tracks: readonly TrackObject[] | undefined = route.params?.tracks;

    const describe = (tempo: number) => {
        const range = `${tempo} to ${tempo + bpmRange}`;
        if (!tracks) return { text: `${range} BPM` };
        const count = filterByTempo(tracks, tempo, bpmRange).length;
        return count > 0 ? { text: `${range} · ${countOf(count, 'track')}` } : { text: 'No tracks, skipped', warning: true };
    };

    return (
        <PatternEditor
            title="Tempo pattern"
            intro="Each new track is picked at the next tempo in the list. After the last tempo the pattern starts over."
            values={tempos}
            onChange={setTempos}
            onDone={() => navigation.goBack()}
            presets={PRESETS}
            noun="Tempo"
            unit="BPM"
            format={String}
            describe={describe}
            min={TEMPO_PATTERN_LIMITS.editorMinTempo}
            max={TEMPO_PATTERN_LIMITS.editorMaxTempo}
            step={TEMPO_PATTERN_LIMITS.editorStep}
            minEntries={TEMPO_PATTERN_LIMITS.minSteps}
            maxEntries={TEMPO_PATTERN_LIMITS.maxSteps}
            color="link"
            summary={`${tempos.join(' → ')}, then again from the start.`}
            picture={(
                <View accessible={false} accessibilityElementsHidden importantForAccessibility="no-hide-descendants" style={styles.bars}>
                    {tempos.map((tempo, index) => (
                        <View key={index} style={styles.column}>
                            <AppText variant="numeral" maxFontSizeMultiplier={1.3}>{tempo}</AppText>
                            <View style={[styles.bar, { height: barHeight(tempo, 12, 72) }]} />
                        </View>
                    ))}
                </View>
            )}
        />
    );
};

const styles = StyleSheet.create({
    bars: { alignItems: 'flex-end', flexDirection: 'row', gap: spacing.sm, minHeight: 96 },
    column: { alignItems: 'center', flex: 1, gap: spacing.xs, maxWidth: 64 },
    bar: { backgroundColor: colors.primary, borderRadius: 6, width: '100%' },
});
