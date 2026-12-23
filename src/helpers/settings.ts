import { AutoSkipMode } from './types';
import {
    DEFAULT_REST_PATTERN,
    DEFAULT_TEMPO_PATTERN,
    TempoMode,
    isTempoMode,
    isValidRestPattern,
    isValidTempoPattern,
    restPatternFromSingleLength,
    sameList,
} from '../engine/patterns';

export interface Settings {
    /** Where a track starts after an automatic skip, in ms. */
    introSkipTime: number;
    /** How much of a track's end is never played, in ms. */
    outroSkipTime: number;
    /** How long each part plays before the timer skips or pauses, in ms. */
    autoSkipTime: number;
    autoSkipMode: AutoSkipMode;
    /**
     * The lengths of the rests between parts, in ms, in the order they are
     * taken; after the last one the pattern starts over. One entry is the
     * same rest every time.
     */
    restPattern: number[];
    /** Width of the tempo window, in BPM. */
    bpmRange: number;
    /** One tempo for every track, or the tempo pattern. */
    tempoMode: TempoMode;
    /** The tempo of each step of the tempo pattern, in BPM. */
    tempoPattern: number[];
}

export type SettingKey = keyof Settings;

/** The settings that are one number each. */
export type NumberSettingKey = 'introSkipTime' | 'outroSkipTime' | 'autoSkipTime' | 'autoSkipMode' | 'bpmRange';

// These are also the AsyncStorage keys, one value per key. The number keys are
// the ones the app has always used, so existing users keep their settings.
export const SETTING_KEYS: readonly SettingKey[] = [
    'introSkipTime',
    'outroSkipTime',
    'autoSkipTime',
    'autoSkipMode',
    'restPattern',
    'bpmRange',
    'tempoMode',
    'tempoPattern',
];

/**
 * Where the single rest length was stored before there was a rest pattern. It
 * is only read: a user who has no stored pattern gets that rest, every time.
 */
export const LEGACY_PAUSE_TIME_KEY = 'pauseTime';

export const defaultSettings: Settings = {
    introSkipTime: 15000,
    outroSkipTime: 5000,
    autoSkipTime: 30000,
    autoSkipMode: AutoSkipMode.Skip,
    restPattern: [...DEFAULT_REST_PATTERN],
    bpmRange: 5,
    tempoMode: 'single',
    tempoPattern: [...DEFAULT_TEMPO_PATTERN],
};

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

const AUTO_SKIP_MODES: readonly number[] = [AutoSkipMode.Off, AutoSkipMode.Skip, AutoSkipMode.Pause];

/**
 * Whether `value` can be stored under `key`: a number that is not negative, a
 * known mode, or a pattern within its limits.
 */
export function isValidSetting<K extends SettingKey>(key: K, value: unknown): value is Settings[K] {
    switch (key) {
        case 'restPattern':
            return isValidRestPattern(value);
        case 'tempoPattern':
            return isValidTempoPattern(value);
        case 'tempoMode':
            return isTempoMode(value);
        default:
            break;
    }
    if (typeof value !== 'number' || !Number.isFinite(value)) {
        return false;
    }
    if (key === 'autoSkipMode') {
        return AUTO_SKIP_MODES.includes(value);
    }
    return value >= 0;
}

const sameValue = (a: unknown, b: unknown): boolean => (
    Array.isArray(a) && Array.isArray(b) ? sameList(a, b) : a === b
);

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
            if (!isValidSetting(action.key, action.value) || sameValue(state.values[action.key], action.value)) {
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
        case 'tempoPattern':
            try {
                return JSON.parse(raw);
            } catch {
                return undefined;
            }
        case 'tempoMode':
            return raw;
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

/** How a value is written to storage: a number or a mode as it is, a pattern as JSON. */
export function serialiseSetting(value: Settings[SettingKey]): string {
    return Array.isArray(value) ? JSON.stringify(value) : value.toString();
}

/**
 * Reads every stored setting. A key that cannot be read is left out, so its
 * default applies. A user from before the rest pattern has one rest length
 * stored: it becomes a pattern of that one rest.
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
    const readLegacyPauseTime = async (): Promise<number | undefined> => {
        try {
            const raw = await storage.getItem(LEGACY_PAUSE_TIME_KEY);
            if (raw === null || raw.trim() === '') {
                return undefined;
            }
            const value = Number(raw);
            return Number.isFinite(value) && value >= 0 ? value : undefined;
        } catch {
            return undefined;
        }
    };
    const [legacyPauseTime] = await Promise.all([readLegacyPauseTime(), ...SETTING_KEYS.map(read)]);
    if (stored.restPattern === undefined && legacyPauseTime !== undefined) {
        stored.restPattern = restPatternFromSingleLength(legacyPauseTime);
    }
    return stored;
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
