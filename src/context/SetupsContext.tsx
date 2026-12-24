import React, { createContext, useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Alert } from 'react-native';
import AsyncStorage from '@react-native-async-storage/async-storage';
import {
    NO_SETUPS,
    SavedSetups,
    SetupSettings,
    addSetup,
    changeSetup,
    markUsed,
    parseSetups,
    removeSetup,
    serialiseSetups,
} from '../helpers/setups';

/** Where they are kept on the phone. Older versions of the app do not know it, and leave it alone. */
export const SETUPS_KEY = 'setups';

interface SetupsContextValue extends SavedSetups {
    /** failed: they are there, but could not be read. Nothing is saved over them then. */
    status: 'loading' | 'ready' | 'failed';
    reload: () => void;
    /** Saves the settings under a name. A setup that has the name gets them. */
    saveSetup: (name: string, settings: SetupSettings, playlistId: string) => void;
    updateSetup: (id: string, name: string, settings: SetupSettings) => void;
    deleteSetup: (id: string) => void;
    /** It was loaded with this playlist. */
    setupUsed: (id: string, playlistId: string) => void;
}

const noop = () => {};

export const SetupsContext = createContext<SetupsContextValue>({
    ...NO_SETUPS,
    status: 'loading',
    reload: noop,
    saveSetup: noop,
    updateSetup: noop,
    deleteSetup: noop,
    setupUsed: noop,
});

/** The saved class setups, for the screens that show and change them. */
export const SetupsContextProvider = ({ children }: { children: React.ReactNode }) => {
    const [saved, setSaved] = useState(NO_SETUPS);
    const [status, setStatus] = useState<SetupsContextValue['status']>('loading');
    // Two changes can come before a render.
    const savedRef = useRef(NO_SETUPS);
    const readyRef = useRef(false);
    // One write after the other, so that the last one is what stays.
    const writingRef = useRef<Promise<void>>(Promise.resolve());

    const read = useCallback(() => {
        AsyncStorage.getItem(SETUPS_KEY).then((raw) => {
            savedRef.current = parseSetups(raw);
            readyRef.current = true;
            setSaved(savedRef.current);
            setStatus('ready');
        }, () => setStatus('failed'));
    }, []);
    useEffect(read, [read]);
    const reload = useCallback(() => {
        setStatus('loading');
        read();
    }, [read]);

    const commands = useMemo(() => {
        const change = (make: (old: SavedSetups) => SavedSetups, matters = true) => {
            if (!readyRef.current) return;
            const next = make(savedRef.current);
            savedRef.current = next;
            setSaved(next);
            writingRef.current = writingRef.current
                .then(() => AsyncStorage.setItem(SETUPS_KEY, serialiseSetups(next)))
                .catch(() => {
                    if (matters) Alert.alert('Not saved on the phone', 'The change to your setups is lost when Tempofy closes. The phone may be full.');
                });
        };
        return {
            saveSetup: (name: string, settings: SetupSettings, playlistId: string) => change(old => addSetup(old, name, settings, playlistId)),
            updateSetup: (id: string, name: string, settings: SetupSettings) => change(old => changeSetup(old, id, name, settings)),
            deleteSetup: (id: string) => change(old => removeSetup(old, id)),
            setupUsed: (id: string, playlistId: string) => change(old => markUsed(old, id, playlistId), false),
        };
    }, []);

    const value = useMemo(() => ({ ...saved, ...commands, status, reload }), [saved, commands, status, reload]);
    return <SetupsContext.Provider value={value}>{children}</SetupsContext.Provider>;
};
