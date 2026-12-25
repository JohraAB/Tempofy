import React, { useContext, useState } from 'react';
import { AccessibilityInfo, Pressable, StyleSheet, View } from 'react-native';
import { UNSTABLE_usePreventRemove as usePreventRemove, useNavigation } from '@react-navigation/native';
import { TagsContext } from '../../context/TagsContext';
import { PATTERN_STEP_LIMITS, PatternStep } from '../../engine/patterns';
import { StepFit } from '../../helpers/patternFit';
import { ColorName, colors, radii, spacing } from '../../theme';
import {
    AppText, Card, Icon, IconName, ScreenContainer, ScreenHeader, SectionHeading, SegmentOption, SegmentedControl, Stepper, useAnnouncement, useFits,
} from '../ui';
import { BottomButton } from '../tags/BottomButton';
import { ChoiceChip } from './ChoiceChip';
import { StepTempo } from './StepTempo';

const TEMPOS: SegmentOption<'any' | 'chosen'>[] = [
    { value: 'any', label: 'Any tempo', tone: 'light' },
    { value: 'chosen', label: 'Choose tempo', tone: 'light' },
];
/** What "Choose tempo" starts at, in a step that had none. */
const FIRST_TEMPO = 115;

export interface StepEditorProps {
    steps: readonly PatternStep[];
    /** Which of them, from 0. */
    index: number;
    range: number;
    /** What it means for the playlist. */
    fit: StepFit;
    onChange: (step: PatternStep) => void;
    /** To another place in the pattern. */
    onMove: (to: number) => void;
    onRemove: () => void;
    onNewTag: () => void;
    /** Back to the list of steps. */
    onClose: () => void;
}

/** One step of the pattern: how many tracks, at which tempo, with which tag. */
export const StepEditor = ({ steps, index, range, fit, onChange, onMove, onRemove, onNewTag, onClose }: StepEditorProps) => {
    const { tags, status } = useContext(TagsContext);
    const step = steps[index];
    const { count, tempo, tag } = step;
    // Kept for when "Any tempo" was pressed by mistake.
    const [lastTempo, setLastTempo] = useState(tempo ?? FIRST_TEMPO);
    const beside = useFits(200, 72);
    const place = `Step ${index + 1} of ${steps.length}`;
    // It lies over the list, and no screen opens that would say so by itself.
    useAnnouncement(place);
    // The phone's own way back, Android's button and the swipe of iOS, goes to
    // the list first, as the button in the header does.
    const navigation = useNavigation();
    usePreventRemove(true, ({ data: { action } }) => {
        onClose();
        // Anything else that takes the screen away, such as the mini-player, goes on.
        if (action.type !== 'GO_BACK' && action.type !== 'POP') navigation.dispatch(action);
    });

    const chooseTempo = (which: 'any' | 'chosen') => {
        if (tempo !== null) setLastTempo(tempo);
        onChange({ ...step, tempo: which === 'any' ? null : lastTempo });
    };
    const move = (to: number) => () => onMove(to);

    return (
        <ScreenContainer
            header={<ScreenHeader title={place} variant="compact" onBack={onClose} backLabel="Back to the pattern" />}
            footer={<BottomButton title="Done" onPress={onClose} />}
            contentStyle={styles.content}
        >
            <Card style={styles.count}>
                <Stepper
                    label="Tracks in a row"
                    value={count}
                    min={PATTERN_STEP_LIMITS.minCount}
                    max={PATTERN_STEP_LIMITS.maxCount}
                    valueColor="link"
                    valueVariant="headerTitle"
                    onChange={value => onChange({ ...step, count: value })}
                />
            </Card>

            <SectionHeading title="Tempo" style={styles.heading} />
            <Card style={styles.tempo}>
                <SegmentedControl label="Tempo of this step" options={TEMPOS} value={tempo === null ? 'any' : 'chosen'} onChange={chooseTempo} onCard stacked={!beside} />
                {tempo === null
                    ? <View style={styles.anyTempo}><AppText variant="line" color="textMuted">Also tracks without a BPM.</AppText></View>
                    : <StepTempo tempo={tempo} range={range} onChange={value => onChange({ ...step, tempo: value })} />}
            </Card>

            <SectionHeading title="Tag" style={styles.heading} />
            <View accessibilityRole="radiogroup" accessibilityLabel="Tag of this step" style={styles.tags}>
                <ChoiceChip label="No tag" selected={tag === null} onPress={() => onChange({ ...step, tag: null })} />
                {tags.map(({ id, fullName }) => (
                    <ChoiceChip key={id} label={fullName} selected={tag === id} onPress={() => onChange({ ...step, tag: id })} />
                ))}
                <Pressable
                    onPress={onNewTag}
                    accessibilityRole="button"
                    accessibilityLabel="New tag"
                    accessibilityHint="Opens your tags"
                    style={({ pressed }) => [styles.newTag, pressed && styles.pressed]}
                >
                    <Icon name="plus" size={18} />
                    <AppText variant="rowTitle" style={styles.shrink}>New tag</AppText>
                </Pressable>
            </View>
            {status === 'failed' && <AppText variant="line" color="warning" style={styles.note}>Couldn’t read your tags. Nothing has been deleted.</AppText>}

            <AppText variant="line" color={fit.warning ? 'warning' : 'textMuted'} accessibilityLiveRegion="polite" style={styles.note}>{fit.long}</AppText>

            <View style={styles.actions}>
                <Action title="Earlier" icon="arrow-up" label="Move this step earlier" disabled={index === 0} onPress={move(index - 1)} />
                <Action title="Later" icon="arrow-down" label="Move this step later" disabled={index === steps.length - 1} onPress={move(index + 1)} />
                <Action
                    title="Remove"
                    icon="trash-can-outline"
                    label={steps.length > PATTERN_STEP_LIMITS.minSteps ? 'Remove this step' : 'Remove this step. A pattern has at least one.'}
                    color="warning"
                    disabled={steps.length <= PATTERN_STEP_LIMITS.minSteps}
                    onPress={() => {
                        onRemove();
                        AccessibilityInfo.announceForAccessibility(`Step ${index + 1} is removed`);
                    }}
                />
            </View>
        </ScreenContainer>
    );
};

