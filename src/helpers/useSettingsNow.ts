import { useContext, useMemo } from 'react';
import { NowPlayingContext } from '../context/NowPlayingContext';
import { SettingsContext } from '../context/SettingsContext';
import { captureSetup } from './setups';

/** The tempo chosen for a playlist, null for any: only the playlist the queue comes from has one. */
export const useTempoOf = (playlistId: string): number | null => {
    const { selection } = useContext(NowPlayingContext);
    return selection.sourceId === playlistId ? selection.tempo : null;
};

/** What "Save the current settings" would save for a playlist. `bars` are those of the dance, while they are pressed. */
export const useSettingsNow = (tempo: number | null, bars?: number) => {
    const settings = useContext(SettingsContext);
    return useMemo(() => captureSetup(bars === undefined ? settings : { ...settings, danceBars: bars }, tempo), [settings, tempo, bars]);
};
