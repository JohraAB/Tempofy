import React, {useEffect, useState, createContext} from 'react';
import { TempoMap } from '../helpers/types';
import { getDatabase, ref, onValue } from '@react-native-firebase/database';

type Props = {
  children: React.ReactNode;
}

interface TempoContextValue {
    allTempos: TempoMap;
    loading: boolean,
    // Why the tempo data could not be loaded, when it could not. The app works
    // without it: tempos then come from Spotify, or are unknown.
    loadError?: string,
    selectedTempo: number | null,
    setSelectedTempo: (tempo: number | null) => void
}

const defaultValue: TempoContextValue = {
    allTempos: {},
    loading: true,
    selectedTempo: null,
    setSelectedTempo: () => { }
}

export const TempoContext = createContext(defaultValue);

/** The tempo data in a snapshot value. An empty database gives null, which is no tempos. */
export const toTempoMap = (data: unknown): TempoMap => (
    typeof data === 'object' && data !== null && !Array.isArray(data) ? data as TempoMap : {}
);

export const TempoContextProvider = (props: Props) => {
    const [allTempos, setAllTempos] = useState<TempoMap>({});
    const [loading, setLoading] = useState(true);
    const [loadError, setLoadError] = useState<string | undefined>(undefined);
    const [selectedTempo, setSelectedTempo] = useState<number | null>(null);

    useEffect(() => {
        const onFailed = (err: unknown) => {
            console.log('tempo data failed to load', err);
            setLoadError(err instanceof Error ? err.message : String(err));
            setLoading(false);
        };
        try {
            const tempoRef = ref(getDatabase(), 'tempo');
            return onValue(tempoRef, snapshot => {
                setAllTempos(toTempoMap(snapshot.val()));
                setLoadError(undefined);
                setLoading(false);
            }, onFailed);
        } catch (err) {
            onFailed(err);
        }
    },[]);

    return (
        <TempoContext.Provider
            value={{
                allTempos,
                loading,
                loadError,
                selectedTempo,
                setSelectedTempo
            }}
        >
            {props.children}
        </TempoContext.Provider>

    );
};
