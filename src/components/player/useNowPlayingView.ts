import { useContext } from 'react';
import { NowPlayingContext } from '../../context/NowPlayingContext';
import { QueueContext } from '../../context/QueueContext';
import { AppContext } from '../../context/SpotifyContext';
import { useLoadedCover } from './useLoadedCover';
import { TempoContext } from '../../context/TempoContext';
import { artistsOf } from '../../helpers/format';
import { tempoOf } from '../../helpers/tempo';
import { CoverImage, TrackObject } from '../../helpers/types';

export type NowPlayingStatus =
    | 'none'
    /** A track is on its way. The play button waits. */
    | 'starting'
    | 'playing'
    | 'paused'
    | 'resting'
    /** The track could not be played. */
    | 'failed'
    /** Spotify could not be reached. */
    | 'disconnected';

export interface NowPlayingView {
    status: NowPlayingStatus;
    title: string;
    artist: string;
    uri: string | null;
    /** Its cover, in a few sizes. */
    images: readonly CoverImage[];
    /** The track, when Tempofy started it. Not when Spotify plays something of its own. */
    track: TrackObject | undefined;
    tempo: number | null;
    duration: number | undefined;
}

/**
 * The one track to name as the current one, for the player and the mini-player.
 * During a rest it is the track that plays when the rest is over.
 */
export const useNowPlayingView = (): NowPlayingView => {
    const { phase, error, connectionLost, reconnecting, targetTrack, trackAfterRest, spotifyState } = useContext(NowPlayingContext);
    const { remoteConnected } = useContext(AppContext);
    const { currentTrack } = useContext(QueueContext);
    const { allTempos } = useContext(TempoContext);

    // Asked for only while it is shown: the default case below.
    const byItself = !['error', 'starting', 'introSkip', 'resting', 'playing', 'paused'].includes(phase);
    const ownCover = useLoadedCover(byItself ? spotifyState?.track.imageIdentifier : undefined);

    const of = (status: NowPlayingStatus, track: TrackObject | undefined): NowPlayingView => (track ? {
        status,
        title: track.name,
        artist: artistsOf(track),
        uri: track.uri,
        images: track.images ?? [],
        track,
        tempo: tempoOf(track, allTempos),
        duration: track.duration_ms,
    } : { status: 'none', title: '', artist: '', uri: null, images: [], track: undefined, tempo: null, duration: undefined });

    switch (phase) {
        case 'error':
            // Once Spotify is there again it is only this track that did not play.
            return of(connectionLost && (!remoteConnected || reconnecting) ? 'disconnected' : 'failed', error?.track);
        case 'starting':
        case 'introSkip':
            // Until Spotify is there, what was lost is still lost.
            return of(reconnecting && !remoteConnected ? 'disconnected' : 'starting', targetTrack ?? currentTrack);
        case 'resting':
            return of('resting', trackAfterRest ?? currentTrack);
        case 'playing':
        case 'paused':
            return of(phase, currentTrack);
        default:
            if (!spotifyState) return of('none', undefined);
            return {
                status: spotifyState.isPaused ? 'paused' : 'playing',
                title: spotifyState.track.name,
                artist: spotifyState.track.artist.name,
                uri: spotifyState.track.uri,
                images: ownCover,
                track: undefined,
                tempo: null,
                duration: spotifyState.track.duration,
            };
    }
};
