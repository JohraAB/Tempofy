import {
    LEGACY_PAUSE_TIME_KEY,
    SETTING_KEYS,
    SettingsState,
    SettingsStorage,
    defaultSettings,
    initialSettingsState,
    isValidSetting,
    loadStoredSettings,
    parseStoredSetting,
    settingsReducer,
    serialiseSetting,
    storeSetting,
} from '../settings';
import { AutoSkipMode } from '../types';

const hydrated: SettingsState = { values: defaultSettings, hydrated: true, changed: [] };

const fakeStorage = (initial: Record<string, string> = {}) => {
    const data = new Map(Object.entries(initial));
    const storage: SettingsStorage = {
        getItem: jest.fn(async (key: string) => data.get(key) ?? null),
        setItem: jest.fn(async (key: string, value: string) => {
            data.set(key, value);
        }),
    };
    return { data, storage };
};

describe('settingsReducer', () => {
    it('starts from the defaults, not yet hydrated', () => {
        expect(initialSettingsState).toEqual({ values: defaultSettings, hydrated: false, changed: [] });
    });

    it('hydrate takes the stored values and keeps the default for the rest', () => {
        const state = settingsReducer(initialSettingsState, {
            type: 'hydrate',
            stored: { autoSkipTime: 45000, autoSkipMode: AutoSkipMode.Pause },
        });

        expect(state.hydrated).toBe(true);
        expect(state.values).toEqual({ ...defaultSettings, autoSkipTime: 45000, autoSkipMode: AutoSkipMode.Pause });
    });

    it('hydrate ignores stored values that are not usable', () => {
        const state = settingsReducer(initialSettingsState, {
            type: 'hydrate',
            stored: { outroSkipTime: -1, bpmRange: NaN, autoSkipMode: 7 as AutoSkipMode, restPattern: [], tempoPattern: [150] },
        });

        expect(state.values).toEqual(defaultSettings);
        expect(state.hydrated).toBe(true);
    });

    it('set changes one value and leaves the others', () => {
        const state = settingsReducer(hydrated, { type: 'set', key: 'bpmRange', value: 8 });

        expect(state.values).toEqual({ ...defaultSettings, bpmRange: 8 });
    });

    it('set returns the same state for an unchanged or unusable value', () => {
        expect(settingsReducer(hydrated, { type: 'set', key: 'bpmRange', value: defaultSettings.bpmRange })).toBe(hydrated);
        expect(settingsReducer(hydrated, { type: 'set', key: 'outroSkipTime', value: NaN })).toBe(hydrated);
        expect(settingsReducer(hydrated, { type: 'set', key: 'outroSkipTime', value: -1000 })).toBe(hydrated);
        expect(settingsReducer(hydrated, { type: 'set', key: 'restPattern', value: [...defaultSettings.restPattern] })).toBe(hydrated);
        expect(settingsReducer(hydrated, { type: 'set', key: 'restPattern', value: [7000] })).toBe(hydrated);
        expect(settingsReducer(hydrated, { type: 'set', key: 'tempoMode', value: 'both' })).toBe(hydrated);
        expect(settingsReducer(hydrated, { type: 'set', key: 'autoSkipMode', value: 3 })).toBe(hydrated);
    });

    it('a value set before the stored ones arrive is not overwritten by them', () => {
        const changed = settingsReducer(initialSettingsState, { type: 'set', key: 'autoSkipTime', value: 60000 });
        const state = settingsReducer(changed, {
            type: 'hydrate',
            stored: { autoSkipTime: 45000, outroSkipTime: 9000 },
        });

        expect(state.values.autoSkipTime).toBe(60000);
        expect(state.values.outroSkipTime).toBe(9000);
        expect(state.changed).toEqual([]);
    });
});

describe('isValidSetting', () => {
    it('accepts zero and positive numbers for times and the range', () => {
        expect(isValidSetting('introSkipTime', 0)).toBe(true);
        expect(isValidSetting('bpmRange', 2.5)).toBe(true);
    });

    it('rejects negative numbers, NaN, infinity and non-numbers', () => {
        expect(isValidSetting('introSkipTime', -1)).toBe(false);
        expect(isValidSetting('introSkipTime', NaN)).toBe(false);
        expect(isValidSetting('introSkipTime', Infinity)).toBe(false);
        expect(isValidSetting('introSkipTime', '5')).toBe(false);
    });

    it('accepts only the three modes for autoSkipMode', () => {
        expect(isValidSetting('autoSkipMode', AutoSkipMode.Off)).toBe(true);
        expect(isValidSetting('autoSkipMode', AutoSkipMode.Pause)).toBe(true);
        expect(isValidSetting('autoSkipMode', 3)).toBe(false);
        expect(isValidSetting('autoSkipMode', 0.5)).toBe(false);
    });
});

