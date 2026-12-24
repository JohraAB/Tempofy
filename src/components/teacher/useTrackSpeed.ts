import { useContext } from 'react';
import { TempoContext } from '../../context/TempoContext';
import { trackBars } from '../../helpers/dances';
import { tempoOf } from '../../helpers/tempo';
import { useDanceTempo } from '../../helpers/useDanceTempo';

export interface TrackSpeed {
    value: number;
    /** With its unit, short. */
    text: string;
    /** With its unit, to be read out. */
    spoken: string;
}

/** How fast a track is, as the player says it: in BPM, and with a dance in bars a minute. */
export const useTrackSpeed = () => {
    const { allTempos } = useContext(TempoContext);
    const { choice, windows } = useDanceTempo();
    const speedOf = (tempo: number | null): TrackSpeed | null => {
        if (tempo === null) return null;
        const bars = windows && trackBars(tempo, choice);
        if (bars === null) return { value: tempo, text: `${tempo} BPM`, spoken: `${tempo} BPM` };
        // Whole ones: a decimal says nothing from across the room.
        const value = Math.round(bars);
        return { value, text: `${value} bars`, spoken: `${value} bars a minute` };
    };
    return {
        inBars: windows !== null,
        speedOf,
        speedOfTrack: (track: Parameters<typeof tempoOf>[0] | null | undefined) => speedOf(track ? tempoOf(track, allTempos) : null),
    };
};
