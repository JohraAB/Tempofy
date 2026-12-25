import { PatternStep, isPlainPattern, isValidPatternSteps, isValidRestPattern, isValidTempoPattern, plainSteps, stepsFromTempos, stepsUsing, temposOf } from '../engine/patterns';
import { TagNames, formatRests, formatSeconds, formatSteps, formatTempos } from './format';
import { Settings, isValidSetting } from './settings';
import { AfterRest } from './types';

// Saved class setups: the tempo and the timer under a name, to change class
// with. Kept on the phone, for every playlist. A setup holds only what does
// something in it: with the timer off no play time, with "Any" no range. What
// it does not hold is left alone when it is loaded.

export type SetupTempo =
    /** One tempo and what is above it, or any tempo. */
    | { mode: 'single'; tempo: number; range: number }
    | { mode: 'single'; tempo: null }
    /** Version 5.0 stored `tempos` here, one for each track. They are read as steps. */
    | { mode: 'pattern'; steps: PatternStep[]; range: number };

export type SetupTimer =
    | { mode: 'off' }
    | { mode: 'skip'; play: number }
    | { mode: 'rest'; play: number; rests: number[]; then: AfterRest };

export interface SetupSettings {
    tempo: SetupTempo;
    timer: SetupTimer;
}

export interface Setup extends SetupSettings {
    id: string;
    name: string;
}

export interface SavedSetups {
    /** In the order they were saved. It never changes, so that each stays where the hand expects it. */
    setups: Setup[];
    /** By playlist: the setup that was last used with it. */
    lastUsed: Record<string, string>;
    /** What this version cannot use, perhaps from a newer one. It is stored again as it was. */
    unread?: unknown[];
}

export const NO_SETUPS: SavedSetups = { setups: [], lastUsed: {} };

export const MAX_NAME_LENGTH = 40;

type SetupSource = Pick<Settings, 
    | 'tempoMode' | 'patternSteps' | 'bpmRange'
    | 'timerMode' | 'autoSkipTime' | 'restPattern' | 'afterRest'
>;

const captureTempo = (settings: SetupSource, tempo: number | null): SetupTempo => {
    if (settings.tempoMode === 'pattern') {
        return { mode: 'pattern', steps: plainSteps(settings.patternSteps), range: settings.bpmRange };
    }
    return tempo === null ? { mode: 'single', tempo } : { mode: 'single', tempo, range: settings.bpmRange };
};

/** The settings as a setup would hold them. `tempo` is the one tempo that is chosen, null for any. */
export const captureSetup = (settings: SetupSource, tempo: number | null): SetupSettings => ({
    tempo: captureTempo(settings, tempo),
    timer: settings.timerMode === 'off'
        ? { mode: 'off' }
        : settings.timerMode === 'skip'
            ? { mode: 'skip', play: settings.autoSkipTime }
            : { mode: 'rest', play: settings.autoSkipTime, rests: [...settings.restPattern], then: settings.afterRest },
});

/** What loading a setup changes in the settings. The one tempo is not a setting: it belongs to the playlist. */
export const settingsOf = ({ tempo, timer }: SetupSettings): Pick<SetupSource, 'tempoMode' | 'timerMode'> & Partial<SetupSource> => ({
    tempoMode: tempo.mode,
    ...(tempo.mode === 'pattern' && { patternSteps: tempo.steps }),
    ...('range' in tempo && { bpmRange: tempo.range }),
    timerMode: timer.mode,
    ...(timer.mode !== 'off' && { autoSkipTime: timer.play }),
    ...(timer.mode === 'rest' && { restPattern: timer.rests, afterRest: timer.then }),
});

// Both sides are made by captureSetup or by the reader below, with the fields in the same order.
export const sameSettings = (a: SetupSettings, b: SetupSettings): boolean => (
    JSON.stringify([a.tempo, a.timer]) === JSON.stringify([b.tempo, b.timer])
);

/** The setup that is in use: exactly the settings of now. With two of those, the one last used here. */
export const setupInUse = (setups: readonly Setup[], now: SetupSettings, lastId: string | undefined): Setup | undefined => {
    const same = setups.filter(setup => sameSettings(setup, now));
    return same.find(({ id }) => id === lastId) ?? same[0];
};

const plainName = (name: string) => name.trim().toLocaleLowerCase();

export const setupNamed = (setups: readonly Setup[], name: string): Setup | undefined => (
    setups.find(setup => plainName(setup.name) === plainName(name))
);

