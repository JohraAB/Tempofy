import React, { useContext, useMemo } from 'react';
import { StyleSheet, View } from 'react-native';
import { getAnalytics, logEvent } from '@react-native-firebase/analytics';
import { NowPlayingContext } from '../../context/NowPlayingContext';
import { SettingsContext } from '../../context/SettingsContext';
import { cutTag, stepAhead } from '../../helpers/patternTexts';
import { middleTempo, tempoLimits } from '../../helpers/tempo';
import { filterByTempo } from '../../helpers/trackSelection';
import { useTempoStepper } from '../../helpers/useTempoStepper';
import { spacing } from '../../theme';
import { StepButton } from '../StepButton';
import { TagChip, TagName } from '../pattern/TagName';
import { usePatternNow } from '../pattern/usePattern';
import { AppText, Button, Icon, Reserved, useFits } from '../ui';
import { NowPlayingView } from './useNowPlayingView';

/** The longest captions beside each other, in points at normal text size. */
const ONE_LINE = 280;
/** The same with a pattern: "Step 1 of 3 · track 2 of 2". */
const ONE_LINE_PATTERN = 256;
/** Of a tag in the line under the step, in characters: more has no room there. */
const LONGEST_TAG = 18;
/** The longest that is as large as a tempo. */
const LARGE_TAG = 10;

export interface TempoPanelProps {
    view: NowPlayingView;
    onEditPattern: () => void;
    onEditTrack: () => void;
}

