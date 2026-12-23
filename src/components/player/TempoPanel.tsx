import React, { useContext, useMemo } from 'react';
import { StyleSheet, View } from 'react-native';
import { getAnalytics, logEvent } from '@react-native-firebase/analytics';
import { NowPlayingContext } from '../../context/NowPlayingContext';
import { SettingsContext } from '../../context/SettingsContext';
import { middleTempo, tempoLimits } from '../../helpers/tempo';
import { filterByTempo } from '../../helpers/trackSelection';
import { useTempoStepper } from '../../helpers/useTempoStepper';
import { spacing } from '../../theme';
import { StepButton } from '../StepButton';
import { TempoBars } from '../TempoBars';
import { AppText, Button, Icon, useLargeText } from '../ui';
import { NowPlayingView } from './useNowPlayingView';

export interface TempoPanelProps {
    view: NowPlayingView;
    onEditPattern: () => void;
    onFixTempo: () => void;
}

/** The tempo that is asked for, the tempo of the track, and the ways to change either. */
export const TempoPanel = ({ view, onEditPattern, onFixTempo }: TempoPanelProps) => {
    const { selection, setSelectedTempo, tempo, restStartsTrack } = useContext(NowPlayingContext);
    const { bpmRange, tempoPattern } = useContext(SettingsContext);
    const limits = useMemo(() => tempoLimits(selection.tracks), [selection.tracks]);
    const middle = useMemo(() => middleTempo(selection.tracks), [selection.tracks]);
    const stepper = useTempoStepper({
        tempo: tempo.mode === 'single' ? tempo.current : null,
        // From the track that is playing: that is the tempo in the room.
        fallback: view.tempo ?? middle,
        ...limits,
        onChoose: setSelectedTempo,
    });
    const { shown, canLess, canMore } = stepper;
    // Nothing can be asked for before a playlist is played from.
    const hasSource = selection.sourceId !== null;
    const largeText = useLargeText();
    const stopped = view.status === 'disconnected';
    const whose = view.status === 'resting' && restStartsTrack ? 'Next track' : 'This track';

    const pattern = tempo.mode === 'pattern';
    const none = useMemo(() => {
        if (!hasSource) return false;
        if (pattern) return selection.listed.length === 0;
        return shown !== null && filterByTempo(selection.tracks, shown, bpmRange).length === 0;
    }, [pattern, shown, hasSource, selection.tracks, selection.listed, bpmRange]);

    // The track that waits for the rest to end was cued at the tempo before.
    const later = !none && !pattern && shown !== null && view.status === 'resting' && restStartsTrack
        && view.tempo !== null && (view.tempo < shown || view.tempo > shown + bpmRange);

    const press = (delta: number) => () => {
        const moved = stepper.step(delta);
        if (moved) logEvent(getAnalytics(), 'increment_tempo');
        return moved;
    };

    const asked = () => {
        if (!hasSource) return null;
        if (tempo.mode === 'pattern') {
            const { step, current, next, stepCount } = tempo;
            const big = current ?? next;
            const caption = step === null ? 'Tempo pattern, next' : `Tempo pattern, ${step + 1} of ${stepCount}`;
            const then = current !== null && next !== null ? `then ${next}` : '';
            return (
                <View accessible accessibilityLabel={`${caption}: ${big ?? 'no tempo'} ${then}`} style={styles.asked}>
                    <View style={styles.bars}>
                        <TempoBars tempos={tempoPattern} current={step} />
                    </View>
                    <Figure caption={caption} value={big ?? '–'} unit={then} pink />
                </View>
            );
        }
        const unit = shown === null ? 'tempo' : `to ${shown + bpmRange} BPM`;
        return (
            <View accessible accessibilityLabel={`Only play tracks at ${shown ?? 'any'} ${unit}`} style={styles.asked}>
                <Figure caption="Only play tracks at" value={shown ?? 'Any'} unit={unit} pink />
            </View>
        );
    };

    return (
        <View>
            <View style={styles.figures}>
                {asked()}
                {view.track && (
                    <View accessible accessibilityLabel={`${whose}: ${view.tempo ? `${view.tempo} BPM` : 'no BPM yet'}`}>
                        <Figure caption={whose} value={view.tempo ?? '–'} unit="BPM" right={hasSource && !largeText} />
                    </View>
                )}
            </View>
            {later && (
                <AppText variant="secondary" color="textMuted" accessibilityLiveRegion="polite">
                    The new tempo starts with the track after the next one.
                </AppText>
            )}
            {none && (
                <View style={styles.none}>
                    <Icon name="alert-outline" size={18} color="warning" />
                    <AppText variant="secondary" accessibilityLiveRegion="polite" style={styles.noneText}>
                        {`No tracks at ${pattern ? 'these tempos' : 'this tempo'}. The tracks from before play on.`}
                    </AppText>
                </View>
            )}
            {!stopped && view.track && (
                <View style={styles.buttons}>
                    {hasSource && (tempo.mode === 'pattern' ? (
                        <Button title="Edit" variant="tonal" size="compact" accessibilityLabel="Edit the tempo pattern" onPress={onEditPattern} />
                    ) : (
                        <View style={styles.steps}>
                            <StepButton raised text="−10" label="10 BPM slower" step={press(-10)} disabled={!canLess} />
                            <StepButton raised icon="minus" label="2 BPM slower" step={press(-2)} disabled={!canLess} />
                            <StepButton raised icon="plus" label="2 BPM faster" step={press(2)} disabled={!canMore} />
                            <StepButton raised text="+10" label="10 BPM faster" step={press(10)} disabled={!canMore} />
                        </View>
                    ))}
                    <Button
                        title="Fix tempo"
                        variant="quiet"
                        size="compact"
                        accessibilityLabel={`Fix tempo: correct the BPM of ${view.title}`}
                        onPress={onFixTempo}
                        style={styles.fix}
                    />
                </View>
            )}
        </View>
    );
};

interface FigureProps {
    caption: string;
    value: number | string;
    unit: string;
    pink?: boolean;
    right?: boolean;
}

const Figure = ({ caption, value, unit, pink = false, right = false }: FigureProps) => (
    <View style={styles.figure}>
        <AppText variant="secondary" color="textMuted" align={right ? 'right' : undefined}>{caption}</AppText>
        <View style={[styles.baseline, right && styles.toRight]}>
            <AppText variant="tempoPlayer" color={pink ? 'link' : 'text'}>{value}</AppText>
            {unit !== '' && <AppText variant="secondary" color="textMuted">{unit}</AppText>}
        </View>
    </View>
);

const styles = StyleSheet.create({
    figures: { alignItems: 'flex-end', columnGap: spacing.md, flexDirection: 'row', flexWrap: 'wrap', justifyContent: 'space-between' },
    asked: { alignItems: 'flex-end', flexDirection: 'row', flexShrink: 1, gap: spacing.md },
    bars: { marginBottom: spacing.xs },
    figure: { flexShrink: 1 },
    baseline: { alignItems: 'baseline', columnGap: 6, flexDirection: 'row', flexWrap: 'wrap' },
    toRight: { justifyContent: 'flex-end' },
    none: { alignItems: 'center', flexDirection: 'row', gap: spacing.sm, marginTop: spacing.xs },
    noneText: { flex: 1 },
    buttons: { alignItems: 'center', columnGap: spacing.sm, flexDirection: 'row', flexWrap: 'wrap', marginTop: spacing.sm, rowGap: spacing.xs },
    steps: { flexDirection: 'row', gap: spacing.sm },
    fix: { marginLeft: 'auto', paddingHorizontal: spacing.xs },
});
