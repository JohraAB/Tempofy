import React, { useContext } from 'react';
import { act, renderHook, waitFor } from '@testing-library/react-native';
import AsyncStorage from '@react-native-async-storage/async-storage';
import { SettingsContext, SettingsContextProvider } from '../SettingsContext';
import { defaultSettings } from '../../helpers/settings';
import { AutoSkipMode } from '../../helpers/types';

jest.mock('@react-native-async-storage/async-storage', () =>
    jest.requireActual('@react-native-async-storage/async-storage/jest/async-storage-mock'),
);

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

        await waitFor(() => expect(AsyncStorage.getItem).toHaveBeenCalledTimes(6));
        expect(result.current.introSkipTime).toBe(defaultSettings.introSkipTime);
        expect(result.current.autoSkipMode).toBe(AutoSkipMode.Skip);
        expect(result.current.bpmRange).toBe(defaultSettings.bpmRange);
    });

    it('picks up the values an existing user has stored', async () => {
        await AsyncStorage.setItem('autoSkipTime', '45000');
        await AsyncStorage.setItem('autoSkipMode', '2');
        await AsyncStorage.setItem('bpmRange', '3');

        const { result } = await setup();

        await waitFor(() => expect(result.current.autoSkipTime).toBe(45000));
        expect(result.current.autoSkipMode).toBe(AutoSkipMode.Pause);
        expect(result.current.bpmRange).toBe(3);
        expect(result.current.pauseTime).toBe(defaultSettings.pauseTime);
    });

    it('a setter changes the value and stores it under the same key', async () => {
        const { result } = await setup();
        await waitFor(() => expect(AsyncStorage.getItem).toHaveBeenCalledTimes(6));

        await act(async () => {
            result.current.setPauseTime(12000);
            result.current.setAutoSkipMode(AutoSkipMode.Off);
        });

        expect(result.current.pauseTime).toBe(12000);
        expect(result.current.autoSkipMode).toBe(AutoSkipMode.Off);
        expect(await AsyncStorage.getItem('pauseTime')).toBe('12000');
        expect(await AsyncStorage.getItem('autoSkipMode')).toBe('0');
    });

    it('a setter ignores a value that is not usable', async () => {
        const { result } = await setup();
        await waitFor(() => expect(AsyncStorage.getItem).toHaveBeenCalledTimes(6));

        await act(async () => {
            result.current.setPauseTime(NaN);
        });

        expect(result.current.pauseTime).toBe(defaultSettings.pauseTime);
        expect(AsyncStorage.setItem).not.toHaveBeenCalled();
    });
});
