import { useContext, useMemo } from 'react';
import { NowPlayingContext } from '../context/NowPlayingContext';
import { SettingsContext } from '../context/SettingsContext';
import { BAR_LIMITS, DanceChoice, danceWindows } from './dances';
import { TempoWindow } from './trackSelection';
import { useTempoStepper } from './useTempoStepper';

/** The dance that is chosen, with the bars a minute as they are pressed. The windows are null when it is not a dance that is played. */
export const useDanceTempo = () => {
    const settings = useContext(SettingsContext);
    const { applySettings } = useContext(NowPlayingContext);
    const { tempoMode, dance, danceBars, danceHalfDouble, setDanceBars } = settings;
    const stepper = useTempoStepper({
        tempo: danceBars,
        fallback: danceBars,
        ...BAR_LIMITS,
        onChoose: (bars) => {
            setDanceBars(bars);
            // At once, as Play or Next can be what comes next.
            applySettings({ ...settings, danceBars: bars });
        },
    });
    const bars = stepper.shown ?? danceBars;
    const choice = useMemo<DanceChoice>(() => ({ dance, bars, halfDouble: danceHalfDouble }), [dance, bars, danceHalfDouble]);
    const isDance = tempoMode === 'dance';
    const windows = useMemo<TempoWindow[] | null>(() => (isDance ? danceWindows(choice) : null), [isDance, choice]);
    return { stepper, choice, windows };
};
