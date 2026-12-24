import React, { useContext } from 'react';
import { Pressable, StyleSheet, View } from 'react-native';
import { SettingsContext } from '../context/SettingsContext';
import { barsText, danceOf, danceWindow, rangeText, windowText } from '../helpers/dances';
import { TempoStepper } from '../helpers/useTempoStepper';
import { MIN_TOUCH_SIZE, spacing } from '../theme';
import { StepButton } from './StepButton';
import { AppText, Icon, SegmentOption, SegmentedControl, useFits } from './ui';

const OFF_ON: SegmentOption<string>[] = [
    { value: 'off', label: 'Off', tone: 'light' },
    { value: 'on', label: 'On', tone: 'light' },
];

/** "28 to 30 bars a minute" at normal text size, with some room to spare, and what it shares the line with. */
const BARS_WIDTH = 176;
const BESIDE_BARS = 176;

/** What a dance does and does not do. It is said wherever one is chosen. */
export const DANCE_NOTE = 'Goes by tempo, not by dance. Other dances at the same tempo are played too.';

export interface DanceControlsProps {
    /** The slowest bars a minute, while they are pressed. */
    stepper: TempoStepper;
    onChooseDance: () => void;
}

/** The dance whose tempo is played, how fast it is danced, and where its tracks may be saved. */
export const DanceControls = ({ stepper, onChooseDance }: DanceControlsProps) => {
    const { dance: id, danceBars, danceHalfDouble, setDanceHalfDouble } = useContext(SettingsContext);
    const dance = danceOf(id);
    const choice = { dance: id, bars: stepper.shown ?? danceBars };
    // On a line of its own where it could wrap: beside the buttons that would move them.
    const fits = useFits(BARS_WIDTH, BESIDE_BARS);
    const inBars = <AppText variant="rowTitle" accessibilityLiveRegion={fits ? 'none' : 'polite'}>{barsText(choice)}</AppText>;
    return (
        <View>
            <Pressable
                onPress={onChooseDance}
                accessibilityRole="button"
                accessibilityLabel={`${dance.name}. Change dance`}
                style={({ pressed }) => [styles.name, pressed && styles.pressed]}
            >
                <AppText variant="trackTitle" color="link" maxFontSizeMultiplier={1.5} style={styles.shrink}>{dance.name}</AppText>
                <AppText variant="label" style={styles.link}>Change</AppText>
                <Icon name="chevron-right" size={20} />
            </Pressable>
            {!fits && inBars}
            <View style={[styles.tempo, !fits && styles.top]}>
                <View accessible accessibilityLiveRegion="polite" style={styles.numbers}>
                    {fits && inBars}
                    <AppText variant="secondary" color="textMuted">{windowText(danceWindow(choice))}</AppText>
                    <AppText variant="secondary" color="textMuted">{`${dance.beats} beats in a bar`}</AppText>
                </View>
                <View style={styles.buttons}>
                    <StepButton icon="minus" label="1 bar a minute slower" step={() => stepper.step(-1)} disabled={!stepper.canLess} />
                    <StepButton icon="plus" label="1 bar a minute faster" step={() => stepper.step(1)} disabled={!stepper.canMore} />
                </View>
            </View>
            <AppText variant="secondary" color="textMuted" style={styles.note}>{DANCE_NOTE}</AppText>
            <View style={styles.also}>
                <View style={styles.alsoText}>
                    <AppText variant="rowTitle">Also tracks saved at half or double tempo</AppText>
                    <AppText variant="secondary" color="textMuted">
                        {[0.5, 2].map(factor => rangeText(danceWindow(choice, factor))).join(' and ')}
                    </AppText>
                </View>
                <SegmentedControl
                    label="Also tracks saved at half or double tempo"
                    options={OFF_ON}
                    value={danceHalfDouble ? 'on' : 'off'}
                    onChange={value => setDanceHalfDouble(value === 'on')}
                    onCard
                    style={styles.offOn}
                />
            </View>
        </View>
    );
};

const styles = StyleSheet.create({
    name: { alignItems: 'center', columnGap: spacing.xs, flexDirection: 'row', minHeight: MIN_TOUCH_SIZE },
    shrink: { flexGrow: 1, flexShrink: 1 },
    link: { textDecorationLine: 'underline' },
    tempo: { alignItems: 'center', columnGap: spacing.sm, flexDirection: 'row' },
    top: { alignItems: 'flex-start' },
    numbers: { flex: 1 },
    buttons: { flexDirection: 'row', gap: spacing.sm, marginLeft: 'auto' },
    note: { lineHeight: 20, marginTop: spacing.sm },
    also: { alignItems: 'center', columnGap: spacing.md, flexDirection: 'row', flexWrap: 'wrap', marginTop: spacing.sm, rowGap: spacing.xs },
    alsoText: { flexBasis: 160, flexGrow: 1, flexShrink: 1 },
    offOn: { minWidth: 120 },
    pressed: { opacity: 0.6 },
});
