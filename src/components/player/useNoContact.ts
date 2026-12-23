import { useEffect, useState } from 'react';
import { AppState } from 'react-native';

/** Coming back to the app, the connection takes a moment. */
const NO_CONTACT_MS = 3000;

/** Whether the Spotify app has not been there for a while, with this app in front. */
export const useNoContact = (away: boolean): boolean => {
    const [lasting, setLasting] = useState(false);
    useEffect(() => {
        if (!away) return;
        let timer = setTimeout(() => setLasting(true), NO_CONTACT_MS);
        const subscription = AppState.addEventListener('change', (state) => {
            if (state !== 'active') return;
            clearTimeout(timer);
            setLasting(false);
            timer = setTimeout(() => setLasting(true), NO_CONTACT_MS);
        });
        return () => {
            clearTimeout(timer);
            subscription.remove();
            setLasting(false);
        };
    }, [away]);
    return away && lasting;
};