/** The setups with a step that asks for one of these tags. */
export const setupsUsing = (setups: readonly Setup[], tagIds: readonly string[]): Setup[] => (
    setups.filter(({ tempo }) => tempo.mode === 'pattern' && stepsUsing(tempo.steps, tagIds).length > 0)
);

/** The tags that the pattern or a setup asks for. */
export const tagsInUse = (pattern: readonly PatternStep[], setups: readonly Setup[]): ReadonlySet<string> => (
    new Set([pattern, ...setups.map(({ tempo }) => (tempo.mode === 'pattern' ? tempo.steps : []))].flat().flatMap(({ tag }) => tag ?? []))
);

// ---- In words ---------------------------------------------------------------

// Who shows a setup with tags gives their names: see TagNames.
const NO_NAMES: TagNames = () => null;

const patternRow = (steps: readonly PatternStep[], nameOf: TagNames) => ({
    label: 'Pattern',
    value: isPlainPattern(steps) ? `${formatTempos(temposOf(steps))} BPM` : formatSteps(steps, nameOf),
});

const tempoRows = (tempo: SetupTempo, nameOf: TagNames) => (tempo.mode === 'pattern'
    ? [
        patternRow(tempo.steps, nameOf),
        ...(temposOf(tempo.steps).length > 0 ? [{ label: 'Tempo range', value: `${tempo.range} BPM` }] : []),
    ]
    : [{ label: 'Tempo', value: tempoText(tempo) }]);

/** One line for each thing that is saved. */
export const setupRows = ({ tempo, timer }: SetupSettings, nameOf: TagNames = NO_NAMES): { label: string; value: string }[] => [
    ...tempoRows(tempo, nameOf),
    { label: 'Timer', value: { off: 'Off', skip: 'Auto-skip', rest: 'Auto-rest' }[timer.mode] },
    ...(timer.mode === 'off' ? [] : [{ label: 'Play', value: formatSeconds(timer.play) }]),
    ...(timer.mode === 'rest'
        ? [
            { label: 'Rest', value: formatRests(timer.rests) },
            { label: 'After the rest', value: timer.then === 'nextTrack' ? 'Next track' : 'Same track' },
        ]
        : []),
];

export const tempoText = (tempo: SetupTempo, nameOf: TagNames = NO_NAMES): string => {
    if (tempo.mode === 'pattern') {
        const { label, value } = patternRow(tempo.steps, nameOf);
        return `${label} ${value}`;
    }
    return tempo.tempo === null ? 'Any tempo' : `${tempo.tempo} to ${tempo.tempo + tempo.range} BPM`;
};

export const timerText = (timer: SetupTimer): string => {
    if (timer.mode === 'off') return 'Timer off';
    const plays = `plays ${formatSeconds(timer.play)}`;
    if (timer.mode === 'skip') return `Auto-skip: ${plays}`;
    return `Auto-rest: ${plays}, rests ${formatRests(timer.rests)}, then the ${timer.then === 'nextTrack' ? 'next' : 'same'} track`;
};

/** Keeps a number and its unit on the same line. */
export const unbroken = (text: string): string => text.replace(/ (?=(s|BPM)\b)/g, '\u00a0');

// ---- In storage -------------------------------------------------------------

type Fields = Record<string, unknown>;

const isObject = (value: unknown): value is Fields => typeof value === 'object' && value !== null && !Array.isArray(value);

// Beats in a bar of the dances that a setup could hold in version 5.0.
const DANCE_BEATS = new Map<unknown, number>([
    ['waltz', 3], ['tango', 2], ['vienneseWaltz', 3], ['slowFoxtrot', 4], ['quickstep', 4],
    ['samba', 2], ['chaChaCha', 4], ['rumba', 4], ['pasoDoble', 2], ['jive', 4],
]);
/** Each of them went from its slowest tempo to this much faster, in bars a minute. */
const DANCE_BARS = 2;

/**
 * A dance as the one tempo that plays the same tracks: 28 to 30 bars of waltz
 * are 84 to 90 BPM. Tracks saved at half or double tempo, which could be
 * played too, have no place in one tempo and are left out.
 */
const readDance = (dance: unknown, bars: unknown): SetupTempo | null => {
    const beats = DANCE_BEATS.get(dance);
    if (beats === undefined || typeof bars !== 'number' || !Number.isInteger(bars) || bars <= 0) return null;
    return { mode: 'single', tempo: bars * beats, range: DANCE_BARS * beats };
};