interface ActionProps {
    title: string;
    icon: IconName;
    label: string;
    color?: ColorName;
    disabled: boolean;
    onPress: () => void;
}

const Action = ({ title, icon, label, color = 'text', disabled, onPress }: ActionProps) => (
    <Pressable
        onPress={onPress}
        disabled={disabled}
        accessibilityRole="button"
        accessibilityLabel={label}
        accessibilityState={{ disabled }}
        style={({ pressed }) => [styles.action, pressed && styles.pressed, disabled && styles.disabled]}
    >
        <Icon name={icon} size={18} color={color} />
        <AppText variant="label" color={color}>{title}</AppText>
    </Pressable>
);

const styles = StyleSheet.create({
    content: { paddingHorizontal: spacing.lg },
    count: { justifyContent: 'center', minHeight: 68, paddingVertical: spacing.sm },
    heading: { paddingBottom: spacing.sm, paddingHorizontal: spacing.xs, paddingTop: 20 },
    tempo: { paddingBottom: spacing.xs, paddingTop: spacing.md },
    // As high as the tempo that can be here instead.
    anyTempo: { justifyContent: 'center', minHeight: 60 },
    tags: { flexDirection: 'row', flexWrap: 'wrap', gap: spacing.sm },
    newTag: {
        alignItems: 'center',
        borderColor: colors.textSubtle,
        borderRadius: radii.control,
        borderWidth: 1,
        flexDirection: 'row',
        gap: 6,
        minHeight: 44,
        paddingHorizontal: 14,
        paddingVertical: 6,
    },
    shrink: { flexShrink: 1 },
    note: { lineHeight: 22, marginHorizontal: spacing.xs, marginTop: 20 },
    // One under the other when the words are too large to be beside each other.
    actions: { flexDirection: 'row', flexWrap: 'wrap', gap: spacing.sm, marginTop: 20 },
    action: {
        alignItems: 'center',
        backgroundColor: colors.raised,
        borderRadius: radii.control,
        flexDirection: 'row',
        flexGrow: 1,
        gap: 6,
        justifyContent: 'center',
        minHeight: 48,
        paddingHorizontal: spacing.md,
    },
    pressed: { opacity: 0.7 },
    disabled: { opacity: 0.4 },
});
