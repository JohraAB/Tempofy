import { useCallback, useContext, useEffect, useMemo, useRef, useState } from 'react';
import { AppContext } from '../context/SpotifyContext';
import { TempoContext } from '../context/TempoContext';
import { describeLoadFailure } from '../spotify/webApi';
import { getPlaylistTracks } from './data';
import { withSavedTempos } from './tempo';
import { TrackObject } from './types';

type Load =
    | { status: 'loading' }
    | { status: 'failed'; message: string }
    | { status: 'loaded'; tracks: TrackObject[] };

const NO_TRACKS: TrackObject[] = [];

/** The tracks of a playlist, in its own order, with the tempos as they are saved now. */
export const usePlaylistTracks = (playlistId: string) => {
    const { api } = useContext(AppContext);
    const { allTempos } = useContext(TempoContext);
    const [load, setLoad] = useState<Load>({ status: 'loading' });
    const temposRef = useRef(allTempos);
    // The answer to an older request is dropped.
    const requestRef = useRef(0);

    useEffect(() => {
        temposRef.current = allTempos;
    }, [allTempos]);

    // A tempo that is saved later shows on its row, but does not load the list
    // again under the user.
    const reload = useCallback(async () => {
        requestRef.current += 1;
        const request = requestRef.current;
        setLoad({ status: 'loading' });
        let result: Load;
        try {
            result = { status: 'loaded', tracks: await getPlaylistTracks(api, temposRef.current, playlistId) };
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

    return { status: load.status, message: load.status === 'failed' ? load.message : '', tracks, reload };
};