const readTempo = (value: unknown): SetupTempo | null => {
    if (!isObject(value)) return null;
    const { mode, tempo, steps, tempos, range, dance, bars } = value;
    if (mode === 'single' && tempo === null) return { mode, tempo };
    if (mode === 'dance') return readDance(dance, bars);
    if (!isValidSetting('bpmRange', range)) return null;
    if (mode === 'single' && typeof tempo === 'number' && Number.isInteger(tempo) && tempo > 0) return { mode, tempo, range };
    if (mode !== 'pattern') return null;
    if (steps === undefined) return isValidTempoPattern(tempos) ? { mode, steps: stepsFromTempos(tempos), range } : null;
    return isValidPatternSteps(steps) ? { mode, steps: plainSteps(steps), range } : null;
};

const readTimer = (value: unknown): SetupTimer | null => {
    if (!isObject(value)) return null;
    const { mode, play, rests, then } = value;
    if (mode === 'off') return { mode };
    if (!isValidSetting('autoSkipTime', play)) return null;
    if (mode === 'skip') return { mode, play };
    return mode === 'rest' && isValidRestPattern(rests) && isValidSetting('afterRest', then) ? { mode, play, rests, then } : null;
};

const readSetup = (value: unknown): Setup | null => {
    if (!isObject(value)) return null;
    const { id, name } = value;
    const tempo = readTempo(value.tempo);
    const timer = readTimer(value.timer);
    if (typeof id !== 'string' || typeof name !== 'string' || name.trim() === '' || !tempo || !timer) return null;
    return { id, name, tempo, timer };
};

/** Reads what is stored. A setup that cannot be used is left out, and the others are kept. */
export const parseSetups = (raw: string | null): SavedSetups => {
    let stored: unknown;
    try {
        stored = JSON.parse(raw ?? '');
    } catch {
        return NO_SETUPS;
    }
    if (!isObject(stored) || !Array.isArray(stored.setups)) return NO_SETUPS;
    const setups: Setup[] = [];
    const unread: unknown[] = [];
    for (const value of stored.setups) {
        const setup = readSetup(value);
        if (!setup) unread.push(value);
        else if (!setups.some(({ id }) => id === setup.id)) setups.push(setup);
    }
    const lastUsed = Object.entries(isObject(stored.lastUsed) ? stored.lastUsed : {})
        .filter((entry): entry is [string, string] => setups.some(({ id }) => id === entry[1]));
    return { setups, lastUsed: Object.fromEntries(lastUsed), ...(unread.length > 0 && { unread }) };
};

export const serialiseSetups = ({ setups, lastUsed, unread = [] }: SavedSetups): string => (
    JSON.stringify({ setups: [...setups, ...unread], lastUsed })
);

// ---- Changes ----------------------------------------------------------------

/** Adds a setup, or gives the one with that name these settings. It is the one last used with the playlist then. */
export const addSetup = (saved: SavedSetups, name: string, { tempo, timer }: SetupSettings, playlistId: string): SavedSetups => {
    const old = setupNamed(saved.setups, name);
    const id = old?.id ?? String(Math.max(0, ...[...saved.setups, ...(saved.unread ?? [])].map(setup => Number((setup as Partial<Setup> | null)?.id) || 0)) + 1);
    const setup: Setup = { id, name: name.trim(), tempo, timer };
    return {
        ...saved,
        setups: old ? saved.setups.map(other => (other === old ? setup : other)) : [...saved.setups, setup],
        lastUsed: { ...saved.lastUsed, [playlistId]: id },
    };
};

/** Another name or other settings for a setup. One that is gone stays gone, and no name keeps the old one. */
export const changeSetup = (saved: SavedSetups, id: string, name: string, { tempo, timer }: SetupSettings): SavedSetups => ({
    ...saved,
    setups: saved.setups.map(setup => (setup.id === id ? { id, name: name.trim() || setup.name, tempo, timer } : setup)),
});

export const removeSetup = (saved: SavedSetups, id: string): SavedSetups => ({
    ...saved,
    setups: saved.setups.filter(setup => setup.id !== id),
    lastUsed: Object.fromEntries(Object.entries(saved.lastUsed).filter(([, used]) => used !== id)),
});

export const markUsed = (saved: SavedSetups, id: string, playlistId: string): SavedSetups => ({
    ...saved,
    lastUsed: { ...saved.lastUsed, [playlistId]: id },
});
