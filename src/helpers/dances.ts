import { TempoWindow } from './trackSelection';

// The ten competition dances with their tempos.
//
// Bars a minute: WDSF Competition Rules 2027, in force from 1 January 2027,
// Rule E.3, 3.2 (https://www.worlddancesport.org/Rules).
// Beats in a bar: NDCA Rules & Regulations, January 2026, section IX, B.4
// (https://www.ndca.org), as WDSF does not state them.

export const DANCE_SOURCE = 'Bars a minute: WDSF Competition Rules 2027. Beats in a bar: NDCA Rules 2026.';

export type DanceId =
    | 'waltz' | 'tango' | 'vienneseWaltz' | 'slowFoxtrot' | 'quickstep'
    | 'samba' | 'chaChaCha' | 'rumba' | 'pasoDoble' | 'jive';

export interface Dance {
    id: DanceId;
    name: string;
    group: 'Standard' | 'Latin';
    /** The slowest and the fastest at competitions, in bars a minute. */
    bars: readonly [number, number];
    /** Beats in a bar. */
    beats: number;
}

export const DANCES: readonly Dance[] = [
    { id: 'waltz', name: 'Waltz', group: 'Standard', bars: [28, 30], beats: 3 },
    { id: 'tango', name: 'Tango', group: 'Standard', bars: [31, 33], beats: 2 },
    { id: 'vienneseWaltz', name: 'Viennese Waltz', group: 'Standard', bars: [58, 60], beats: 3 },
    { id: 'slowFoxtrot', name: 'Slow Foxtrot', group: 'Standard', bars: [28, 30], beats: 4 },
    { id: 'quickstep', name: 'Quickstep', group: 'Standard', bars: [50, 52], beats: 4 },
    { id: 'samba', name: 'Samba', group: 'Latin', bars: [50, 52], beats: 2 },
    { id: 'chaChaCha', name: 'Cha-Cha-Cha', group: 'Latin', bars: [30, 32], beats: 4 },
    { id: 'rumba', name: 'Rumba', group: 'Latin', bars: [24, 26], beats: 4 },
    { id: 'pasoDoble', name: 'Paso Doble', group: 'Latin', bars: [58, 60], beats: 2 },
    { id: 'jive', name: 'Jive', group: 'Latin', bars: [42, 44], beats: 4 },
];

/** What the slowest bars a minute of a dance can be set to. */
export const BAR_LIMITS = { min: 15, max: 70 } as const;

/** A dance, at the tempo it is danced at here. */
export interface DanceChoice {
    dance: DanceId;
    /** The slowest, in bars a minute. The fastest is as far above it as at competitions. */
    bars: number;
    /** Also tracks whose tempo is saved at half of what is danced, or at double. */
    halfDouble: boolean;
}

export const isDanceId = (value: unknown): value is DanceId => DANCES.some(({ id }) => id === value);

export const isDanceBars = (value: unknown): value is number => (
    typeof value === 'number' && Number.isInteger(value) && value >= BAR_LIMITS.min && value <= BAR_LIMITS.max
);

export const danceOf = (id: DanceId): Dance => DANCES.find(dance => dance.id === id) ?? DANCES[0];

/** The slowest and the fastest of a choice, in bars a minute. */
export const barsOf = ({ dance, bars }: Pick<DanceChoice, 'dance' | 'bars'>): [number, number] => {
    const [slowest, fastest] = danceOf(dance).bars;
    return [bars, bars + fastest - slowest];
};

/** The tempos of a choice in BPM, times `factor`: 0.5 and 2 for tracks that are saved at half and at double. */
export const danceWindow = (choice: Pick<DanceChoice, 'dance' | 'bars'>, factor = 1): TempoWindow => {
    const [slowest, fastest] = barsOf(choice).map(bars => bars * danceOf(choice.dance).beats * factor);
    // Tempos are whole numbers.
    return { min: Math.ceil(slowest), max: Math.floor(fastest) };
};

const FACTORS = [1, 0.5, 2];

/** Which tempos a choice plays. */
export const danceWindows = (choice: DanceChoice): TempoWindow[] => (
    (choice.halfDouble ? FACTORS : [1]).map(factor => danceWindow(choice, factor))
);

/**
 * A track's tempo in bars a minute of the dance. One at half or double is
 * counted the way it is danced. A track that is just too slow or too fast has
 * a decimal, as the whole number would say that it fits.
 */
export const trackBars = (tempo: number | null, choice: DanceChoice): number | null => {
    if (tempo === null || tempo <= 0) return null;
    const factor = (choice.halfDouble ? FACTORS : [1]).find((by) => {
        const { min, max } = danceWindow(choice, by);
        return tempo >= min && tempo <= max;
    });
    const exact = tempo / (factor ?? 1) / danceOf(choice.dance).beats;
    const rounded = Math.round(exact);
    const [slowest, fastest] = barsOf(choice);
    return factor === undefined && rounded >= slowest && rounded <= fastest ? Math.round(exact * 10) / 10 : rounded;
};

export const rangeText = ({ min, max }: TempoWindow): string => `${min} to ${max}`;

export const windowText = (window: TempoWindow): string => `${rangeText(window)} BPM`;

/** "28 to 30 bars a minute" */
export const barsText = (choice: Pick<DanceChoice, 'dance' | 'bars'>): string => `${barsOf(choice).join(' to ')} bars a minute`;
