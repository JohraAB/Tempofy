import React, { createContext, useEffect, useMemo, useReducer } from 'react';
import AsyncStorage from '@react-native-async-storage/async-storage';
import { AfterRest, TimerMode } from '../helpers/types';
import { TempoMode } from '../engine/patterns';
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
    setTimerMode: (value: TimerMode) => void,
    setAfterRest: (value: AfterRest) => void,
    /** The rests, in ms, in the order they are taken: 1 to 6 of them, each 5 to 300 s in steps of 5. */
    setRestPattern: (value: number[]) => void,
    setBpmRange: (value: number) => void,
    setTempoMode: (value: TempoMode) => void,
    /** The tempo of each step, in BPM: 2 to 6 steps. */
    setTempoPattern: (value: number[]) => void,
}

type SettingsContextValue = Settings & SettingsSetters;

const noop = () => {};

const defaults: SettingsContextValue = {
    ...defaultSettings,
    setIntroSkipTime: noop,
    setOutroSkipTime: noop,
    setAutoSkipTime: noop,
    setTimerMode: noop,
    setAfterRest: noop,
    setRestPattern: noop,
    setBpmRange: noop,
    setTempoMode: noop,
    setTempoPattern: noop,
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
        const setter = <K extends SettingKey>(key: K) => (value: Settings[K]) => {
            dispatch({ type: 'set', key, value });
            storeSetting(AsyncStorage, key, value);
        };
        return {
            setIntroSkipTime: setter('introSkipTime'),
            setOutroSkipTime: setter('outroSkipTime'),
            setAutoSkipTime: setter('autoSkipTime'),
            setTimerMode: setter('timerMode'),
            setAfterRest: setter('afterRest'),
            setRestPattern: setter('restPattern'),
            setBpmRange: setter('bpmRange'),
            setTempoMode: setter('tempoMode'),
            setTempoPattern: setter('tempoPattern'),
        };
    }, []);

    const value = useMemo(() => ({ ...state.values, ...setters }), [state.values, setters]);

    return (
        <SettingsContext.Provider value={value}>
            {props.children}
        </SettingsContext.Provider>
    );
};
