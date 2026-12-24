import React, { createContext, useEffect, useMemo, useReducer, useRef } from 'react';
import AsyncStorage from '@react-native-async-storage/async-storage';
import { AfterRest, SignalMode, TimerMode } from '../helpers/types';
import { DanceId } from '../helpers/dances';
import {
    Settings,
    SettingKey,
    TempoChoice,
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
    setTempoMode: (value: TempoChoice) => void,
    /** The tempo of each step, in BPM: 2 to 6 steps. */
    setTempoPattern: (value: number[]) => void,
    setSoftTransitions: (value: boolean) => void,
    setSignalMode: (value: SignalMode) => void,
    setDance: (value: DanceId) => void,
    /** The slowest bars a minute of the dance. */
    setDanceBars: (value: number) => void,
    setDanceHalfDouble: (value: boolean) => void,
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
    setSoftTransitions: noop,
    setSignalMode: noop,
    setDance: noop,
    setDanceBars: noop,
    setDanceHalfDouble: noop,
}

export const SettingsContext = createContext<SettingsContextValue>(defaults);

export const SettingsContextProvider = (props: Props) => {
    const [state, dispatch] = useReducer(settingsReducer, initialSettingsState);

    const isTimerChosen = useRef(false);

    useEffect(() => {
        let mounted = true;
        Promise.all([isFirstStart(AsyncStorage, storageAge), loadStoredSettings(AsyncStorage)]).then(([isNew, stored]) => {
            if (isNew && stored.timerMode === undefined) {
                stored.timerMode = NEW_USER_TIMER;
                if (!isTimerChosen.current) {
                    // Stored as a choice: the next start is not the first one,
                    // and must not take this user for an old one.
                    storeSetting(AsyncStorage, 'timerMode', NEW_USER_TIMER);
                }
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
            if (key === 'timerMode') {
                isTimerChosen.current = true;
            }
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
            setSoftTransitions: setter('softTransitions'),
            setSignalMode: setter('signalMode'),
            setDance: setter('dance'),
            setDanceBars: setter('danceBars'),
            setDanceHalfDouble: setter('danceHalfDouble'),
        };
    }, []);

    const value = useMemo(() => ({ ...state.values, ...setters }), [state.values, setters]);

    return (
        <SettingsContext.Provider value={value}>
            {props.children}
        </SettingsContext.Provider>
    );
};
