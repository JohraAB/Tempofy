import { Linking } from 'react-native';
import { SPOTIFY_HOME, isSpotifyInstalled, openInSpotify, playlistPlace, trackPlace } from '../spotifyLinks';

afterEach(() => jest.restoreAllMocks());

it('knows where a track and a playlist are, in the app and on the web', () => {
    expect(trackPlace('spotify:track:4uLU6hMCjMI75M1A2tKUQC')).toEqual({
        app: 'spotify:track:4uLU6hMCjMI75M1A2tKUQC',
        web: 'https://open.spotify.com/track/4uLU6hMCjMI75M1A2tKUQC',
    });
    expect(playlistPlace('37i9')).toEqual({ app: 'spotify:playlist:37i9', web: 'https://open.spotify.com/playlist/37i9' });
});

it('opens Spotify itself for what has no page there', () => {
    expect(trackPlace('spotify:local:Artist:Album:Title:200')).toBe(SPOTIFY_HOME);
    expect(trackPlace('spotify:episode:abc')).toBe(SPOTIFY_HOME);
    expect(trackPlace(null)).toBe(SPOTIFY_HOME);
    expect(trackPlace(undefined)).toBe(SPOTIFY_HOME);
});

it('opens the app, and the web page only when the app does not take it', async () => {
    const openURL = jest.spyOn(Linking, 'openURL').mockResolvedValue(undefined);
    await openInSpotify(playlistPlace('p1'));
    expect(openURL.mock.calls).toEqual([['spotify:playlist:p1']]);

    openURL.mockClear();
    openURL.mockRejectedValueOnce(new Error('no app'));
    await openInSpotify(playlistPlace('p1'));
    expect(openURL.mock.calls).toEqual([['spotify:playlist:p1'], ['https://open.spotify.com/playlist/p1']]);
});

it('fails in silence when nothing opens, and takes Spotify to be there when in doubt', async () => {
    jest.spyOn(Linking, 'openURL').mockRejectedValue(new Error('no'));
    await expect(openInSpotify(SPOTIFY_HOME)).resolves.toBeUndefined();
    jest.spyOn(Linking, 'canOpenURL').mockRejectedValue(new Error('no'));
    await expect(isSpotifyInstalled()).resolves.toBe(true);
});
