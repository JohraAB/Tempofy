import { AfterRest, SignalMode, TimerMode } from './types';
import {
    DEFAULT_PATTERN_STEPS,
    DEFAULT_REST_PATTERN,
    PatternStep,
    TempoMode,
    isTempoMode,
    isValidPatternSteps,
    isValidRestPattern,
    isValidTempoPattern,
    plainSteps,
    restPatternFromSingleLength,
    sameList,
    sameSteps,
    stepsFromTempos,
} from '../engine/patterns';

export interface Settings {
    /** Where a track starts after an automatic skip, in ms. */
    introSkipTime: number;
    /** How much of a track's end is never played, in ms. */
    outroSkipTime: number;
    /** How long each part plays before the timer does something, in ms. */
    autoSkipTime: number;
    /** What the timer does then. */
    timerMode: TimerMode;
    /** With Auto-rest: what plays after a rest. */
    afterRest: AfterRest;
    /**
     * The lengths of the rests between parts, in ms, in the order they are
     * taken; after the last one the pattern starts over. One entry is the
     * same rest every time.
     */
    restPattern: number[];
    /** Width of the tempo window, in BPM. */
    bpmRange: number;
    /** One tempo for every track, or the pattern. Version 5.0 could store "dance" too: that is one tempo now. */
    tempoMode: TempoMode;
    /** The steps of the pattern, in order. */
    patternSteps: PatternStep[];
    /** Turn the music down before the timer changes it and up after, instead of cutting it. */
    softTransitions: boolean;
    /** The signal some seconds before the timer changes the music. */
    signalMode: SignalMode;
}

export type SettingKey = keyof Settings;

/** The settings that are one number each. */
export type NumberSettingKey = 'introSkipTime' | 'outroSkipTime' | 'autoSkipTime' | 'bpmRange';

// These are also the AsyncStorage keys, one value per key. The number keys are
// the ones the app has always used, so existing users keep their settings.
export const SETTING_KEYS: readonly SettingKey[] = [
    'introSkipTime',
    'outroSkipTime',
    'autoSkipTime',
    'timerMode',
    'afterRest',
    'restPattern',
    'bpmRange',
    'tempoMode',
    'patternSteps',
    'softTransitions',
    'signalMode',
];

/**
 * Where the single rest length was stored before there was a rest pattern. It
 * is only read: a user who has no stored pattern gets that rest, every time.
 */
export const LEGACY_PAUSE_TIME_KEY = 'pauseTime';

/**
 * Where version 5.0 stored the pattern: one tempo for each track. It is only
 * read, and only while there are no steps stored: so 5.0 still finds it.
 */
export const LEGACY_TEMPO_PATTERN_KEY = 'tempoPattern';

/**
 * Where the timer was stored while Auto-skip still rested before the next
 * track. It is only read, and only for what is not stored in the new form: so
 * a choice made since is never converted.
 */
export const LEGACY_TIMER_KEY = 'autoSkipMode';

/** What each stored number did, in today's words. Nobody's timer does something else after the update. */
const LEGACY_TIMERS: Record<string, Pick<Settings, 'timerMode'> & Partial<Settings>> = {
    0: { timerMode: 'off' },
    1: { timerMode: 'rest', afterRest: 'nextTrack' },
    2: { timerMode: 'rest', afterRest: 'sameTrack' },
};

export const defaultSettings: Settings = {
    introSkipTime: 15000,
    outroSkipTime: 5000,
    autoSkipTime: 30000,
    timerMode: 'rest',
    afterRest: 'nextTrack',
    restPattern: [...DEFAULT_REST_PATTERN],
    bpmRange: 5,
    tempoMode: 'single',
    patternSteps: plainSteps(DEFAULT_PATTERN_STEPS),
    softTransitions: true,
    signalMode: 'off',
};

/**
 * What the timer does for somebody who is new: nothing until they choose it.
 * `defaultSettings` stays what it was before that, for everybody who has the
 * app already and has never chosen.
 */
export const NEW_USER_TIMER: TimerMode = 'off';

