import React, { useContext } from 'react';
import { act, renderHook, waitFor } from '@testing-library/react-native';
import AsyncStorage from '@react-native-async-storage/async-storage';
import { SettingsContext, SettingsContextProvider } from '../SettingsContext';
import { defaultSettings } from '../../helpers/settings';

jest.mock('@react-native-async-storage/async-storage', () =>
    jest.requireActual('@react-native-async-storage/async-storage/jest/async-storage-mock'),
);

// Every setting, the single rest length from before the rest
// pattern, and the timer from before Auto-skip without a rest.
const STORED_KEYS = 11;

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
    });

    it('gives the defaults when nothing is stored', async () => {
        const { result } = await setup();

        await waitFor(() => expect(AsyncStorage.getItem).toHaveBeenCalledTimes(STORED_KEYS));
        expect(result.current.introSkipTime).toBe(defaultSettings.introSkipTime);
        expect(result.current).toMatchObject({ timerMode: 'rest', afterRest: 'nextTrack' });
        expect(result.current.bpmRange).toBe(defaultSettings.bpmRange);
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

    it('a setter changes the value and stores it under the same key', async () => {
        const { result } = await setup();
        await waitFor(() => expect(AsyncStorage.getItem).toHaveBeenCalledTimes(STORED_KEYS));

        await act(async () => {
            result.current.setRestPattern([20000, 20000, 60000]);
            result.current.setTempoMode('pattern');
            result.current.setTempoPattern([150, 110, 150]);
            result.current.setTimerMode('skip');
            result.current.setAfterRest('sameTrack');
        });

        expect(result.current.restPattern).toEqual([20000, 20000, 60000]);
        expect(result.current.tempoMode).toBe('pattern');
        expect(result.current.tempoPattern).toEqual([150, 110, 150]);
        expect(result.current).toMatchObject({ timerMode: 'skip', afterRest: 'sameTrack' });
        expect(await AsyncStorage.getItem('restPattern')).toBe('[20000,20000,60000]');
        expect(await AsyncStorage.getItem('tempoMode')).toBe('pattern');
        expect(await AsyncStorage.getItem('tempoPattern')).toBe('[150,110,150]');
        expect(await AsyncStorage.getItem('timerMode')).toBe('skip');
        expect(await AsyncStorage.getItem('afterRest')).toBe('sameTrack');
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
            result.current.setTempoPattern([150]);
        });

        expect(result.current.bpmRange).toBe(defaultSettings.bpmRange);
        expect(result.current.restPattern).toEqual(defaultSettings.restPattern);
        expect(result.current.tempoPattern).toEqual(defaultSettings.tempoPattern);
        expect(AsyncStorage.setItem).not.toHaveBeenCalled();
    });
});
