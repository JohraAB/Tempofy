import React, { useContext } from 'react';
import { act, renderHook, waitFor } from '@testing-library/react-native';
import AsyncStorage from '@react-native-async-storage/async-storage';
import { stepsFromTempos } from '../../engine/patterns';
import { SettingsContext, SettingsContextProvider } from '../SettingsContext';
import { NEW_USER_PATTERN, defaultSettings } from '../../helpers/settings';
import { storageAge } from '../../helpers/storageAge';

jest.mock('@react-native-async-storage/async-storage', () =>
    jest.requireActual('@react-native-async-storage/async-storage/jest/async-storage-mock'),
);

jest.mock('../../helpers/storageAge', () => ({ storageAge: jest.fn() }));

const mockedAge = jest.mocked(storageAge);
const DAY = 24 * 60 * 60 * 1000;

// Every setting, the single rest length from before the rest
// pattern, the timer from before Auto-skip without a rest, and the tempo
// pattern from before there were steps.
const STORED_KEYS = 14;

const setup = async () => {
    const wrapper = ({ children }: { children: React.ReactNode }) => (
        <SettingsContextProvider>{children}</SettingsContextProvider>
    );
    return renderHook(() => useContext(SettingsContext), { wrapper });
};

describe('SettingsContext', () => {
    beforeEach(async () => {
        await AsyncStorage.clear();
        jest.clearAllMocks();
        // The app has been here before.
        mockedAge.mockReturnValue(300 * DAY);
    });

    it('gives the defaults when nothing is stored', async () => {
        const { result } = await setup();

        await waitFor(() => expect(AsyncStorage.getItem).toHaveBeenCalledTimes(STORED_KEYS));
        expect(result.current.introSkipTime).toBe(defaultSettings.introSkipTime);
        expect(result.current).toMatchObject({ timerMode: 'rest', afterRest: 'nextTrack' });
        expect(result.current.bpmRange).toBe(defaultSettings.bpmRange);
    });

    describe('what the timer does when nobody chose it', () => {
        const loaded = () => waitFor(() => expect(AsyncStorage.getAllKeys).toHaveBeenCalled())
            .then(() => act(async () => { await new Promise(resolve => setTimeout(resolve, 5)); }));

        it('is off for somebody who starts the app for the first time, and stays so', async () => {
            mockedAge.mockReturnValue(120);
            const first = await setup();
            await waitFor(() => expect(first.result.current.timerMode).toBe('off'));
            expect(first.result.current).toMatchObject({ ...defaultSettings, timerMode: 'off', patternSteps: NEW_USER_PATTERN });
            expect(await AsyncStorage.getItem('timerMode')).toBe('off');
            await first.unmount();

            // They have signed in since, and it is a day later.
            await AsyncStorage.setItem('@spotify:refreshToken', 'token');
            mockedAge.mockReturnValue(DAY);
            const second = await setup();
            await waitFor(() => expect(second.result.current.timerMode).toBe('off'));
        });

        it.each([
            ['introSkipTime', '10000'],
            ['outroSkipTime', '10000'],
            ['autoSkipTime', '45000'],
            ['afterRest', 'nextTrack'],
            ['restPattern', '[20000]'],
            ['bpmRange', '3'],
            ['tempoMode', 'single'],
            ['tempoPattern', '[150,110]'],
            ['autoSkipMode', 'not a number'],
            ['timerMode', 'not a mode'],
            ['pauseTime', '20000'],
            ['fadeTime', '0'],
            ['waitDuringPause', '1'],
            ['accessToken', 'token'],
            ['@spotify:refreshToken', 'token'],
            ['@spotify:switchAccount', '1'],
            ['@tempofy:pinned-playlists:somebody', '[]'],
        ])('stays what it was for somebody who has %s stored', async (key, value) => {
            await AsyncStorage.setItem(key, value);
            // Also when the age of the storage says nothing.
            for (const age of [120, 300 * DAY, null]) {
                mockedAge.mockReturnValue(age);
                jest.mocked(AsyncStorage.setItem).mockClear();
                const { result, unmount } = await setup();
                await loaded();
                expect(result.current).toMatchObject({ timerMode: 'rest', afterRest: 'nextTrack' });
                expect(AsyncStorage.setItem).not.toHaveBeenCalled();
                await unmount();
            }
        });

        it.each([
            ['0', { timerMode: 'off' }],
            ['1', { timerMode: 'rest', afterRest: 'nextTrack' }],
            ['2', { timerMode: 'rest', afterRest: 'sameTrack' }],
        ])('stays what the old number %s did', async (value, expected) => {
            await AsyncStorage.setItem('autoSkipMode', value);
            mockedAge.mockReturnValue(120);
            const { result } = await setup();
            await loaded();
            expect(result.current).toMatchObject(expected);
        });

        it.each([
            ['the app was used before, and stored nothing', 300 * DAY],
            ['it was started a few minutes ago already', 5 * 60 * 1000],
            ['the clock has been set back since', -DAY],
            ['it cannot be told', null],
        ])('stays what it was when %s', async (_why, age) => {
            mockedAge.mockReturnValue(age);
            const { result } = await setup();
            await loaded();
            expect(result.current).toMatchObject({ timerMode: 'rest', afterRest: 'nextTrack' });
            expect(AsyncStorage.setItem).not.toHaveBeenCalled();
        });

        it('stays what it was when the storage cannot be read', async () => {
            mockedAge.mockReturnValue(120);
            jest.mocked(AsyncStorage.getAllKeys).mockRejectedValueOnce(new Error('No'));
            const { result } = await setup();
            await loaded();
            expect(result.current.timerMode).toBe('rest');
            expect(AsyncStorage.setItem).not.toHaveBeenCalled();
        });

        it('is off for a new user also when that cannot be stored', async () => {
            mockedAge.mockReturnValue(120);
            jest.mocked(AsyncStorage.setItem).mockRejectedValueOnce(new Error('Full'));
            const { result } = await setup();
            await waitFor(() => expect(result.current.timerMode).toBe('off'));
        });

        it('is Auto-rest when a new user chose that before the settings had loaded, though it was shown already', async () => {
            mockedAge.mockReturnValue(120);
            let release = () => {};
            const gate = new Promise<void>((resolve) => { release = resolve; });
            jest.mocked(AsyncStorage.getAllKeys).mockImplementationOnce(async () => {
                await gate;
                return [];
            });
            const { result } = await setup();
            await act(async () => result.current.setTimerMode('rest'));
            release();
            await loaded();
            expect(result.current.timerMode).toBe('rest');
            expect(await AsyncStorage.getItem('timerMode')).toBe('rest');
        });

        it('is what a new user chose before the settings had loaded', async () => {
            mockedAge.mockReturnValue(120);
            const { result } = await setup();
            await act(async () => {
                result.current.setTimerMode('skip');
            });
            await loaded();
            expect(result.current.timerMode).toBe('skip');
            expect(await AsyncStorage.getItem('timerMode')).toBe('skip');
        });
    });

    describe('the pattern when nobody chose one', () => {
        const loaded = () => waitFor(() => expect(AsyncStorage.getAllKeys).toHaveBeenCalled())
            .then(() => act(async () => { await new Promise(resolve => setTimeout(resolve, 5)); }));

        it('is 85, 105 for somebody who starts the app for the first time, and stays so', async () => {
            mockedAge.mockReturnValue(120);
            const first = await setup();
            await loaded();
            expect(first.result.current.patternSteps).toEqual(stepsFromTempos([85, 105]));
            // A new user is on one tempo all the same.
            expect(first.result.current.tempoMode).toBe('single');
            await first.unmount();

            mockedAge.mockReturnValue(DAY);
            const second = await setup();
            await loaded();
            expect(second.result.current.patternSteps).toEqual(stepsFromTempos([85, 105]));
        });

        it.each([
            ['plays by it, and never changed it', { tempoMode: 'pattern' }, [150, 110]],
            ['has never used a pattern', { bpmRange: '5' }, [150, 110]],
            ['stored nothing at all', {}, [150, 110]],
            ['has one from 5.0', { tempoMode: 'pattern', tempoPattern: '[140,100]' }, [140, 100]],
        ])('stays what it was for somebody with the app who %s', async (_who, stored, tempos) => {
            await Promise.all(Object.entries(stored).map(([key, value]) => AsyncStorage.setItem(key, value)));
            jest.mocked(AsyncStorage.setItem).mockClear();
            const { result } = await setup();
            await loaded();
            expect(result.current.patternSteps).toEqual(stepsFromTempos(tempos));
            expect(AsyncStorage.setItem).not.toHaveBeenCalled();
        });

        it('is what a new user chose before the settings had loaded', async () => {
            mockedAge.mockReturnValue(120);
            const { result } = await setup();
            await act(async () => result.current.setPatternSteps(stepsFromTempos([95, 100])));
            await loaded();
            expect(result.current.patternSteps).toEqual(stepsFromTempos([95, 100]));
            expect(JSON.parse(await AsyncStorage.getItem('patternSteps') ?? 'null')).toEqual(stepsFromTempos([95, 100]));
        });
    });

    it('picks up the values an existing user has stored', async () => {
        await AsyncStorage.setItem('autoSkipTime', '45000');
        await AsyncStorage.setItem('autoSkipMode', '2');
        await AsyncStorage.setItem('bpmRange', '3');
        // The single rest length from before the rest pattern.
        await AsyncStorage.setItem('pauseTime', '20000');

        const { result } = await setup();

        await waitFor(() => expect(result.current.autoSkipTime).toBe(45000));
        expect(result.current).toMatchObject({ timerMode: 'rest', afterRest: 'sameTrack' });
        expect(result.current.bpmRange).toBe(3);
        expect(result.current.restPattern).toEqual([20000]);
        expect(result.current.tempoMode).toBe('single');
    });

    it('keeps what 5.0 stored, and gives what came after it its default', async () => {
        const stored = {
            introSkipTime: '10000', outroSkipTime: '0', autoSkipTime: '75000', timerMode: 'skip', afterRest: 'sameTrack',
            restPattern: '[20000,60000]', bpmRange: '8', tempoMode: 'pattern', tempoPattern: '[150,110,130]',
        };
        await Promise.all(Object.entries(stored).map(([key, value]) => AsyncStorage.setItem(key, value)));

        const { result } = await setup();

        await waitFor(() => expect(result.current.autoSkipTime).toBe(75000));
        expect(result.current).toMatchObject({
            introSkipTime: 10000, outroSkipTime: 0, timerMode: 'skip', afterRest: 'sameTrack',
            restPattern: [20000, 60000], bpmRange: 8, tempoMode: 'pattern', patternSteps: stepsFromTempos([150, 110, 130]),
            softTransitions: true, signalMode: 'off',
        });
    });

    it('is on one tempo for somebody who had a dance in 5.0, with every other setting as it was', async () => {
        const stored = {
            introSkipTime: '10000', outroSkipTime: '0', autoSkipTime: '75000', timerMode: 'skip', afterRest: 'sameTrack',
            restPattern: '[20000,60000]', bpmRange: '8', tempoPattern: '[150,110,130]', softTransitions: 'false', signalMode: 'both',
            tempoMode: 'dance', dance: 'jive', danceBars: '40', danceHalfDouble: 'true',
        };
        await Promise.all(Object.entries(stored).map(([key, value]) => AsyncStorage.setItem(key, value)));

        const { result } = await setup();

        await waitFor(() => expect(result.current.autoSkipTime).toBe(75000));
        const values = Object.fromEntries(Object.entries(result.current).filter(([, value]) => typeof value !== 'function'));
        expect(values).toEqual({
            introSkipTime: 10000, outroSkipTime: 0, autoSkipTime: 75000, timerMode: 'skip', afterRest: 'sameTrack',
            restPattern: [20000, 60000], bpmRange: 8, patternSteps: stepsFromTempos([150, 110, 130]), softTransitions: false, signalMode: 'both',
            tempoMode: 'single',
        });
    });

    it('a setter changes the value and stores it under the same key', async () => {
        const { result } = await setup();
        await waitFor(() => expect(AsyncStorage.getItem).toHaveBeenCalledTimes(STORED_KEYS));

        await act(async () => {
            result.current.setRestPattern([20000, 20000, 60000]);
            result.current.setTempoMode('pattern');
            result.current.setPatternSteps([{ count: 2, tempo: 150, tag: 'easy' }, { count: 1, tempo: null, tag: null }]);
            result.current.setTimerMode('skip');
            result.current.setAfterRest('sameTrack');
            result.current.setSoftTransitions(false);
        });

        expect(result.current.restPattern).toEqual([20000, 20000, 60000]);
        expect(result.current.tempoMode).toBe('pattern');
        expect(result.current.patternSteps).toEqual([{ count: 2, tempo: 150, tag: 'easy' }, { count: 1, tempo: null, tag: null }]);
        expect(result.current).toMatchObject({ timerMode: 'skip', afterRest: 'sameTrack' });
        expect(await AsyncStorage.getItem('restPattern')).toBe('[20000,20000,60000]');
        expect(await AsyncStorage.getItem('tempoMode')).toBe('pattern');
        expect(await AsyncStorage.getItem('patternSteps')).toBe('[{"count":2,"tempo":150,"tag":"easy"},{"count":1,"tempo":null,"tag":null}]');
        // Version 5.0 still finds its own.
        expect(AsyncStorage.setItem).not.toHaveBeenCalledWith('tempoPattern', expect.anything());
        expect(await AsyncStorage.getItem('timerMode')).toBe('skip');
        expect(await AsyncStorage.getItem('afterRest')).toBe('sameTrack');
        expect(result.current.softTransitions).toBe(false);
        expect(await AsyncStorage.getItem('softTransitions')).toBe('false');
        // The key of the old numbers is left alone.
        expect(await AsyncStorage.getItem('autoSkipMode')).toBeNull();
    });

    it('keeps what is chosen after the old timer was read, also the next time the app starts', async () => {
        // From when 1 was "Auto-skip" and rested before the next track.
        await AsyncStorage.setItem('autoSkipMode', '1');
        const first = await setup();
        await waitFor(() => expect(AsyncStorage.getItem).toHaveBeenCalledTimes(STORED_KEYS));
        expect(first.result.current).toMatchObject({ timerMode: 'rest', afterRest: 'nextTrack' });
        await act(async () => {
            first.result.current.setTimerMode('skip');
        });
        await first.unmount();

        const { result } = await setup();
        await waitFor(() => expect(AsyncStorage.getItem).toHaveBeenCalledTimes(2 * STORED_KEYS));
        await waitFor(() => expect(result.current).toMatchObject({ timerMode: 'skip', afterRest: 'nextTrack' }));
    });

    it('a setter ignores a value that is not usable', async () => {
        const { result } = await setup();
        await waitFor(() => expect(AsyncStorage.getItem).toHaveBeenCalledTimes(STORED_KEYS));

        await act(async () => {
            result.current.setBpmRange(NaN);
            result.current.setRestPattern([3000]);
            result.current.setPatternSteps([]);
        });

        expect(result.current.bpmRange).toBe(defaultSettings.bpmRange);
        expect(result.current.restPattern).toEqual(defaultSettings.restPattern);
        expect(result.current.patternSteps).toEqual(defaultSettings.patternSteps);
        expect(AsyncStorage.setItem).not.toHaveBeenCalled();
    });
});
