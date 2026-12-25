import { useContext, useEffect, useState } from 'react';
import { NowPlayingContext } from '../../context/NowPlayingContext';

/** Waking Spotify takes a few seconds. After this the button can be pressed again. */
const GIVE_UP_MS = 15000;

/** Tries the track that could not be played again, and says while that is going on. */
export const useRetry = () => {
    const { error, retry, reconnecting } = useContext(NowPlayingContext);
    // The failure it is trying to undo: a new failure is a new object.
    const [trying, setTrying] = useState<typeof error>(null);
    useEffect(() => {
        if (!trying) return;
        const timer = setTimeout(() => setTrying(null), GIVE_UP_MS);
        return () => clearTimeout(timer);
    }, [trying]);
    return {
        retrying: reconnecting || (trying !== null && trying === error),
        retry: () => {
            setTrying(error);
            retry();
        },
    };
};