/** The tempo that is asked for, the tempo of the track, and the ways to change either. */
export const TempoPanel = ({ view, onEditPattern, onEditTrack }: TempoPanelProps) => {
    const { selection, setSelectedTempo, tempo, tempoChosenDuring, restStartsTrack } = useContext(NowPlayingContext);
    const { bpmRange } = useContext(SettingsContext);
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
    const stopped = view.status === 'disconnected';
    // It has not been heard yet: there is nothing to correct about it.
    const waiting = view.status === 'resting' && restStartsTrack;

    const now = usePatternNow();
    const pattern = now !== null;
    // Decided here and not by wrapping: a longer caption would push the buttons down.
    const oneLine = useFits(pattern ? ONE_LINE_PATTERN : ONE_LINE, 48);
    const none = useMemo(() => {
        if (!hasSource) return false;
        if (pattern) return selection.listed.length === 0;
        return shown !== null && filterByTempo(selection.tracks, shown, bpmRange).length === 0;
    }, [pattern, shown, hasSource, selection.tracks, selection.listed, bpmRange]);

    // A tempo that was chosen while this track was on leaves it alone. It is
    // said in the captions, so that the buttons under them stay where they are.
    const later = !none && !pattern && shown !== null && view.uri !== null && view.status !== 'failed' && (stepper.pending || tempoChosenDuring === view.uri)
        && (view.tempo === null || view.tempo < shown || view.tempo > shown + bpmRange);
    const caption = !later ? 'Only play tracks at' : waiting ? 'After the next track' : 'From the next track';
    const whose = waiting ? 'Next track' : later ? 'This one plays on' : 'This track';

    const press = (delta: number) => () => {
        const moved = stepper.step(delta);
        if (moved) logEvent(getAnalytics(), 'increment_tempo');
        return moved;
    };

    const anyTempo = () => {
        stepper.cancel();
        setSelectedTempo(null);
    };

    const asked = () => {
        if (!hasSource) return null;
        if (now) {
            const { place, nextPlace, where, then, oneEach, names } = now;
            const step = (place ?? nextPlace)?.step;
            const caption = where ?? 'Pattern, next';
            const ahead = (nameOf: typeof names) => (place && then ? `then ${stepAhead(then, nameOf, oneEach)}` : '');
            const tag = step && step.tag !== null ? names(step.tag) : null;
            const tempoNow = step?.tempo ?? null;
            const what = [...(tempoNow === null ? [] : [`${tempoNow} BPM`]), ...(tag === null ? [] : [tag])].join(', ') || (step ? 'any track' : 'no track');
            return (
                <View accessible accessibilityLabel={[`${caption}: ${what}`, ahead(names)].filter(Boolean).join(', ')} style={oneLine ? styles.share : styles.whole}>
                    <AppText variant="secondary" color="textMuted" numberOfLines={1}>{caption}</AppText>
                    {/* One line each, whatever the step: the buttons under them stay where they are. */}
                    <View style={styles.step}>
                        {tempoNow !== null && <AppText variant="tempoPlayer" color="link">{tempoNow}</AppText>}
                        {tag !== null && (tempoNow === null ? <TagName name={tag} variant="tempoPlayer" color="link" textStyle={tag.length > LARGE_TAG && styles.smaller} /> : <TagChip name={tag} size={18} />)}
                        {tempoNow === null && tag === null && <AppText variant="tempoPlayer" color="link" numberOfLines={1} style={styles.shrink}>{step ? 'Any' : '–'}</AppText>}
                    </View>
                    <AppText variant="secondary" color="textMuted" numberOfLines={1}>{ahead(tagId => cutTag(names(tagId), LONGEST_TAG)) || ' '}</AppText>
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
            <View style={[styles.figures, pattern && styles.fromTop, !oneLine && styles.column]}>
                {asked()}
                {view.track && (
                    <View accessible accessibilityLabel={`${whose}: ${view.tempo ? `${view.tempo} BPM` : 'no BPM yet'}`}>
                        <Figure caption={whose} value={view.tempo ?? '–'} unit="BPM" right={hasSource && oneLine} />
                    </View>
                )}
            </View>
            {!stopped && view.track && (
                <View style={styles.buttons}>
                    {hasSource && (pattern ? (
                        <Button title="Edit" variant="tonal" size="compact" accessibilityLabel="Edit the pattern" onPress={onEditPattern} />
                    ) : (
                        <View style={styles.steps}>
                            <StepButton raised text="−10" label="10 BPM slower" step={press(-10)} disabled={!canLess} />
                            <StepButton raised icon="minus" label="2 BPM slower" step={press(-2)} disabled={!canLess} />
                            <StepButton raised icon="plus" label="2 BPM faster" step={press(2)} disabled={!canMore} />
                            <StepButton raised text="+10" label="10 BPM faster" step={press(10)} disabled={!canMore} />
                        </View>
                    ))}
                    <Reserved shown={!waiting} style={!pattern && styles.last}>
                        <Button
                            title="Tags and BPM"
                            icon={pattern ? 'tag-outline' : undefined}
                            // Beside the four tempo buttons there is only room for the words.
                            variant={pattern ? 'tonal' : 'quiet'}
                            size="compact"
                            accessibilityLabel={`Tags and BPM of ${view.title}`}
                            disabled={waiting}
                            onPress={onEditTrack}
                            style={!pattern && styles.words}
                        />
                    </Reserved>
                </View>
            )}
            {none && (
                <View style={styles.none}>
                    <Icon name="alert-outline" size={18} color="warning" />
                    <AppText variant="secondary" accessibilityLiveRegion="polite" style={styles.noneText}>
                        {`${pattern ? 'No track fits the pattern' : 'No tracks at this tempo'}. The tracks from before play on.`}
                    </AppText>
                    {!pattern && <Button title="Any tempo" variant="quiet" size="compact" onPress={anyTempo} style={styles.words} />}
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
    fromTop: { alignItems: 'flex-start' },
    column: { alignItems: 'flex-start', flexDirection: 'column' },
    asked: { alignItems: 'flex-end', flexDirection: 'row', flexShrink: 1, gap: spacing.md },
    share: { flex: 1, minWidth: 0 },
    whole: { alignSelf: 'stretch' },
    step: { alignItems: 'center', columnGap: 10, flexDirection: 'row', maxWidth: '100%' },
    // On a line that is as high.
    smaller: { fontSize: 22 },
    shrink: { flexShrink: 1 },
    figure: { flexShrink: 1 },
    baseline: { alignItems: 'baseline', columnGap: 6, flexDirection: 'row', flexWrap: 'wrap' },
    toRight: { justifyContent: 'flex-end' },
    none: { alignItems: 'center', flexDirection: 'row', gap: spacing.sm, marginTop: spacing.xs },
    noneText: { flex: 1 },
    buttons: { alignItems: 'center', columnGap: spacing.sm, flexDirection: 'row', flexWrap: 'wrap', marginTop: spacing.sm, rowGap: spacing.xs },
    steps: { flexDirection: 'row', gap: spacing.sm },
    last: { marginLeft: 'auto' },
    words: { paddingHorizontal: spacing.xs },
});
