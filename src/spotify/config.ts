import type { SpotifyScope } from '@wwdrew/expo-spotify-sdk';

// The same as the Spotify plugin's settings in app.json. The SDK reads those
// from the native app; the browser sign-in on Android needs them here.
export const SPOTIFY_CLIENT_ID = "af12e293266d43f98e6cef548cd67197";
export const SPOTIFY_REDIRECT_URI = "tempofy-login://callback";

export const SPOTIFY_TOKEN_REFRESH_URL = "https://us-central1-organic-poetry-135723.cloudfunctions.net/endpoint/refresh/";
export const SPOTIFY_TOKEN_SWAP_URL = "https://us-central1-organic-poetry-135723.cloudfunctions.net/endpoint/swap/";

// Where the refresh token is kept. The same key the app has always used, so a
// user who is signed in stays signed in across the update.
export const REFRESH_TOKEN_STORAGE_KEY = "@spotify:refreshToken";
// Set while the user has signed out on purpose and not yet signed in again:
// the next sign-in then asks Spotify to show its account dialog.
export const SWITCH_ACCOUNT_STORAGE_KEY = "@spotify:switchAccount";

export const SPOTIFY_SCOPES: SpotifyScope[] = [
    "app-remote-control",
    "streaming",
    "user-read-private",
    "user-read-playback-state",
    "user-modify-playback-state",
    "user-read-currently-playing",
    "playlist-read-private",
    "playlist-read-collaborative",
    "playlist-modify-private",
    "playlist-modify-public",
];
