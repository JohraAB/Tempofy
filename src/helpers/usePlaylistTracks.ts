import { useCallback, useContext, useEffect, useMemo, useRef, useState } from 'react';
import { AppContext } from '../context/SpotifyContext';
import { TempoContext } from '../context/TempoContext';
import { describeLoadFailure } from '../spotify/webApi';
import { getPlaylistTracks } from './data';
import { withSavedTempos } from './tempo';
import { sortByTempo } from './trackSelection';
import { TrackObject } from './types';

type Load =
    | { status: 'loading' }
    | { status: 'failed'; message: string }
    | { status: 'loaded'; tracks: TrackObject[] };

const NO_TRACKS: TrackObject[] = [];

/** The tracks of a playlist, slowest first, with the tempos as they are saved now. */
export const usePlaylistTracks = (playlistId: string) => {
    const { api } = useContext(AppContext);
    const { allTempos, loading: temposLoading } = useContext(TempoContext);
    const [load, setLoad] = useState<Load>({ status: 'loading' });
    const temposRef = useRef(allTempos);
    // The answer to an older request is dropped.
    const requestRef = useRef(0);

    useEffect(() => {
        temposRef.current = allTempos;
    }, [allTempos]);

    // The saved tempos are read when the list loads. A tempo that somebody
    // saves later shows on its row, but does not load or sort the list again
    // under the user.
    const reload = useCallback(async () => {
        requestRef.current += 1;
        const request = requestRef.current;
        setLoad({ status: 'loading' });
        let result: Load;
        try {
            const loadedTracks = await getPlaylistTracks(api, temposRef.current, playlistId);
            // The saved tempos can have come while the tracks were on their way.
            result = { status: 'loaded', tracks: sortByTempo(withSavedTempos(loadedTracks, temposRef.current)) };
        } catch (err) {
            result = { status: 'failed', message: describeLoadFailure(err) };
        }
        if (request === requestRef.current) setLoad(result);
    }, [api, playlistId]);

    useEffect(() => {
        reload();
        return () => {
            requestRef.current += 1;
        };
    }, [reload]);

    const loaded = load.status === 'loaded' ? load.tracks : NO_TRACKS;
    const tracks = useMemo(() => withSavedTempos(loaded, allTempos), [loaded, allTempos]);

    // Except right after the app started, when the list can be there before
    // the saved tempos are: it is sorted by them once they come.
    const [sortedWithout, setSortedWithout] = useState(temposLoading);
    if (sortedWithout && !temposLoading) {
        setSortedWithout(false);
        if (load.status === 'loaded') setLoad({ status: 'loaded', tracks: sortByTempo(tracks) });
    }

    return { status: load.status, message: load.status === 'failed' ? load.message : '', tracks, reload };
};
