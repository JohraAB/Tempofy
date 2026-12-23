import React from 'react';
import { StyleSheet, View } from 'react-native';
import { ColorName, MAX_CONTENT_WIDTH, colors, spacing } from '../theme';
import { AppText, Button, Card, IconButton, ScreenContainer, ScreenHeader, SortChip, Stepper, useLargeText } from './ui';

export interface PatternPreset {
    name: string;
    /** The numbers, as shown after the name. */
    numbers: string;
    values: readonly number[];
}

export interface PatternEditorProps {
    title: string;
    intro: string;
    /** The entries, in the unit they are edited in. */
    values: readonly number[];
    onChange: (values: number[]) => void;
    onDone: () => void;
    presets: PatternPreset[];
    /** What one entry is called: "Tempo" or "Rest". */
    noun: string;
    unit: string;
    format: (value: number) => string;
    describe?: (value: number) => { text: string; warning?: boolean };
    min: number;
    max: number;
    step: number;
    minEntries: number;
    maxEntries: number;
    color: ColorName;
    /** The picture of the pattern, and the pattern in words. */
    picture: React.ReactNode;
    summary: string;
}

const sameValues = (a: readonly number[], b: readonly number[]) => a.length === b.length && a.every((value, index) => value === b[index]);

/** A list of numbers that runs from the top and starts over: the rests, or the tempos. */
export const PatternEditor = ({
    title, intro, values, onChange, onDone, presets, noun, unit, format, describe,
    min, max, step, minEntries, maxEntries, color, picture, summary,
}: PatternEditorProps) => {
    const canRemove = values.length > minEntries;
    const canAdd = values.length < maxEntries;
    const lower = noun.toLowerCase();
    const largeText = useLargeText();
    const overview = (
        <>
            <Card style={styles.picture}>
                {picture}
                <AppText variant="secondary" color="textMuted" accessibilityLiveRegion="polite" style={styles.summary}>{summary}</AppText>
            </Card>

            <View accessibilityRole="radiogroup" accessibilityLabel="Ready-made patterns" style={styles.presets}>
                {presets.map(preset => (
                    <SortChip
                        key={preset.name}
                        label={`${preset.name} · ${preset.numbers}`}
                        selected={sameValues(preset.values, values)}
                        onPress={() => onChange([...preset.values])}
                    />
                ))}
            </View>
        </>
    );
    return (
        <ScreenContainer
            header={<ScreenHeader title={title} variant="compact" onBack={onDone} />}
            footer={(
                <View style={styles.footer}>
                    <Button title="Done" onPress={onDone} />
                </View>
            )}
            contentStyle={styles.content}
        >
            <AppText variant="line" color="textMuted" style={styles.intro}>{intro}</AppText>

            {/* Large text pushes the numbers off the screen: then they come first. */}
            {!largeText && overview}
            <Card style={styles.entries}>
                {values.map((value, index) => {
                    const description = describe?.(value);
                    const label = `${noun} ${index + 1}`;
                    return (
                        // An entry has no other identity than its place.
                        <View key={index} style={[styles.entry, index > 0 && styles.divided]}>
                            <Stepper
                                label={label}
                                description={description?.text}
                                descriptionColor={description?.warning ? 'warning' : 'textMuted'}
                                value={value}
                                min={min}
                                max={max}
                                step={step}
                                unit={unit}
                                format={format}
                                valueColor={color}
                                valueVariant="headerTitle"
                                onChange={next => onChange(values.map((old, at) => (at === index ? next : old)))}
                                style={styles.stepper}
                            />
                            <IconButton
                                icon="close"
                                iconSize={20}
                                color="textMuted"
                                label={canRemove ? `Remove ${lower} ${index + 1}` : `Remove ${lower} ${index + 1}. A pattern needs at least ${minEntries}.`}
                                disabled={!canRemove}
                                onPress={() => onChange(values.filter((_, at) => at !== index))}
                            />
                        </View>
                    );
                })}
            </Card>

            {canAdd ? (
                <Button
                    title={`Add a ${lower}`}
                    icon="plus"
                    variant="quiet"
                    onPress={() => onChange([...values, values[values.length - 1]])}
                    style={styles.add}
                />
            ) : (
                <AppText variant="secondary" color="textMuted" style={styles.full}>{`A pattern has at most ${maxEntries}.`}</AppText>
            )}
            {largeText && overview}
        </ScreenContainer>
    );
};

const styles = StyleSheet.create({
    content: { paddingHorizontal: spacing.lg },
    intro: { lineHeight: 22, marginHorizontal: spacing.xs },
    picture: { marginTop: spacing.lg, paddingVertical: spacing.lg },
    summary: { lineHeight: 20, marginTop: 10 },
    presets: { flexDirection: 'row', flexWrap: 'wrap', gap: spacing.sm, marginTop: spacing.lg },
    entries: { marginTop: spacing.lg, paddingRight: spacing.xs, paddingVertical: 0 },
    entry: { alignItems: 'center', flexDirection: 'row', minHeight: 60, paddingVertical: spacing.xs },
    divided: { borderTopColor: colors.border, borderTopWidth: 1 },
    stepper: { flex: 1 },
    add: { alignSelf: 'flex-start', marginTop: spacing.sm },
    full: { margin: spacing.md },
    footer: {
        alignSelf: 'center',
        maxWidth: MAX_CONTENT_WIDTH,
        paddingBottom: spacing.sm,
        paddingHorizontal: spacing.lg,
        paddingTop: spacing.sm,
        width: '100%',
    },
});
