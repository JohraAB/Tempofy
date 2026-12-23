import { AccessTokenSource, RawSpotifyApi, createSpotifyDataApi, retryAfterMs, statusOf } from '../webApi';

// An error the way spotify-web-api-node throws it.
const apiError = (statusCode: number, headers: Record<string, string> = {}) =>
    Object.assign(new Error(`HTTP ${statusCode}`), { statusCode, headers, body: {} });

const profile = { body: { id: 'user', product: 'premium' } };

const setup = () => {
    const raw = {
        setAccessToken: jest.fn(),
        getMe: jest.fn().mockResolvedValue(profile),
        getUserPlaylists: jest.fn(),
        getPlaylistTracks: jest.fn(),
        getAudioFeaturesForTracks: jest.fn(),
    };
    const tokens = {
        getAccessToken: jest.fn().mockResolvedValue('token-1'),
        refreshAccessToken: jest.fn().mockResolvedValue('token-2'),
    };
    const sleep = jest.fn().mockResolvedValue(undefined);
    const api = createSpotifyDataApi(
        raw as unknown as RawSpotifyApi,
        tokens as AccessTokenSource,
        { sleep, maxRetryAfterMs: 15000 },
    );
    return { raw, tokens, sleep, api };
};

describe('createSpotifyDataApi', () => {
    it('gives the client a current token before the call', async () => {
        const { raw, tokens, api } = setup();

        await expect(api.getMe()).resolves.toBe(profile);

        expect(tokens.getAccessToken).toHaveBeenCalledTimes(1);
        expect(raw.setAccessToken).toHaveBeenCalledWith('token-1');
        expect(raw.setAccessToken.mock.invocationCallOrder[0]).toBeLessThan(raw.getMe.mock.invocationCallOrder[0]);
    });

    it('passes the arguments through', async () => {
        const { raw, api } = setup();
        raw.getPlaylistTracks.mockResolvedValue({ body: {} });
        raw.getUserPlaylists.mockResolvedValue({ body: {} });
        raw.getAudioFeaturesForTracks.mockResolvedValue({ body: {} });

        await api.getPlaylistTracks('playlist', { offset: 100, limit: 100 });
        await api.getUserPlaylists({ offset: 50, limit: 50 });
        await api.getAudioFeaturesForTracks(['a', 'b']);

        expect(raw.getPlaylistTracks).toHaveBeenCalledWith('playlist', { offset: 100, limit: 100 });
        expect(raw.getUserPlaylists).toHaveBeenCalledWith({ offset: 50, limit: 50 });
        expect(raw.getAudioFeaturesForTracks).toHaveBeenCalledWith(['a', 'b']);
    });

    it('refreshes the token and tries once more after a 401', async () => {
        const { raw, tokens, api } = setup();
        raw.getMe.mockRejectedValueOnce(apiError(401)).mockResolvedValueOnce(profile);

        await expect(api.getMe()).resolves.toBe(profile);

        expect(tokens.refreshAccessToken).toHaveBeenCalledTimes(1);
        expect(tokens.refreshAccessToken).toHaveBeenCalledWith('token-1');
        expect(raw.getMe).toHaveBeenCalledTimes(2);
        expect(raw.setAccessToken).toHaveBeenLastCalledWith('token-2');
    });

    it('gives up after a second 401', async () => {
        const { raw, tokens, api } = setup();
        raw.getMe.mockRejectedValue(apiError(401));

        await expect(api.getMe()).rejects.toMatchObject({ statusCode: 401 });

        expect(tokens.refreshAccessToken).toHaveBeenCalledTimes(1);
        expect(raw.getMe).toHaveBeenCalledTimes(2);
    });

    it('fails with the refresh error when the token cannot be refreshed', async () => {
        const { raw, tokens, api } = setup();
        raw.getMe.mockRejectedValue(apiError(401));
        tokens.refreshAccessToken.mockRejectedValue(new Error('refresh token rejected'));

        await expect(api.getMe()).rejects.toThrow('refresh token rejected');

        expect(raw.getMe).toHaveBeenCalledTimes(1);
    });

    it('waits the time a 429 asks for, then tries once more', async () => {
        const { raw, tokens, sleep, api } = setup();
        raw.getMe.mockRejectedValueOnce(apiError(429, { 'retry-after': '2' })).mockResolvedValueOnce(profile);

        await expect(api.getMe()).resolves.toBe(profile);

        expect(sleep).toHaveBeenCalledTimes(1);
        expect(sleep).toHaveBeenCalledWith(2000);
        expect(raw.getMe).toHaveBeenCalledTimes(2);
        expect(tokens.refreshAccessToken).not.toHaveBeenCalled();
    });

    it('gives up after a second 429', async () => {
        const { raw, sleep, api } = setup();
        raw.getMe.mockRejectedValue(apiError(429, { 'Retry-After': '1' }));

        await expect(api.getMe()).rejects.toMatchObject({ statusCode: 429 });

        expect(sleep).toHaveBeenCalledTimes(1);
        expect(raw.getMe).toHaveBeenCalledTimes(2);
    });

    it('does not wait for a Retry-After longer than the limit', async () => {
        const { raw, sleep, api } = setup();
        raw.getMe.mockRejectedValue(apiError(429, { 'retry-after': '3600' }));

        await expect(api.getMe()).rejects.toMatchObject({ statusCode: 429 });

        expect(sleep).not.toHaveBeenCalled();
        expect(raw.getMe).toHaveBeenCalledTimes(1);
    });

    it('passes other errors on without retrying', async () => {
        const { raw, tokens, sleep, api } = setup();
        raw.getMe.mockRejectedValue(apiError(500));

        await expect(api.getMe()).rejects.toMatchObject({ statusCode: 500 });

        expect(raw.getMe).toHaveBeenCalledTimes(1);
        expect(tokens.refreshAccessToken).not.toHaveBeenCalled();
        expect(sleep).not.toHaveBeenCalled();
    });

    it('makes no call when there is no token to make it with', async () => {
        const { raw, tokens, api } = setup();
        tokens.getAccessToken.mockRejectedValue(new Error('Not authenticated with Spotify.'));

        await expect(api.getMe()).rejects.toThrow('Not authenticated with Spotify.');

        expect(raw.getMe).not.toHaveBeenCalled();
    });
});

describe('statusOf', () => {
    it('reads the status of a Web API error', () => {
        expect(statusOf(apiError(404))).toBe(404);
    });

    it('is undefined for anything else', () => {
        expect(statusOf(new Error('network'))).toBeUndefined();
        expect(statusOf('nope')).toBeUndefined();
        expect(statusOf(null)).toBeUndefined();
    });
});

describe('retryAfterMs', () => {
    it('turns Retry-After seconds into ms, whatever the case of the header name', () => {
        expect(retryAfterMs(apiError(429, { 'retry-after': '3' }))).toBe(3000);
        expect(retryAfterMs(apiError(429, { 'Retry-After': '0' }))).toBe(0);
    });

    it('assumes one second when the header is missing or unreadable', () => {
        expect(retryAfterMs(apiError(429))).toBe(1000);
        expect(retryAfterMs(apiError(429, { 'retry-after': 'soon' }))).toBe(1000);
        expect(retryAfterMs(new Error('no headers'))).toBe(1000);
    });
});
