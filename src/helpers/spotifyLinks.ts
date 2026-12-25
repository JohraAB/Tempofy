import { Linking, Platform } from 'react-native';

// The ways from a song or a playlist to where it is in Spotify. Spotify's
// design rules ask for them wherever its songs and playlists are named, and for
// these words on the button.

/** A place in Spotify, in its app and on the web. */
export interface SpotifyPlace {
    app: string;
    web: string;
}

const placeOf = (kind: 'track' | 'playlist', id: string): SpotifyPlace => ({
    app: `spotify:${kind}:${id}`,
    web: `https://open.spotify.com/${kind}/${encodeURIComponent(id)}`,
});

export const playlistPlace = (id: string): SpotifyPlace => placeOf('playlist', id);

/** The place of a track by its URI; Spotify itself for what is no track of its own, such as a file on the phone. */
export const trackPlace = (uri: string | null | undefined): SpotifyPlace => {
    const id = /^spotify:track:([A-Za-z0-9]+)$/.exec(uri ?? '')?.[1];
    return id === undefined ? SPOTIFY_HOME : placeOf('track', id);
};

export const SPOTIFY_HOME: SpotifyPlace = { app: 'spotify:', web: 'https://open.spotify.com/' };

const STORE = Platform.select({
    ios: 'https://apps.apple.com/app/id324684580',
    default: 'https://play.google.com/store/apps/details?id=com.spotify.music',
});

// A content link the Spotify app is documented to open: Android may not know the bare `spotify:`.
const ANY_CONTENT = 'spotify:album:0sNOF9WDwhWunNAHPD3Baj';

/** When in doubt it is there: Tempofy plays nothing without it. */
export const isSpotifyInstalled = (): Promise<boolean> => Linking.canOpenURL(ANY_CONTENT).catch(() => true);

/** Opens the place in the Spotify app, and on the web when the app does not take it. */
export const openInSpotify = ({ app, web }: SpotifyPlace): Promise<unknown> => (
    Linking.openURL(app).catch(() => Linking.openURL(web)).catch(() => {})
);

export const openSpotifyStore = (): Promise<unknown> => Linking.openURL(STORE).catch(() => {});
