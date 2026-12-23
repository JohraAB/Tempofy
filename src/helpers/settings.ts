import { AutoSkipMode } from './types';

export interface Settings {
    /** Where a track starts after an automatic skip, in ms. */
    introSkipTime: number;
    /** How much of a track's end is never played, in ms. */
    outroSkipTime: number;
    /** How long each part plays before the timer skips or pauses, in ms. */
    autoSkipTime: number;
    autoSkipMode: AutoSkipMode;
    /** Length of the rest between parts, in ms. */
    pauseTime: number;
    /** Width of the tempo window, in BPM. */
    bpmRange: number;
}

export type SettingKey = keyof Settings;

// These are also the AsyncStorage keys, one value per key. They are the keys
// the app has always used, so existing users keep their settings.
export const SETTING_KEYS: readonly SettingKey[] = [
    'introSkipTime',
    'outroSkipTime',
    'autoSkipTime',
    'autoSkipMode',
    'pauseTime',
    'bpmRange',
];

export const defaultSettings: Settings = {
    introSkipTime: 15000,
    outroSkipTime: 5000,
    autoSkipTime: 30000,
    autoSkipMode: AutoSkipMode.Skip,
    pauseTime: 5000,
    bpmRange: 5,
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
    | { type: 'set'; key: SettingKey; value: number };

const AUTO_SKIP_MODES: readonly number[] = [AutoSkipMode.Off, AutoSkipMode.Skip, AutoSkipMode.Pause];

/** Whether `value` can be stored under `key`: a number that is not negative, or a known mode. */
export function isValidSetting(key: SettingKey, value: unknown): value is number {
    if (typeof value !== 'number' || !Number.isFinite(value)) {
        return false;
    }
    if (key === 'autoSkipMode') {
        return AUTO_SKIP_MODES.includes(value);
    }
    return value >= 0;
}

export function settingsReducer(state: SettingsState, action: SettingsAction): SettingsState {
    switch (action.type) {
        case 'hydrate': {
            const values = { ...state.values };
            for (const key of SETTING_KEYS) {
                const stored = action.stored[key];
                // A value the user set while the stored ones were still loading
                // is newer than what is in storage, so it wins.
                if (stored !== undefined && isValidSetting(key, stored) && !state.changed.includes(key)) {
                    values[key] = stored;
                }
            }
            return { values, hydrated: true, changed: [] };
        }
        case 'set': {
            if (!isValidSetting(action.key, action.value) || state.values[action.key] === action.value) {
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

/** Reads one stored value. Missing, empty or unusable values give undefined. */
export function parseStoredSetting(key: SettingKey, raw: string | null | undefined): number | undefined {
    if (raw === null || raw === undefined || raw.trim() === '') {
        return undefined;
    }
    const value = Number(raw);
    return isValidSetting(key, value) ? value : undefined;
}

/** Reads every stored setting. A key that cannot be read is left out, so its default applies. */
export async function loadStoredSettings(storage: SettingsStorage): Promise<Partial<Settings>> {
    const stored: Partial<Settings> = {};
    await Promise.all(SETTING_KEYS.map(async (key) => {
        try {
            const value = parseStoredSetting(key, await storage.getItem(key));
            if (value !== undefined) {
                stored[key] = value;
            }
        } catch {
            // Unreadable: keep the default.
        }
    }));
    return stored;
}

/** Stores one setting. A failed write is ignored: the value still applies until the app closes. */
export async function storeSetting(storage: SettingsStorage, key: SettingKey, value: number): Promise<void> {
    if (!isValidSetting(key, value)) {
        return;
    }
    try {
        await storage.setItem(key, value.toString());
    } catch {
        // Not saved.
    }
}