/**
 * The pattern somebody who is new starts from: "Slow" of the ready-made ones.
 * A pattern is only stored once it is changed, so whoever has the app already
 * may be playing the one in `defaultSettings`, and keeps it.
 */
export const NEW_USER_PATTERN: readonly PatternStep[] = stepsFromTempos([85, 105]);

/** The first start of the app is this short ago at most when it is the one that is going on. */
const FIRST_START_MS = 60000;

/**
 * Whether this is the first time the app is started here. Anything that is
 * stored says no: a setting in its old or new form, a session, a pinned
 * playlist. So does a storage that was made before this start. When it cannot
 * be told the answer is no, as nobody's timer may do something else after an
 * update. Asked before anything is written.
 */
export async function isFirstStart(
    storage: { getAllKeys: () => Promise<readonly string[]> },
    storageAge: () => number | null,
): Promise<boolean> {
    try {
        if ((await storage.getAllKeys()).length > 0) {
            return false;
        }
        const age = storageAge();
        // Below zero the clock was set back since, whenever that was.
        return age !== null && age >= 0 && age < FIRST_START_MS;
    } catch {
        return false;
    }
}

export interface SettingsState {
    values: Settings;
    /** True once the stored values have been read. */
    hydrated: boolean;
    /** Keys the user changed before the stored values arrived. */
    changed: readonly SettingKey[];
}

export const initialSettingsState: SettingsState = {
    values: defaultSettings,
    hydrated: false,
    changed: [],
};

export type SettingsAction =
    | { type: 'hydrate'; stored: Partial<Settings> }
    | { type: 'set'; key: SettingKey; value: unknown };

const TIMER_MODES: readonly unknown[] = ['off', 'skip', 'rest'] satisfies TimerMode[];
const AFTER_REST: readonly unknown[] = ['nextTrack', 'sameTrack'] satisfies AfterRest[];
const SIGNALS: readonly unknown[] = ['off', 'sound', 'vibration', 'both'] satisfies SignalMode[];

/**
 * Whether `value` can be stored under `key`: a number that is not negative, a
 * known mode, on or off, or a pattern within its limits.
 */
export function isValidSetting<K extends SettingKey>(key: K, value: unknown): value is Settings[K] {
    switch (key) {
        case 'restPattern':
            return isValidRestPattern(value);
        case 'patternSteps':
            return isValidPatternSteps(value);
        case 'tempoMode':
            return isTempoMode(value);
        case 'timerMode':
            return TIMER_MODES.includes(value);
        case 'afterRest':
            return AFTER_REST.includes(value);
        case 'signalMode':
            return SIGNALS.includes(value);
        case 'softTransitions':
            return typeof value === 'boolean';
        default:
            break;
    }
    return typeof value === 'number' && Number.isFinite(value) && value >= 0;
}

const sameValue = (key: SettingKey, a: unknown, b: unknown): boolean => {
    if (key === 'patternSteps') return sameSteps(a as PatternStep[], b as PatternStep[]);
    return Array.isArray(a) && Array.isArray(b) ? sameList(a, b) : a === b;
};

export function settingsReducer(state: SettingsState, action: SettingsAction): SettingsState {
    switch (action.type) {
        case 'hydrate': {
            const values: Settings = { ...state.values };
            const take = <K extends SettingKey>(key: K) => {
                const stored = action.stored[key];
                // A value the user set while the stored ones were still loading
                // is newer than what is in storage, so it wins.
                if (stored !== undefined && isValidSetting(key, stored) && !state.changed.includes(key)) {
                    values[key] = stored;
                }
            };
            SETTING_KEYS.forEach(take);
            return { values, hydrated: true, changed: [] };
        }
        case 'set': {
            if (!isValidSetting(action.key, action.value)) {
                return state;
            }
            // Choosing what is shown already counts too while the stored
            // values are on their way: they may be something else.
            if (sameValue(action.key, state.values[action.key], action.value) && (state.hydrated || state.changed.includes(action.key))) {
                return state;
            }
            return {
                values: { ...state.values, [action.key]: action.value },
                hydrated: state.hydrated,
                changed: state.hydrated || state.changed.includes(action.key)
                    ? state.changed
                    : [...state.changed, action.key],
            };
        }
    }
}

