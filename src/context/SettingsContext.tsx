import React, { createContext, useEffect, useMemo, useReducer } from 'react';
import AsyncStorage from '@react-native-async-storage/async-storage';
import { AutoSkipMode } from '../helpers/types';
import {
    Settings,
    SettingKey,
    defaultSettings,
    initialSettingsState,
    loadStoredSettings,
    settingsReducer,
    storeSetting,
} from '../helpers/settings';

type Props = {
  children: React.ReactNode;
}

interface SettingsSetters {
    setIntroSkipTime: (value: number) => void,
    setOutroSkipTime: (value: number) => void,
    setAutoSkipTime: (value: number) => void,
    setAutoSkipMode: (value: AutoSkipMode) => void,
    setPauseTime: (value: number) => void,
    setBpmRange: (value: number) => void,
}

type SettingsContextValue = Settings & SettingsSetters;

const noop = () => {};

const defaults: SettingsContextValue = {
    ...defaultSettings,
    setIntroSkipTime: noop,
    setOutroSkipTime: noop,
    setAutoSkipTime: noop,
    setAutoSkipMode: noop,
    setPauseTime: noop,
    setBpmRange: noop,
}

export const SettingsContext = createContext<SettingsContextValue>(defaults);

export const SettingsContextProvider = (props: Props) => {
    const [state, dispatch] = useReducer(settingsReducer, initialSettingsState);

    useEffect(() => {
        let mounted = true;
        loadStoredSettings(AsyncStorage).then((stored) => {
            if (mounted) {
                dispatch({ type: 'hydrate', stored });
            }
        });
        return () => {
            mounted = false;
        };
    }, []);

    const setters = useMemo<SettingsSetters>(() => {
        // The reducer and the store apply the same check, so a value the
        // reducer refuses is not written either.
        const setter = (key: SettingKey) => (value: number) => {
            dispatch({ type: 'set', key, value });
            storeSetting(AsyncStorage, key, value);
        };
        return {
            setIntroSkipTime: setter('introSkipTime'),
            setOutroSkipTime: setter('outroSkipTime'),
            setAutoSkipTime: setter('autoSkipTime'),
            setAutoSkipMode: setter('autoSkipMode'),
            setPauseTime: setter('pauseTime'),
            setBpmRange: setter('bpmRange'),
        };
    }, []);

    const value = useMemo(() => ({ ...state.values, ...setters }), [state.values, setters]);

    return (
        <SettingsContext.Provider value={value}>
            {props.children}
        </SettingsContext.Provider>
    );
};
