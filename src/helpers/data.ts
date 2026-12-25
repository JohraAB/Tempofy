import { SpotifyDataApi } from '../spotify/webApi';
import { TempoMap, TrackObject } from './types';

// Everything the app reads of a playlist track. `duration_ms` is what the outro
// skip measures against. `total` and `limit` drive the paging.
const TRACK_FIELDS = 'total,limit,items(track(id,name,uri,is_playable,duration_ms,artists(name),album(images(url,width))))';
// The most ids one audio-features request accepts.
const AUDIO_FEATURES_BATCH = 100;
// The largest page the playlists endpoint gives.
const PLAYLIST_PAGE_SIZE = 50;

type PlaylistTrack = NonNullable<SpotifyApi.PlaylistTrackObject['track']>;

/** The offsets of the pages after the first one. */
const remainingOffsets = (total: number, pageSize: number): number[] => {
    const offsets: number[] = [];
    if (!(pageSize > 0)) {
        return offsets;
    }
    for (let offset = pageSize; offset < total; offset += pageSize) {
        offsets.push(offset);
    }
    return offsets;
};

/** A whole, positive tempo, or null when the value is not one. */
const wholeTempo = (value: unknown): number | null => {
    const tempo = Math.trunc(Number(value));
    return Number.isFinite(tempo) && tempo > 0 ? tempo : null;
};

export const getUserPlaylists = async (
    api: Pick<SpotifyDataApi, 'getUserPlaylists'>,
): Promise<SpotifyApi.PlaylistObjectSimplified[]> => {
    const first = await api.getUserPlaylists({ limit: PLAYLIST_PAGE_SIZE, offset: 0 });
    const pageSize = first.body.limit > 0 ? first.body.limit : PLAYLIST_PAGE_SIZE;
    const rest = await Promise.all(
        remainingOffsets(first.body.total, pageSize).map(offset => api.getUserPlaylists({ limit: pageSize, offset })),
    );

    const byId = new Map<string, SpotifyApi.PlaylistObjectSimplified>();
    for (const response of [first, ...rest]) {
        for (const item of response.body.items ?? []) {
            if (item && item.id && !byId.has(item.id)) {
                byId.set(item.id, item);
            }
        }
    }
    return Array.from(byId.values());
}

/**
 * The tempo Spotify's audio analysis gives for each id. Tempofy can do without
 * it (the tempo then comes from its own data, or is unknown), so a failed
 * request gives no tempos instead of an error.
 */
const fetchAudioTempos = async (
    api: Pick<SpotifyDataApi, 'getAudioFeaturesForTracks'>,
    ids: string[],
): Promise<Map<string, number>> => {
    const tempos = new Map<string, number>();
    try {
        for (let start = 0; start < ids.length; start += AUDIO_FEATURES_BATCH) {
            const response = await api.getAudioFeaturesForTracks(ids.slice(start, start + AUDIO_FEATURES_BATCH));
            for (const features of response.body.audio_features ?? []) {
                if (features && typeof features.tempo === 'number') {
                    tempos.set(features.id, features.tempo);
                }
            }
        }
    } catch (err) {
        console.log('audio features unavailable', err instanceof Error ? err.message : err);
    }
    return tempos;
};

/**
 * The playable tracks of a playlist, each with its tempo: Tempofy's own tempo
 * for the track where there is one, otherwise Spotify's, otherwise null.
 */
export const getPlaylistTracks = async (
    api: Pick<SpotifyDataApi, 'getPlaylistTracks' | 'getAudioFeaturesForTracks'>,
    allTempos: TempoMap | null | undefined,
    playlistId: string,
): Promise<TrackObject[]> => {
    const knownTempos: TempoMap = allTempos ?? {};

    const toTracks = async (page: SpotifyApi.PlaylistTrackResponse): Promise<TrackObject[]> => {
        const playable = (page.items ?? [])
            .map(item => item?.track)
            .filter((track): track is PlaylistTrack => !!track && track.id != null && track.is_playable !== false);
        const audioTempos = await fetchAudioTempos(
            api,
            playable.filter(track => wholeTempo(knownTempos[track.id]?.tempo) === null).map(track => track.id),
        );
        return playable.map(track => ({
            id: track.id,
            uri: track.uri,
            name: track.name,
            artists: (track.artists ?? []).map(artist => ({ name: artist.name })),
            images: track.album?.images ?? [],
            duration_ms: track.duration_ms,
            is_playable: track.is_playable,
            tempo: wholeTempo(knownTempos[track.id]?.tempo) ?? wholeTempo(audioTempos.get(track.id)),
        }));
    };

    const options = { market: 'from_token', fields: TRACK_FIELDS };
    // The first page is asked for without a limit, so Spotify answers with its
    // own page size; the other pages are then fetched side by side.
    const first = await api.getPlaylistTracks(playlistId, options);
    const pageSize = first.body.limit > 0 ? first.body.limit : (first.body.items ?? []).length;
    const pages = await Promise.all([
        toTracks(first.body),
        ...remainingOffsets(first.body.total, pageSize).map(async (offset) => {
            const response = await api.getPlaylistTracks(playlistId, { ...options, offset, limit: pageSize });
            return toTracks(response.body);
        }),
    ]);

    const byId = new Map<string, TrackObject>();
    for (const track of pages.flat()) {
        if (!byId.has(track.id)) {
            byId.set(track.id, track);
        }
    }
    return Array.from(byId.values());
}