/** The part of AsyncStorage the settings use. */
export interface SettingsStorage {
    getItem: (key: string) => Promise<string | null>;
    setItem: (key: string, value: string) => Promise<void>;
}

const parseValue = (key: SettingKey, raw: string): unknown => {
    switch (key) {
        case 'restPattern':
        case 'patternSteps':
            try {
                return JSON.parse(raw);
            } catch {
                return undefined;
            }
        case 'tempoMode':
        case 'timerMode':
        case 'afterRest':
        case 'signalMode':
            return raw;
        case 'softTransitions':
            return raw === 'true' ? true : raw === 'false' ? false : undefined;
        default:
            return Number(raw);
    }
};

/** Reads one stored value. Missing, empty or unusable values give undefined. */
export function parseStoredSetting<K extends SettingKey>(key: K, raw: string | null | undefined): Settings[K] | undefined {
    if (raw === null || raw === undefined || raw.trim() === '') {
        return undefined;
    }
    const value = parseValue(key, raw);
    return isValidSetting(key, value) ? value : undefined;
}

/** How a value is written to storage: a number, a mode, or true or false as it is, a pattern as JSON. */
export function serialiseSetting(value: Settings[SettingKey]): string {
    return Array.isArray(value) ? JSON.stringify(value) : value.toString();
}

/**
 * Reads every stored setting. A key that cannot be read is left out, so its
 * default applies. A user from before the rest pattern has one rest length
 * stored: it becomes a pattern of that one rest. One from before Auto-skip
 * without a rest has a number for the timer: it becomes what that number did.
 * One from version 5.0 has a pattern of tempos: each becomes a step of one track.
 */
export async function loadStoredSettings(storage: SettingsStorage): Promise<Partial<Settings>> {
    const stored: Partial<Settings> = {};
    const read = async <K extends SettingKey>(key: K) => {
        try {
            const value = parseStoredSetting(key, await storage.getItem(key));
            if (value !== undefined) {
                stored[key] = value;
            }
        } catch {
            // Unreadable: keep the default.
        }
    };
    const readLegacyNumber = async (key: string): Promise<number | undefined> => {
        try {
            const raw = await storage.getItem(key);
            if (raw === null || raw.trim() === '') {
                return undefined;
            }
            const value = Number(raw);
            return Number.isFinite(value) && value >= 0 ? value : undefined;
        } catch {
            return undefined;
        }
    };
    const readLegacyPattern = async (): Promise<PatternStep[] | undefined> => {
        try {
            const tempos: unknown = JSON.parse((await storage.getItem(LEGACY_TEMPO_PATTERN_KEY)) ?? 'null');
            return isValidTempoPattern(tempos) ? stepsFromTempos(tempos) : undefined;
        } catch {
            return undefined;
        }
    };
    const [legacyPauseTime, legacyTimer, legacyPattern] = await Promise.all([
        readLegacyNumber(LEGACY_PAUSE_TIME_KEY),
        readLegacyNumber(LEGACY_TIMER_KEY),
        readLegacyPattern(),
        ...SETTING_KEYS.map(read),
    ]);
    if (stored.restPattern === undefined && legacyPauseTime !== undefined) {
        stored.restPattern = restPatternFromSingleLength(legacyPauseTime);
    }
    if (stored.patternSteps === undefined && legacyPattern !== undefined) {
        stored.patternSteps = legacyPattern;
    }
    return { ...(legacyTimer === undefined ? undefined : LEGACY_TIMERS[legacyTimer]), ...stored };
}

/** Stores one setting. A failed write is ignored: the value still applies until the app closes. */
export async function storeSetting<K extends SettingKey>(storage: SettingsStorage, key: K, value: Settings[K]): Promise<void> {
    if (!isValidSetting(key, value)) {
        return;
    }
    try {
        await storage.setItem(key, serialiseSetting(value));
    } catch {
        // Not saved.
    }
}
