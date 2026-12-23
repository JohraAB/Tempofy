import { isValidRestPattern, isValidTempoPattern } from '../engine/patterns';
import { DanceId, barsText, danceOf, isDanceBars, isDanceId } from './dances';
import { formatRests, formatSeconds, formatTempos } from './format';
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
    | { mode: 'pattern'; tempos: number[]; range: number }
    | { mode: 'dance'; dance: DanceId; bars: number; halfDouble: boolean };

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
    | 'tempoMode' | 'tempoPattern' | 'bpmRange' | 'dance' | 'danceBars' | 'danceHalfDouble'
    | 'timerMode' | 'autoSkipTime' | 'restPattern' | 'afterRest'
>;

const captureTempo = (settings: SetupSource, tempo: number | null): SetupTempo => {
    switch (settings.tempoMode) {
        case 'pattern':
            return { mode: 'pattern', tempos: [...settings.tempoPattern], range: settings.bpmRange };
        case 'dance':
            return { mode: 'dance', dance: settings.dance, bars: settings.danceBars, halfDouble: settings.danceHalfDouble };
        default:
            return tempo === null ? { mode: 'single', tempo } : { mode: 'single', tempo, range: settings.bpmRange };
    }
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
    ...(tempo.mode === 'pattern' && { tempoPattern: tempo.tempos }),
    ...(tempo.mode === 'dance' && { dance: tempo.dance, danceBars: tempo.bars, danceHalfDouble: tempo.halfDouble }),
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

// ---- In words ---------------------------------------------------------------

const tempoRows = (tempo: SetupTempo) => {
    switch (tempo.mode) {
        case 'pattern':
            return [
                { label: 'Tempo pattern', value: `${formatTempos(tempo.tempos)} BPM` },
                { label: 'Tempo range', value: `${tempo.range} BPM` },
            ];
        case 'dance':
            return [
                { label: 'Dance', value: danceOf(tempo.dance).name },
                { label: 'Tempo', value: barsText(tempo) },
                { label: 'Half or double tempo', value: tempo.halfDouble ? 'Played too' : 'Not played' },
            ];
        default:
            return [{ label: 'Tempo', value: tempoText(tempo) }];
    }
};

/** One line for each thing that is saved. */
export const setupRows = ({ tempo, timer }: SetupSettings): { label: string; value: string }[] => [
    ...tempoRows(tempo),
    { label: 'Timer', value: { off: 'Off', skip: 'Auto-skip', rest: 'Auto-rest' }[timer.mode] },
    ...(timer.mode === 'off' ? [] : [{ label: 'Play', value: formatSeconds(timer.play) }]),
    ...(timer.mode === 'rest'
        ? [
            { label: 'Rest', value: formatRests(timer.rests) },
            { label: 'After the rest', value: timer.then === 'nextTrack' ? 'Next track' : 'Same track' },
        ]
        : []),
];

export const tempoText = (tempo: SetupTempo): string => {
    if (tempo.mode === 'pattern') return `Tempo pattern ${formatTempos(tempo.tempos)} BPM`;
    if (tempo.mode === 'dance') return `${danceOf(tempo.dance).name}, ${barsText(tempo)}${tempo.halfDouble ? ', half or double too' : ''}`;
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

const readTempo = (value: unknown): SetupTempo | null => {
    if (!isObject(value)) return null;
    const { mode, tempo, tempos, range, dance, bars, halfDouble } = value;
    if (mode === 'single' && tempo === null) return { mode, tempo };
    if (mode === 'dance') {
        return isDanceId(dance) && isDanceBars(bars) && typeof halfDouble === 'boolean' ? { mode, dance, bars, halfDouble } : null;
    }
    if (!isValidSetting('bpmRange', range)) return null;
    if (mode === 'single' && typeof tempo === 'number' && Number.isInteger(tempo) && tempo > 0) return { mode, tempo, range };
    return mode === 'pattern' && isValidTempoPattern(tempos) ? { mode, tempos, range } : null;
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
