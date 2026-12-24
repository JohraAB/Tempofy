import {
    LEGACY_PAUSE_TIME_KEY,
    LEGACY_TIMER_KEY,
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
import { AfterRest, TimerMode } from '../types';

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
            stored: { autoSkipTime: 45000, timerMode: 'skip', afterRest: 'sameTrack' },
        });

        expect(state.hydrated).toBe(true);
        expect(state.values).toEqual({ ...defaultSettings, autoSkipTime: 45000, timerMode: 'skip', afterRest: 'sameTrack' });
    });

    it('hydrate ignores stored values that are not usable', () => {
        const state = settingsReducer(initialSettingsState, {
            type: 'hydrate',
            stored: { outroSkipTime: -1, bpmRange: NaN, timerMode: '1' as TimerMode, afterRest: 'both' as AfterRest, restPattern: [], tempoPattern: [150] },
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
        expect(settingsReducer(hydrated, { type: 'set', key: 'timerMode', value: 1 })).toBe(hydrated);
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

    it('accepts only what the timer can do, and none of the old numbers', () => {
        for (const mode of ['off', 'skip', 'rest']) expect(isValidSetting('timerMode', mode)).toBe(true);
        for (const mode of [0, 1, 2, '1', 'pause', '']) expect(isValidSetting('timerMode', mode)).toBe(false);
        for (const after of ['nextTrack', 'sameTrack']) expect(isValidSetting('afterRest', after)).toBe(true);
        for (const after of [1, 'resume']) expect(isValidSetting('afterRest', after)).toBe(false);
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
            // What 2 did: a rest, and then the same track.
            timerMode: 'rest',
            afterRest: 'sameTrack',
            // The one rest length from before the rest pattern: that rest, every time.
            restPattern: [10000],
            bpmRange: 3,
        });
        expect((storage.getItem as jest.Mock).mock.calls.map(call => call[0]).sort())
            .toEqual([...SETTING_KEYS, LEGACY_PAUSE_TIME_KEY, LEGACY_TIMER_KEY].sort());
    });

    it.each([
        ['0', { timerMode: 'off' }],
        ['1', { timerMode: 'rest', afterRest: 'nextTrack' }],
        ['2', { timerMode: 'rest', afterRest: 'sameTrack' }],
        ['7', {}],
        ['0.5', {}],
        ['skip', {}],
        ['', {}],
    ])('the old timer %j goes on doing what it did', async (old, expected) => {
        const { data, storage } = fakeStorage({ autoSkipMode: old });
        expect(await loadStoredSettings(storage)).toEqual(expected);
        // Read again and again it gives the same, and nothing is written.
        expect(await loadStoredSettings(storage)).toEqual(expected);
        expect(storage.setItem).not.toHaveBeenCalled();
        expect(data.get('autoSkipMode')).toBe(old);
    });

    it.each(['0', '1', '2'])('the old timer %j changes nothing that is stored in the new form', async (old) => {
        for (const timerMode of ['off', 'skip', 'rest'] as const) {
            for (const afterRest of ['nextTrack', 'sameTrack'] as const) {
                const { storage } = fakeStorage({ autoSkipMode: old, timerMode, afterRest });
                expect(await loadStoredSettings(storage)).toEqual({ timerMode, afterRest });
            }
        }
    });

    it('a choice made since the update keeps the other half of the old timer', async () => {
        const { storage } = fakeStorage({ autoSkipMode: '2' });
        await storeSetting(storage, 'timerMode', 'skip');
        expect(await loadStoredSettings(storage)).toEqual({ timerMode: 'skip', afterRest: 'sameTrack' });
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

    it.each([['true', { softTransitions: true }], ['false', { softTransitions: false }], ['1', {}]])('reads on and off: %s', async (raw, expected) => {
        const { storage } = fakeStorage({ softTransitions: raw });

        expect(await loadStoredSettings(storage)).toEqual(expected);
    });

    it.each([['both', { signalMode: 'both' }], ['loud', {}]])('reads the signal: %s', async (raw, expected) => {
        const { storage } = fakeStorage({ signalMode: raw });

        expect(await loadStoredSettings(storage)).toEqual(expected);
        expect(defaultSettings.signalMode).toBe('off');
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
        expect(serialiseSetting(false)).toBe('false');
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
