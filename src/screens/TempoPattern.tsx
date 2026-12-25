import React, { useContext, useState } from 'react';
import { Pressable, StyleSheet, View } from 'react-native';
import { ChoiceChip } from '../components/pattern/ChoiceChip';
import { StepEditor } from '../components/pattern/StepEditor';
import { TagChip } from '../components/pattern/TagName';
import { useStepTagNames } from '../components/pattern/usePattern';
import { BottomButton } from '../components/tags/BottomButton';
import { AppText, Card, Icon, ScreenContainer, ScreenHeader, SectionHeading, useJustMoved } from '../components/ui';
import { SettingsContext } from '../context/SettingsContext';
import { TagsContext } from '../context/TagsContext';
import { PATTERN_STEP_LIMITS, PatternStep, sameSteps, stepsFromTempos } from '../engine/patterns';
import { StepFit, stepFit } from '../helpers/patternFit';
import { spokenStep } from '../helpers/patternTexts';
import { TrackObject } from '../helpers/types';
import { useKeptDraft } from '../helpers/useKeptDraft';
import { MIN_TOUCH_SIZE, colors, spacing } from '../theme';

const READY_MADE = [
    { name: 'West Coast Swing', tempos: [85, 105] },
    { name: 'Bugg', tempos: [145, 155, 160] },
    { name: 'Lindy Hop', tempos: [130, 170, 200] },
];

const NEW_STEP: PatternStep = { count: 1, tempo: null, tag: null };

/** The steps of the pattern, and each of them by itself. With a playlist it says how many of its tracks fit. */
export const TempoPatternScreen = ({ route, navigation }: any) => {
    const { patternSteps, setPatternSteps, bpmRange } = useContext(SettingsContext);
    const { trackTags, nameOf, isDeleted } = useContext(TagsContext);
    const names = useStepTagNames();
    // Changed back to what it was is no change: storing it would start the pattern over.
    const keep = (values: readonly PatternStep[]) => {
        if (!sameSteps(values, patternSteps)) setPatternSteps([...values]);
    };
    const [steps, setSteps] = useKeptDraft<readonly PatternStep[]>(patternSteps, keep, navigation);
    // The step that is open is no screen of its own: leaving this one is what stores the pattern.
    const [open, setOpen] = useState<number | null>(null);
    // The pattern can have become shorter on another screen. Without this the step would open again with the next longer one.
    if (open !== null && open >= steps.length) {
        setOpen(null);
    }
    const isOpen = open !== null && open < steps.length;
    // "Done" of a step lies over that of the list, and a row over what is in the step: a second tap is not for those.
    const justMoved = useJustMoved(isOpen ? 'step' : 'list');

    const tracks: readonly TrackObject[] | undefined = route.params?.tracks;
    const fitOf = (step: PatternStep) => stepFit(step, { tracks, range: bpmRange, trackTags, nameOf, isDeleted });

    const add = () => {
        setSteps([...steps, NEW_STEP]);
        setOpen(steps.length);
    };
    const move = (to: number) => {
        if (open === null) return;
        const moved = steps.filter((_, at) => at !== open);
        moved.splice(to, 0, steps[open]);
        setSteps(moved);
        setOpen(to);
    };
    const remove = () => {
        setSteps(steps.filter((_, at) => at !== open));
        setOpen(null);
    };
    const done = () => navigation.goBack();

    return (
        <View pointerEvents={justMoved ? 'none' : 'auto'} style={styles.screen}>
            {/* It stays under the step, so that it is where it was scrolled to afterwards. */}
            <View
                accessibilityElementsHidden={isOpen}
                importantForAccessibility={isOpen ? 'no-hide-descendants' : 'auto'}
                pointerEvents={isOpen ? 'none' : 'auto'}
                style={styles.screen}
            >
                <ScreenContainer
                    header={<ScreenHeader title="Pattern" variant="compact" onBack={done} />}
                    footer={<BottomButton title="Done" onPress={done} />}
                    contentStyle={styles.content}
                >
                    <AppText variant="line" color="textMuted" style={styles.intro}>
                        Played from the top, then again from the start. Tap a step to change it.
                    </AppText>
                    <Card style={styles.steps}>
                        {steps.map((step, index) => (
                            // A step has no other identity than its place.
                            <StepRow key={index} step={step} place={`Step ${index + 1} of ${steps.length}`} divided={index > 0} fit={fitOf(step)} spoken={spokenStep(step, names)} tagName={step.tag === null ? null : nameOf(step.tag) ?? names(step.tag)} onPress={() => setOpen(index)} />
                        ))}
                    </Card>
                    {steps.length < PATTERN_STEP_LIMITS.maxSteps ? (
                        <Pressable onPress={add} accessibilityRole="button" accessibilityLabel="Add a step" style={({ pressed }) => [styles.add, pressed && styles.pressed]}>
                            <Icon name="plus" size={20} />
                            <AppText variant="rowTitle" style={styles.shrink}>Add a step</AppText>
                        </Pressable>
                    ) : (
                        <AppText variant="secondary" color="textMuted" style={styles.most}>{`A pattern has at most ${PATTERN_STEP_LIMITS.maxSteps} steps.`}</AppText>
                    )}
                    <SectionHeading title="Start from a ready-made one" style={styles.heading} />
                    <View accessibilityRole="radiogroup" accessibilityLabel="Ready-made patterns" style={styles.choices}>
                        {READY_MADE.map(({ name, tempos }) => (
                            <ChoiceChip
                                key={name}
                                label={`${name} · ${tempos.join(', ')}`}
                                selected={sameSteps(steps, stepsFromTempos(tempos))}
                                onPress={() => setSteps(stepsFromTempos(tempos))}
                            />
                        ))}
                    </View>
                </ScreenContainer>
            </View>
            {isOpen && (
                <View style={StyleSheet.absoluteFill}>
                    <StepEditor
                        steps={steps}
                        index={open}
                        range={bpmRange}
                        fit={fitOf(steps[open])}
                        onChange={step => setSteps(steps.map((old, at) => (at === open ? step : old)))}
                        onMove={move}
                        onRemove={remove}
                        // Not navigate: with your tags further down, that would close this screen and what is under it.
                        onNewTag={() => navigation.push('YourTags')}
                        onClose={() => setOpen(null)}
                    />
                </View>
            )}
        </View>
    );
};

