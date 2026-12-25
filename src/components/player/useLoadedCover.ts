import { useContext, useEffect, useState } from 'react';
import { AppContext } from '../../context/SpotifyContext';
import { CoverImage } from '../../helpers/types';

const NONE: readonly CoverImage[] = [];

/**
 * The cover of a track that Spotify plays by itself. It is not in one of the
 * loaded playlists, so the Spotify app is asked for it. Empty until it is there.
 */
export const useLoadedCover = (imageIdentifier: string | undefined): readonly CoverImage[] => {
    const { loadCover, remoteConnected } = useContext(AppContext);
    const [loaded, setLoaded] = useState<{ of: string; images: readonly CoverImage[] } | undefined>(undefined);
    const missing = imageIdentifier !== undefined && loaded?.of !== imageIdentifier;
    useEffect(() => {
        if (!missing || !loadCover || !remoteConnected) return;
        let wanted = true;
        loadCover(imageIdentifier).then(
            (url) => { if (wanted) setLoaded({ of: imageIdentifier, images: [{ url }] }); },
            err => console.log('no cover from the Spotify app', err instanceof Error ? err.message : err),
        );
        return () => { wanted = false; };
    }, [missing, imageIdentifier, loadCover, remoteConnected]);
    return imageIdentifier !== undefined && loaded?.of === imageIdentifier ? loaded.images : NONE;
};
