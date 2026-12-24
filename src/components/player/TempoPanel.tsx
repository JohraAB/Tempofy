import React, { useContext, useMemo } from 'react';
import { StyleSheet, View } from 'react-native';
import { getAnalytics, logEvent } from '@react-native-firebase/analytics';
import { NowPlayingContext } from '../../context/NowPlayingContext';
import { SettingsContext } from '../../context/SettingsContext';
import { middleTempo, tempoLimits } from '../../helpers/tempo';
import { barsOf, barsText, danceOf, trackBars } from '../../helpers/dances';
import { filterByTempo, filterByWindows } from '../../helpers/trackSelection';
import { useDanceTempo } from '../../helpers/useDanceTempo';
import { useTempoStepper } from '../../helpers/useTempoStepper';
import { spacing } from '../../theme';
import { StepButton } from '../StepButton';
import { TempoBars } from '../TempoBars';
import { AppText, Button, Icon, Reserved, useFits } from '../ui';
import { NowPlayingView } from './useNowPlayingView';

/** The longest captions beside each other, in points at normal text size. */
const ONE_LINE = 280;

export interface TempoPanelProps {
    view: NowPlayingView;
    onEditPattern: () => void;
    onCorrectBpm: () => void;
}

/** The tempo that is asked for, the tempo of the track, and the ways to change either. */
export const TempoPanel = ({ view, onEditPattern, onCorrectBpm }: TempoPanelProps) => {
    const { selection, setSelectedTempo, applySettings, tempo, tempoChosenDuring, restStartsTrack } = useContext(NowPlayingContext);
    const settings = useContext(SettingsContext);
    const { bpmRange, tempoPattern, setTempoMode } = settings;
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
    const { stepper: bars, choice, windows } = useDanceTempo();
    // Nothing can be asked for before a playlist is played from.
    const hasSource = selection.sourceId !== null;
    // Decided here and not by wrapping: a longer caption would push the buttons down.
    const oneLine = useFits(ONE_LINE, 48);
    const stopped = view.status === 'disconnected';
    // It has not been heard yet: there is nothing to correct about it.
    const waiting = view.status === 'resting' && restStartsTrack;

    const pattern = tempo.mode === 'pattern';
    const none = useMemo(() => {
        if (!hasSource) return false;
        if (pattern) return selection.listed.length === 0;
        if (windows) return filterByWindows(selection.tracks, windows).length === 0;
        return shown !== null && filterByTempo(selection.tracks, shown, bpmRange).length === 0;
    }, [pattern, windows, shown, hasSource, selection.tracks, selection.listed, bpmRange]);

    // A tempo that was chosen while this track was on leaves it alone. It is
    // said in the captions, so that the buttons under them stay where they are.
    const waitsForNext = windows
        ? !windows.some(({ min, max }) => view.tempo !== null && view.tempo >= min && view.tempo <= max)
        : shown !== null && (stepper.pending || tempoChosenDuring === view.uri)
            && (view.tempo === null || view.tempo < shown || view.tempo > shown + bpmRange);
    const later = !none && !pattern && view.uri !== null && view.status !== 'failed' && waitsForNext;
    const caption = !later ? (windows ? danceOf(choice.dance).name : 'Only play tracks at') : waiting ? 'After the next track' : 'From the next track';
    const whose = waiting ? 'Next track' : later ? 'This one plays on' : 'This track';

    const press = (delta: number) => () => {
        const moved = stepper.step(delta);
        if (moved) logEvent(getAnalytics(), 'increment_tempo');
        return moved;
    };

    const pressBars = (delta: number) => () => {
        const moved = bars.step(delta);
        if (moved) logEvent(getAnalytics(), 'increment_tempo');
        return moved;
    };

    const anyTempo = () => {
        if (windows) {
            bars.cancel();
            setTempoMode('single');
            applySettings({ ...settings, tempoMode: 'single' });
        }
        stepper.cancel();
        setSelectedTempo(null);
    };

    const asked = () => {
        if (!hasSource) return null;
        if (tempo.mode === 'pattern') {
            const { step, current, next, stepCount } = tempo;
            const big = current ?? next;
            const place = step === null ? 'Tempo pattern, next' : `Tempo pattern, ${step + 1} of ${stepCount}`;
            const then = current !== null && next !== null ? `then ${next}` : '';
            return (
                <View accessible accessibilityLabel={`${place}: ${big ?? 'no tempo'} ${then}`} style={styles.asked}>
                    <View style={styles.bars}>
                        <TempoBars tempos={tempoPattern} current={step} />
                    </View>
                    <Figure caption={place} value={big ?? '–'} unit={then} pink />
                </View>
            );
        }
        if (windows) {
            return (
                <View
                    accessible
                    accessibilityLiveRegion={later ? 'polite' : 'none'}
                    accessibilityLabel={`${danceOf(choice.dance).name}, ${barsText(choice)}${later ? `. ${caption}` : ''}`}
                    style={styles.asked}
                >
                    <Figure caption={caption} value={barsOf(choice).join('–')} unit="bars" pink />
                </View>
            );
        }
        const unit = shown === null ? 'tempo' : `to ${shown + bpmRange} BPM`;
        return (
            <View accessible accessibilityLiveRegion={later ? 'polite' : 'none'} accessibilityLabel={`${caption} ${shown ?? 'any'} ${unit}`} style={styles.asked}>
                <Figure caption={caption} value={shown ?? 'Any'} unit={unit} pink />
            </View>
        );
    };

    return (
        <View>
            <View style={[styles.figures, pattern ? styles.wrap : !oneLine && styles.column]}>
                {asked()}
                {view.track && (
                    <View accessible accessibilityLabel={`${whose}: ${windows && view.tempo ? `${trackBars(view.tempo, choice)} bars a minute, ` : ''}${view.tempo ? `${view.tempo} BPM` : 'no BPM yet'}`}>
                        {/* Without the BPM: with it, a decimal would wrap the line and push the buttons down. */}
                        {windows && view.tempo
                            ? <Figure caption={whose} value={trackBars(view.tempo, choice) ?? '–'} unit="bars" right={hasSource && oneLine} />
                            : <Figure caption={whose} value={view.tempo ?? '–'} unit="BPM" right={hasSource && oneLine} />}
                    </View>
                )}
            </View>
            {!stopped && view.track && (
                <View style={styles.buttons}>
                    {hasSource && (tempo.mode === 'pattern' ? (
                        <Button title="Edit" variant="tonal" size="compact" accessibilityLabel="Edit the tempo pattern" onPress={onEditPattern} />
                    ) : windows ? (
                        <View style={styles.steps}>
                            <StepButton raised icon="minus" label="1 bar a minute slower" step={pressBars(-1)} disabled={!bars.canLess} />
                            <StepButton raised icon="plus" label="1 bar a minute faster" step={pressBars(1)} disabled={!bars.canMore} />
                        </View>
                    ) : (
                        <View style={styles.steps}>
                            <StepButton raised text="−10" label="10 BPM slower" step={press(-10)} disabled={!canLess} />
                            <StepButton raised icon="minus" label="2 BPM slower" step={press(-2)} disabled={!canLess} />
                            <StepButton raised icon="plus" label="2 BPM faster" step={press(2)} disabled={!canMore} />
                            <StepButton raised text="+10" label="10 BPM faster" step={press(10)} disabled={!canMore} />
                        </View>
                    ))}
                    <Reserved shown={!waiting} style={styles.correct}>
                        <Button
                            title="Correct BPM"
                            variant="quiet"
                            size="compact"
                            accessibilityLabel={`Correct BPM of ${view.title}`}
                            disabled={waiting}
                            onPress={onCorrectBpm}
                            style={styles.correctButton}
                        />
                    </Reserved>
                </View>
            )}
            {none && (
                <View style={styles.none}>
                    <Icon name="alert-outline" size={18} color="warning" />
                    <AppText variant="secondary" accessibilityLiveRegion="polite" style={styles.noneText}>
                        {`No tracks at ${pattern ? 'these tempos' : 'this tempo'}. The tracks from before play on.`}
                    </AppText>
                    {!pattern && <Button title="Any tempo" variant="quiet" size="compact" onPress={anyTempo} style={styles.correctButton} />}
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
    figures: { alignItems: 'flex-end', columnGap: spacing.md, flexDirection: 'row', justifyContent: 'space-between' },
    wrap: { flexWrap: 'wrap' },
    column: { alignItems: 'flex-start', flexDirection: 'column' },
    asked: { alignItems: 'flex-end', flexDirection: 'row', flexShrink: 1, gap: spacing.md },
    bars: { marginBottom: spacing.xs },
    figure: { flexShrink: 1 },
    baseline: { alignItems: 'baseline', columnGap: 6, flexDirection: 'row', flexWrap: 'wrap' },
    toRight: { justifyContent: 'flex-end' },
    none: { alignItems: 'center', flexDirection: 'row', gap: spacing.sm, marginTop: spacing.xs },
    noneText: { flex: 1 },
    buttons: { alignItems: 'center', columnGap: spacing.sm, flexDirection: 'row', flexWrap: 'wrap', marginTop: spacing.sm, rowGap: spacing.xs },
    steps: { flexDirection: 'row', gap: spacing.sm },
    correct: { marginLeft: 'auto' },
    correctButton: { paddingHorizontal: spacing.xs },
});
