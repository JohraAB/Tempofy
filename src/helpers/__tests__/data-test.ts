import { getPlaylistTracks, getUserPlaylists } from '../data';
import { TempoMap } from '../types';
import { AccessTokenSource, RawSpotifyApi, createSpotifyDataApi } from '../../spotify/webApi';

// Playlist entries the way the Web API returns them for the requested fields.
const entry = (id: string, extra: Record<string, unknown> = {}) => ({
    track: {
        id,
        uri: `spotify:track:${id}`,
        name: `Track ${id}`,
        is_playable: true,
        duration_ms: 180000,
        artists: [{ name: 'Artist' }],
        album: { images: [{ url: 'cover', width: 300 }] },
        ...extra,
    },
});

const tempoData = (tempo: number) => ({ tempo, updatedAt: '2026-01-01T00:00:00.000Z', updatedBy: 'user' });

const tracksPage = (items: unknown[], total = items.length, limit = 100) => ({ body: { items, total, limit } });

const features = (tempos: Record<string, number>) => ({
    body: { audio_features: Object.entries(tempos).map(([id, tempo]) => ({ id, tempo })) },
});

const setup = () => {
    const api = {
        getPlaylistTracks: jest.fn(),
        getAudioFeaturesForTracks: jest.fn().mockResolvedValue(features({})),
        getUserPlaylists: jest.fn(),
    };
    return api;
};

describe('getPlaylistTracks', () => {
    beforeEach(() => {
        jest.spyOn(console, 'log').mockImplementation(() => {});
    });

    afterEach(() => {
        jest.restoreAllMocks();
    });

    it('asks for the track length, which the outro skip needs, and for playable versions', async () => {
        const api = setup();
        api.getPlaylistTracks.mockResolvedValue(tracksPage([entry('a')]));

        const tracks = await getPlaylistTracks(api, {}, 'playlist');

        const [playlistId, options] = api.getPlaylistTracks.mock.calls[0];
        expect(playlistId).toBe('playlist');
        expect(options.fields).toContain('duration_ms');
        expect(options.market).toBe('from_token');
        expect(tracks[0].duration_ms).toBe(180000);
    });

    it('returns each track with the fields the app uses', async () => {
        const api = setup();
        api.getPlaylistTracks.mockResolvedValue(tracksPage([entry('a')]));
        api.getAudioFeaturesForTracks.mockResolvedValue(features({ a: 120.7 }));

        expect(await getPlaylistTracks(api, {}, 'playlist')).toEqual([{
            id: 'a',
            uri: 'spotify:track:a',
            name: 'Track a',
            artists: [{ name: 'Artist' }],
            images: [{ url: 'cover', width: 300 }],
            duration_ms: 180000,
            is_playable: true,
            tempo: 120,
        }]);
    });

    it('asks for the covers, and does without them where there are none', async () => {
        const api = setup();
        api.getPlaylistTracks.mockResolvedValue(tracksPage([entry('a', { album: undefined }), entry('b', { album: { images: null } })]));

        const tracks = await getPlaylistTracks(api, {}, 'playlist');

        expect(api.getPlaylistTracks.mock.calls[0][1].fields).toContain('album(images(url,width))');
        expect(tracks.map(({ images }) => images)).toEqual([[], []]);
    });

    it("prefers Tempofy's own tempo over Spotify's, and asks Spotify only for the rest", async () => {
        const api = setup();
        api.getPlaylistTracks.mockResolvedValue(tracksPage([entry('a'), entry('b')]));
        api.getAudioFeaturesForTracks.mockResolvedValue(features({ b: 98.4 }));
        const allTempos: TempoMap = { a: tempoData(128) };

        const tracks = await getPlaylistTracks(api, allTempos, 'playlist');

        expect(tracks.map(track => [track.id, track.tempo])).toEqual([['a', 128], ['b', 98]]);
        expect(api.getAudioFeaturesForTracks).toHaveBeenCalledTimes(1);
        expect(api.getAudioFeaturesForTracks).toHaveBeenCalledWith(['b']);
    });

    it('still returns the tracks when the audio-features call fails', async () => {
        const api = setup();
        api.getPlaylistTracks.mockResolvedValue(tracksPage([entry('a'), entry('b')]));
        api.getAudioFeaturesForTracks.mockRejectedValue(Object.assign(new Error('Forbidden'), { statusCode: 403 }));
        const allTempos: TempoMap = { a: tempoData(128) };

        const tracks = await getPlaylistTracks(api, allTempos, 'playlist');

        // Own tempo where there is one, unknown otherwise.
        expect(tracks.map(track => [track.id, track.tempo])).toEqual([['a', 128], ['b', null]]);
    });

    it('gives an unknown tempo when Spotify has no features for a track', async () => {
        const api = setup();
        api.getPlaylistTracks.mockResolvedValue(tracksPage([entry('a'), entry('b')]));
        api.getAudioFeaturesForTracks.mockResolvedValue({ body: { audio_features: [null, { id: 'b', tempo: 0 }] } });

        const tracks = await getPlaylistTracks(api, {}, 'playlist');

        expect(tracks.map(track => track.tempo)).toEqual([null, null]);
    });

    it('does not crash when the tempo data is null (an empty Firebase snapshot)', async () => {
        const api = setup();
        api.getPlaylistTracks.mockResolvedValue(tracksPage([entry('a')]));
        api.getAudioFeaturesForTracks.mockResolvedValue(features({ a: 110 }));

        expect((await getPlaylistTracks(api, null, 'playlist'))[0].tempo).toBe(110);
        expect((await getPlaylistTracks(api, undefined, 'playlist'))[0].tempo).toBe(110);
    });

    it('leaves out removed, local and unplayable tracks', async () => {
        const api = setup();
        api.getPlaylistTracks.mockResolvedValue(tracksPage([
            entry('a'),
            { track: null },
            entry('local', { id: null }),
            entry('blocked', { is_playable: false }),
            null,
        ]));

        const tracks = await getPlaylistTracks(api, {}, 'playlist');

        expect(tracks.map(track => track.id)).toEqual(['a']);
    });

    it('fetches the remaining pages with the page size Spotify answered with', async () => {
        const api = setup();
        api.getPlaylistTracks.mockImplementation(async (_id: string, options: { offset?: number }) => {
            const offset = options.offset ?? 0;
            return tracksPage([entry(`t${offset}`)], 250, 100);
        });

        const tracks = await getPlaylistTracks(api, {}, 'playlist');

        expect(api.getPlaylistTracks).toHaveBeenCalledTimes(3);
        // The first request leaves the page size to Spotify.
        expect(api.getPlaylistTracks.mock.calls[0][1].limit).toBeUndefined();
        expect(api.getPlaylistTracks.mock.calls.slice(1).map(call => [call[1].offset, call[1].limit]))
            .toEqual([[100, 100], [200, 100]]);
        expect(tracks.map(track => track.id)).toEqual(['t0', 't100', 't200']);
    });

    it('makes one request for a playlist that fits on a page, and for an empty one', async () => {
        const api = setup();
        api.getPlaylistTracks.mockResolvedValue(tracksPage([], 0, 100));

        expect(await getPlaylistTracks(api, {}, 'playlist')).toEqual([]);
        expect(api.getPlaylistTracks).toHaveBeenCalledTimes(1);
        expect(api.getAudioFeaturesForTracks).not.toHaveBeenCalled();
    });

    it('lists a track once when the playlist has it twice', async () => {
        const api = setup();
        api.getPlaylistTracks.mockResolvedValue(tracksPage([entry('a'), entry('a'), entry('b')]));

        const tracks = await getPlaylistTracks(api, {}, 'playlist');

        expect(tracks.map(track => track.id)).toEqual(['a', 'b']);
    });

    it('fails when the playlist itself cannot be read', async () => {
        const api = setup();
        api.getPlaylistTracks.mockRejectedValue(new Error('Not found'));

        await expect(getPlaylistTracks(api, {}, 'playlist')).rejects.toThrow('Not found');
    });

    it('waits and tries again once when Spotify answers 429', async () => {
        const raw = {
            setAccessToken: jest.fn(),
            getMe: jest.fn(),
            getUserPlaylists: jest.fn(),
            getPlaylistTracks: jest.fn()
                .mockRejectedValueOnce(Object.assign(new Error('Too many requests'), {
                    statusCode: 429,
                    headers: { 'retry-after': '3' },
                }))
                .mockResolvedValue(tracksPage([entry('a')])),
            getAudioFeaturesForTracks: jest.fn().mockResolvedValue(features({ a: 100 })),
        };
        const tokens: AccessTokenSource = {
            getAccessToken: async () => 'token',
            refreshAccessToken: async () => 'token',
        };
        const sleep = jest.fn().mockResolvedValue(undefined);
        const api = createSpotifyDataApi(raw as unknown as RawSpotifyApi, tokens, { sleep });

        const tracks = await getPlaylistTracks(api, {}, 'playlist');

        expect(sleep).toHaveBeenCalledWith(3000);
        expect(raw.getPlaylistTracks).toHaveBeenCalledTimes(2);
        expect(tracks.map(track => [track.id, track.tempo])).toEqual([['a', 100]]);
    });
});

