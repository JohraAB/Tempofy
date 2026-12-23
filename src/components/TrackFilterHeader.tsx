import React, { useContext } from 'react';
import { StyleSheet, View } from 'react-native';
import { SettingsContext } from '../context/SettingsContext';
import { formatTempos } from '../helpers/format';
import { TempoChoice } from '../helpers/settings';
import { TempoLimits } from '../helpers/tempo';
import { TempoStepper } from '../helpers/useTempoStepper';
import { colors, radii, spacing } from '../theme';
import { DanceControls } from './DanceControls';
import { StepButton } from './StepButton';
import { TempoBars } from './TempoBars';
import { TimerControls } from './TimerControls';
import { AppText, Button, Card, SegmentOption, SegmentedControl, Slider, useLargeText } from './ui';

const MODES: SegmentOption<TempoChoice>[] = [
    { value: 'single', label: 'One tempo', tone: 'light' },
    { value: 'dance', label: 'Dance', tone: 'light' },
    { value: 'pattern', label: 'Tempo pattern', tone: 'light' },
];

export interface TrackFilterHeaderProps {
    stepper: TempoStepper;
    limits: TempoLimits;
    /** The same for the bars a minute of a dance. */
    bars: TempoStepper;
    onChooseDance: () => void;
    onChangeMode: (mode: TempoChoice) => void;
    /** The slider was let go. */
    onSlideEnd: (tempo: number) => void;
    onEditTempos: () => void;
    onEditRests: () => void;
    /** Left out when no track matches: what to do about that needs the room. */
    showTimer: boolean;
}

/** Which tracks of the playlist to play, and for how long. */
export const TrackFilterHeader = ({
    stepper, limits, bars, onChooseDance, onChangeMode, onSlideEnd, onEditTempos, onEditRests, showTimer,
}: TrackFilterHeaderProps) => {
    const { bpmRange, tempoMode, tempoPattern } = useContext(SettingsContext);
    const largeText = useLargeText();
    const { shown, at, step, preview, canLess, canMore } = stepper;
    const middle = Math.round((limits.min + limits.max) / 2);
    const rangeText = shown === null ? 'tempo' : `to ${shown + bpmRange} BPM`;

    return (
        <Card style={styles.card}>
            <SegmentedControl label="Tempo mode" options={MODES} value={tempoMode} onChange={onChangeMode} onCard stacked={largeText} />

            {tempoMode === 'dance' ? (
                <DanceControls stepper={bars} onChooseDance={onChooseDance} />
            ) : tempoMode === 'single' ? (
                <View>
                    <View style={styles.tempo}>
                        <View
                            accessible
                            accessibilityLabel={shown === null ? 'Only play tracks at any tempo' : `Only play tracks at ${shown} ${rangeText}`}
                            style={styles.number}
                        >
                            <AppText variant="secondary" color="textMuted">Only play tracks at</AppText>
                            <View style={styles.baseline}>
                                <AppText variant="tempo" color="link">{shown ?? 'Any'}</AppText>
                                <AppText variant="secondary" color="textMuted">{rangeText}</AppText>
                            </View>
                        </View>
                        <View style={styles.buttons}>
                            <StepButton icon="minus" label="2 BPM slower" step={() => step(-2)} disabled={!canLess} />
                            <StepButton icon="plus" label="2 BPM faster" step={() => step(2)} disabled={!canMore} />
                        </View>
                    </View>
                    <View style={styles.slider}>
                        <StepButton text="−10" label="10 BPM slower" step={() => step(-10)} disabled={!canLess} />
                        <View style={styles.grow}>
                            <Slider
                                label="Tempo"
                                value={shown ?? at ?? middle}
                                min={limits.min}
                                max={limits.max}
                                step={2}
                                valueText={shown === null ? 'Any tempo' : `${shown} ${rangeText}`}
                                onSlide={preview}
                                onSlideEnd={onSlideEnd}
                                muted={shown === null}
                            />
                            <View accessible={false} accessibilityElementsHidden importantForAccessibility="no-hide-descendants" style={styles.ends}>
                                <AppText variant="secondary" color="textMuted" maxFontSizeMultiplier={1.5}>{limits.min}</AppText>
                                <AppText variant="secondary" color="textMuted" maxFontSizeMultiplier={1.5}>{limits.max} BPM</AppText>
                            </View>
                        </View>
                        <StepButton text="+10" label="10 BPM faster" step={() => step(10)} disabled={!canMore} />
                    </View>
                </View>
            ) : (
                <View style={styles.pattern}>
                    <TempoBars tempos={tempoPattern} />
                    <View accessible style={styles.grow}>
                        <AppText variant="trackTitle" color="link" maxFontSizeMultiplier={1.3}>{formatTempos(tempoPattern)}</AppText>
                        <AppText variant="secondary" color="textMuted">One track at each, then again</AppText>
                    </View>
                    <Button title="Edit" variant="tonal" size="compact" onPress={onEditTempos} accessibilityLabel="Edit the tempo pattern" />
                </View>
            )}

            {showTimer && <TimerControls onEditRests={onEditRests} />}
        </Card>
    );
};

const styles = StyleSheet.create({
    card: { backgroundColor: colors.raised, borderRadius: radii.card, gap: spacing.sm, marginHorizontal: spacing.lg, marginTop: spacing.sm },
    tempo: { alignItems: 'flex-end', columnGap: spacing.sm, flexDirection: 'row', flexWrap: 'wrap' },
    number: { flexGrow: 1, flexShrink: 1 },
    baseline: { alignItems: 'baseline', columnGap: spacing.sm, flexDirection: 'row', flexWrap: 'wrap' },
    buttons: { flexDirection: 'row', gap: spacing.sm, marginLeft: 'auto' },
    slider: { flexDirection: 'row', gap: spacing.sm, marginTop: spacing.sm },
    grow: { flex: 1 },
    ends: { flexDirection: 'row', justifyContent: 'space-between', marginTop: -6 },
    pattern: { alignItems: 'center', flexDirection: 'row', gap: 14, minHeight: 56 },
});
