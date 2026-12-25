import React, { createContext, useEffect, useMemo, useReducer, useRef } from 'react';
import AsyncStorage from '@react-native-async-storage/async-storage';
import { AfterRest, SignalMode, TimerMode } from '../helpers/types';
import { PatternStep, TempoMode } from '../engine/patterns';
import {
    Settings,
    SettingKey,
    NEW_USER_PATTERN,
    NEW_USER_TIMER,
    defaultSettings,
    initialSettingsState,
    isFirstStart,
    loadStoredSettings,
    settingsReducer,
    storeSetting,
} from '../helpers/settings';
import { storageAge } from '../helpers/storageAge';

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
    /** 1 to 6 steps. */
    setPatternSteps: (value: PatternStep[]) => void,
    setSoftTransitions: (value: boolean) => void,
    setSignalMode: (value: SignalMode) => void,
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
    setPatternSteps: noop,
    setSoftTransitions: noop,
    setSignalMode: noop,
}

export const SettingsContext = createContext<SettingsContextValue>(defaults);

export const SettingsContextProvider = (props: Props) => {
    const [state, dispatch] = useReducer(settingsReducer, initialSettingsState);

    /** What was chosen here, also before the stored settings came. */
    const chosen = useRef(new Set<SettingKey>());

    useEffect(() => {
        let mounted = true;
        Promise.all([isFirstStart(AsyncStorage, storageAge), loadStoredSettings(AsyncStorage)]).then(([isNew, stored]) => {
            const startWith = <K extends SettingKey>(key: K, value: Settings[K]) => {
                if (stored[key] !== undefined) return;
                stored[key] = value;
                if (!chosen.current.has(key)) {
                    // Stored as a choice: the next start is not the first one,
                    // and must not take this user for an old one.
                    storeSetting(AsyncStorage, key, value);
                }
            };
            if (isNew) {
                startWith('timerMode', NEW_USER_TIMER);
                startWith('patternSteps', [...NEW_USER_PATTERN]);
            }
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
            chosen.current.add(key);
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
            setPatternSteps: setter('patternSteps'),
            setSoftTransitions: setter('softTransitions'),
            setSignalMode: setter('signalMode'),
        };
    }, []);

    const value = useMemo(() => ({ ...state.values, ...setters }), [state.values, setters]);

    return (
        <SettingsContext.Provider value={value}>
            {props.children}
        </SettingsContext.Provider>
    );
};
