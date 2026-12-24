import React, { createContext, useEffect, useMemo, useRef, useState } from 'react';
import AsyncStorage from '@react-native-async-storage/async-storage';
import { DEFAULT_REMOTE, RemoteAction, RemoteSettings, RemoteStep, assignButton, parseRemote } from '../helpers/remote';

export const REMOTE_STORAGE_KEY = '@tempofy:remote';

interface RemoteContextValue extends RemoteSettings {
    setStep: (step: RemoteStep) => void;
    /** The button gets this action, instead of the buttons that had it. */
    assign: (action: RemoteAction, key: string) => void;
    /** The buttons as they were to begin with. */
    resetButtons: () => void;
}

const noop = () => undefined;

export const RemoteContext = createContext<RemoteContextValue>({ ...DEFAULT_REMOTE, setStep: noop, assign: noop, resetButtons: noop });

/** What the buttons of the remote do. Kept apart from the other settings, which are all about playing. */
export const RemoteContextProvider = ({ children }: { children: React.ReactNode }) => {
    const [settings, setSettings] = useState<RemoteSettings>(DEFAULT_REMOTE);
    const latestRef = useRef(settings);
    // What was changed before the stored settings came is newer than they are.
    const changedRef = useRef(false);

    useEffect(() => {
        let mounted = true;
        AsyncStorage.getItem(REMOTE_STORAGE_KEY).then((raw) => {
            if (!mounted || changedRef.current) return;
            latestRef.current = parseRemote(raw);
            setSettings(latestRef.current);
        }).catch(() => {});
        return () => {
            mounted = false;
        };
    }, []);

    const commands = useMemo(() => {
        const change = (changes: Partial<RemoteSettings>) => {
            changedRef.current = true;
            latestRef.current = { ...latestRef.current, ...changes };
            setSettings(latestRef.current);
            AsyncStorage.setItem(REMOTE_STORAGE_KEY, JSON.stringify(latestRef.current)).catch(() => {});
        };
        return {
            setStep: (step: RemoteStep) => change({ step }),
            assign: (action: RemoteAction, key: string) => change({ buttons: assignButton(latestRef.current.buttons, action, key) }),
            resetButtons: () => change({ buttons: DEFAULT_REMOTE.buttons }),
        };
    }, []);

    const value = useMemo(() => ({ ...settings, ...commands }), [settings, commands]);
    return <RemoteContext.Provider value={value}>{children}</RemoteContext.Provider>;
};
