import { useContext, useMemo } from 'react';
import { NowPlayingContext } from '../context/NowPlayingContext';
import { SettingsContext } from '../context/SettingsContext';
import { captureSetup } from './setups';

/** The tempo chosen for a playlist, null for any: only the playlist the queue comes from has one. */
export const useTempoOf = (playlistId: string): number | null => {
    const { selection } = useContext(NowPlayingContext);
    return selection.sourceId === playlistId ? selection.tempo : null;
};

/** What "Save the current settings" would save for a playlist. */
export const useSettingsNow = (tempo: number | null) => {
    const settings = useContext(SettingsContext);
    return useMemo(() => captureSetup(settings, tempo), [settings, tempo]);
};