describe('parseStoredSetting', () => {
    it('reads a stored number', () => {
        expect(parseStoredSetting('autoSkipTime', '45000')).toBe(45000);
        expect(parseStoredSetting('bpmRange', '2.5')).toBe(2.5);
    });

    it('gives undefined for a missing, empty or unusable value', () => {
        expect(parseStoredSetting('autoSkipTime', null)).toBeUndefined();
        expect(parseStoredSetting('autoSkipTime', undefined)).toBeUndefined();
        expect(parseStoredSetting('autoSkipTime', '')).toBeUndefined();
        expect(parseStoredSetting('autoSkipTime', 'NaN')).toBeUndefined();
        expect(parseStoredSetting('autoSkipTime', 'abc')).toBeUndefined();
        expect(parseStoredSetting('autoSkipTime', '-5')).toBeUndefined();
    });
});

describe('loadStoredSettings', () => {
    it('reads the keys the app has always used', async () => {
        // What a current user has in AsyncStorage: one number per key.
        const { storage } = fakeStorage({
            introSkipTime: '20000',
            outroSkipTime: '8000',
            autoSkipTime: '45000',
            autoSkipMode: '2',
            pauseTime: '10000',
            bpmRange: '3',
        });

        expect(await loadStoredSettings(storage)).toEqual({
            introSkipTime: 20000,
            outroSkipTime: 8000,
            autoSkipTime: 45000,
            autoSkipMode: AutoSkipMode.Pause,
            // The one rest length from before the rest pattern: that rest, every time.
            restPattern: [10000],
            bpmRange: 3,
        });
        expect((storage.getItem as jest.Mock).mock.calls.map(call => call[0]).sort())
            .toEqual([...SETTING_KEYS, LEGACY_PAUSE_TIME_KEY].sort());
    });

    it('takes the old single rest length to the nearest length a pattern accepts', async () => {
        expect(await loadStoredSettings(fakeStorage({ pauseTime: '12000' }).storage)).toEqual({ restPattern: [10000] });
        expect(await loadStoredSettings(fakeStorage({ pauseTime: '0' }).storage)).toEqual({ restPattern: [5000] });
        expect(await loadStoredSettings(fakeStorage({ pauseTime: '900000' }).storage)).toEqual({ restPattern: [300000] });
        expect(await loadStoredSettings(fakeStorage({ pauseTime: 'soon' }).storage)).toEqual({});
    });

    it('a stored rest pattern wins over the old single rest length', async () => {
        const { storage } = fakeStorage({ pauseTime: '10000', restPattern: '[20000,20000,60000]' });

        expect(await loadStoredSettings(storage)).toEqual({ restPattern: [20000, 20000, 60000] });
    });

    it('reads the patterns and the tempo mode', async () => {
        const { storage } = fakeStorage({ restPattern: '[15000,30000]', tempoMode: 'pattern', tempoPattern: '[150,110,150]' });

        expect(await loadStoredSettings(storage)).toEqual({
            restPattern: [15000, 30000],
            tempoMode: 'pattern',
            tempoPattern: [150, 110, 150],
        });
    });

    it('leaves out a stored pattern or mode that is not usable', async () => {
        const { storage } = fakeStorage({ restPattern: '[1,2', tempoMode: 'fast', tempoPattern: '[150]' });

        expect(await loadStoredSettings(storage)).toEqual({});
    });

    it('leaves out keys that were never stored', async () => {
        const { storage } = fakeStorage({ bpmRange: '3' });

        expect(await loadStoredSettings(storage)).toEqual({ bpmRange: 3 });
    });

    it('leaves out a key that cannot be read, and still reads the others', async () => {
        const { storage } = fakeStorage({ bpmRange: '3', autoSkipTime: '10000' });
        (storage.getItem as jest.Mock).mockImplementation(async (key: string) => {
            if (key === 'autoSkipTime' || key === 'pauseTime') {
                throw new Error('storage is broken');
            }
            return key === 'bpmRange' ? '3' : null;
        });

        expect(await loadStoredSettings(storage)).toEqual({ bpmRange: 3 });
    });
});

describe('storeSetting', () => {
    it('stores the value as text under the setting name', async () => {
        const { data, storage } = fakeStorage();

        await storeSetting(storage, 'autoSkipTime', 45000);

        expect(data.get('autoSkipTime')).toBe('45000');
    });

    it('stores a pattern as JSON and the tempo mode as it is', async () => {
        const { data, storage } = fakeStorage();

        await storeSetting(storage, 'restPattern', [20000, 20000, 60000]);
        await storeSetting(storage, 'tempoPattern', [150, 110]);
        await storeSetting(storage, 'tempoMode', 'pattern');

        expect(data.get('restPattern')).toBe('[20000,20000,60000]');
        expect(data.get('tempoPattern')).toBe('[150,110]');
        expect(data.get('tempoMode')).toBe('pattern');
        expect(serialiseSetting([5000])).toBe('[5000]');
    });

    it('does not store an unusable value', async () => {
        const { storage } = fakeStorage();

        await storeSetting(storage, 'autoSkipTime', NaN);
        await storeSetting(storage, 'restPattern', [5000, 5000, 5000, 5000, 5000, 5000, 5000]);
        await storeSetting(storage, 'tempoPattern', [150]);

        expect(storage.setItem).not.toHaveBeenCalled();
    });

    it('does not throw when the write fails', async () => {
        const { storage } = fakeStorage();
        (storage.setItem as jest.Mock).mockRejectedValue(new Error('disk full'));

        await expect(storeSetting(storage, 'autoSkipTime', 45000)).resolves.toBeUndefined();
    });
});