interface StepRowProps {
    step: PatternStep;
    place: string;
    divided: boolean;
    fit: StepFit;
    /** The step in words, for screen readers. */
    spoken: string;
    tagName: string | null;
    onPress: () => void;
}

const StepRow = ({ step, place, divided, fit, spoken, tagName, onPress }: StepRowProps) => {
    const { count, tempo } = step;
    return (
        <Pressable
            onPress={onPress}
            accessibilityRole="button"
            accessibilityLabel={`${place}: ${spoken}. ${fit.note}`}
            accessibilityHint="Changes this step"
            style={({ pressed }) => [styles.step, divided && styles.divided, pressed && styles.pressed]}
        >
            <AppText variant="headerTitle" color="textMuted" style={styles.count}>{`${count} ×`}</AppText>
            <View style={styles.what}>
                <View style={styles.asked}>
                    {tempo !== null && <AppText variant="headerTitle" color="link" style={styles.tempo}>{`${tempo} BPM`}</AppText>}
                    {tagName !== null && <TagChip name={tagName} />}
                    {tempo === null && tagName === null && <AppText variant="headerTitle" style={styles.tempo}>Any track</AppText>}
                </View>
                <AppText variant="secondary" color={fit.warning ? 'warning' : 'textMuted'}>{fit.note}</AppText>
            </View>
            <Icon name="chevron-right" size={20} color="textMuted" />
        </Pressable>
    );
};

const styles = StyleSheet.create({
    screen: { flex: 1 },
    content: { paddingHorizontal: spacing.lg },
    intro: { lineHeight: 22, marginBottom: spacing.md, marginHorizontal: spacing.xs },
    steps: { overflow: 'hidden', paddingHorizontal: 0, paddingVertical: 0 },
    step: { alignItems: 'center', flexDirection: 'row', gap: spacing.md, minHeight: 76, paddingLeft: spacing.lg, paddingRight: spacing.md, paddingVertical: 10 },
    divided: { borderTopColor: colors.border, borderTopWidth: 1 },
    count: { minWidth: 32 },
    what: { flex: 1, gap: 4, minWidth: 0 },
    asked: { alignItems: 'center', columnGap: 10, flexDirection: 'row', flexWrap: 'wrap', rowGap: 4 },
    tempo: { fontSize: 20, lineHeight: 26 },
    add: { alignItems: 'center', alignSelf: 'flex-start', flexDirection: 'row', gap: spacing.sm, marginTop: spacing.sm, minHeight: MIN_TOUCH_SIZE, paddingHorizontal: spacing.lg },
    most: { marginTop: spacing.lg, paddingHorizontal: spacing.xs },
    heading: { paddingBottom: spacing.sm, paddingHorizontal: spacing.xs, paddingTop: 20 },
    choices: { flexDirection: 'row', flexWrap: 'wrap', gap: spacing.sm },
    shrink: { flexShrink: 1 },
    pressed: { opacity: 0.6 },
});
