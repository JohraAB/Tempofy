import { useEffect, useRef } from 'react';
import { RemoteKeyEvent, RemoteKeys } from '../../modules/expo-remote-keys';

type Handler = (event: RemoteKeyEvent) => void;

interface Listener {
    handler: Handler;
    /** The keys it takes; null for every key. */
    keys: readonly string[] | null;
}

let listeners: Listener[] = [];
let subscription: { remove: () => void } | null = null;

// One gets the keys. The settings of the remote ask for every key, and have
// them instead of the music while they are open.
const listening = (): Listener | undefined => listeners.find(({ keys }) => keys === null) ?? listeners[0];

const update = () => {
    const current = listening();
    if (current && !subscription) {
        subscription = RemoteKeys?.addListener('onKey', event => listening()?.handler(event)) ?? null;
    } else if (!current) {
        subscription?.remove();
        subscription = null;
    }
    RemoteKeys?.setKeys([...(current?.keys ?? [])]);
    RemoteKeys?.setLearning(current?.keys === null);
};

/** Whether this binary can hear a remote at all. */
export const canHearRemote = RemoteKeys !== null;

/** Hears the remote while `active`. `keys`: which buttons, or null for every one. */
export const useRemoteKeys = (keys: readonly string[] | null, active: boolean, handler: Handler) => {
    const handlerRef = useRef(handler);
    const listenerRef = useRef<Listener | null>(null);
    useEffect(() => {
        handlerRef.current = handler;
    });
    useEffect(() => {
        if (!active) return;
        const listener: Listener = { handler: event => handlerRef.current(event), keys: [] };
        listenerRef.current = listener;
        listeners = [...listeners, listener];
        return () => {
            listeners = listeners.filter(other => other !== listener);
            listenerRef.current = null;
            update();
        };
    }, [active]);
    useEffect(() => {
        if (!listenerRef.current) return;
        listenerRef.current.keys = keys;
        update();
    }, [keys, active]);
};
