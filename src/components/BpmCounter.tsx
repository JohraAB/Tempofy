import React from 'react';
import { StyleSheet } from 'react-native';
import { useTempoCounter } from '../helpers/hooks';
import { spacing } from '../theme';
import { TempoCounter } from './TempoCounter';
import { ScreenContainer, ScreenHeader } from './ui';

export interface BpmCounterProps {
    onBack: () => void;
}

/** The tap counter on its own, for anyone without Premium or a track to correct. Saves nothing. */
export const BpmCounter = ({ onBack }: BpmCounterProps) => {
    const { bpm, taps, tap, setBpm } = useTempoCounter();
    return (
        <ScreenContainer
            header={<ScreenHeader title="BPM counter" variant="compact" onBack={onBack} />}
            contentStyle={styles.content}
        >
            <TempoCounter
                tempo={Math.round(bpm)}
                onTap={tap}
                onAdjust={setBpm}
                hint={taps > 1 ? `${taps} taps. Keep going for a steadier number.` : 'Tap the circle in time with the music'}
            />
        </ScreenContainer>
    );
};

const styles = StyleSheet.create({
    content: { justifyContent: 'center', paddingTop: spacing.sm },
});
