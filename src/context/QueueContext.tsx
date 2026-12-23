import { createContext } from 'react';
import { TrackObject } from '../helpers/types';

// What is playing and what comes after it. The queue lives in the playback
// engine (src/engine); NowPlayingContextProvider fills this context from it.

interface QueueContextValue {
    /** What plays after the current track, in order. */
    queue: TrackObject[];
    canSkipNext: boolean;
    canSkipPrevious: boolean;
    currentTrack: TrackObject | undefined;
}

const defaultValue: QueueContextValue = {
    queue: [],
    canSkipNext: false,
    canSkipPrevious: false,
    currentTrack: undefined,
};

export const QueueContext = createContext(defaultValue);