describe('getUserPlaylists', () => {
    const playlist = (id: string) => ({ id, name: `Playlist ${id}` });
    const playlistPage = (items: unknown[], total = items.length, limit = 50) => ({ body: { items, total, limit } });

    it('returns the playlists of a single page', async () => {
        const api = setup();
        api.getUserPlaylists.mockResolvedValue(playlistPage([playlist('a'), playlist('b')]));

        const playlists = await getUserPlaylists(api);

        expect(playlists.map(item => item.id)).toEqual(['a', 'b']);
        expect(api.getUserPlaylists).toHaveBeenCalledTimes(1);
    });

    it('fetches every page', async () => {
        const api = setup();
        api.getUserPlaylists.mockImplementation(async (options: { offset?: number }) =>
            playlistPage([playlist(`p${options.offset ?? 0}`)], 120, 50));

        const playlists = await getUserPlaylists(api);

        expect(api.getUserPlaylists.mock.calls.map(call => call[0].offset)).toEqual([0, 50, 100]);
        expect(playlists.map(item => item.id)).toEqual(['p0', 'p50', 'p100']);
    });

    it('skips empty entries and lists a playlist once', async () => {
        const api = setup();
        api.getUserPlaylists.mockResolvedValue(playlistPage([playlist('a'), null, playlist('a'), playlist('b')]));

        const playlists = await getUserPlaylists(api);

        expect(playlists.map(item => item.id)).toEqual(['a', 'b']);
    });

    it('returns nothing for a user without playlists', async () => {
        const api = setup();
        api.getUserPlaylists.mockResolvedValue(playlistPage([], 0));

        expect(await getUserPlaylists(api)).toEqual([]);
    });
});
