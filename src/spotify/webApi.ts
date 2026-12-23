// The Spotify Web API as Tempofy uses it: four calls, each made with a token
// that is not about to expire, retried once after a 401 (with a refreshed
// token) and once after a 429 (after the wait Spotify asks for).

import { codeOf } from './errors';

export interface ApiResponse<T> {
    body: T;
}

export interface PageOptions {
    limit?: number;
    offset?: number;
}

export interface PlaylistTracksOptions extends PageOptions {
    fields?: string;
    market?: string;
}

/**
 * The Web API calls the app makes. spotify-web-api-node's client has all of
 * them, so it can be passed where this is expected; tests pass a small fake.
 */
export interface SpotifyDataApi {
    getMe: () => Promise<ApiResponse<SpotifyApi.CurrentUsersProfileResponse>>;
    getUserPlaylists: (options?: PageOptions) => Promise<ApiResponse<SpotifyApi.ListOfUsersPlaylistsResponse>>;
    getPlaylistTracks: (
        playlistId: string,
        options?: PlaylistTracksOptions,
    ) => Promise<ApiResponse<SpotifyApi.PlaylistTrackResponse>>;
    getAudioFeaturesForTracks: (
        trackIds: readonly string[],
    ) => Promise<ApiResponse<SpotifyApi.MultipleAudioFeaturesResponse>>;
}

/** The underlying client: the calls, plus where the access token goes. */
export interface RawSpotifyApi extends SpotifyDataApi {
    setAccessToken: (accessToken: string) => void;
}

export interface AccessTokenSource {
    /** A token that is not about to expire; refreshes first when it is. */
    getAccessToken: () => Promise<string>;
    /** A new token, for when the Web API refused `rejectedToken` with a 401. */
    refreshAccessToken: (rejectedToken?: string) => Promise<string>;
}

export interface DataApiOptions {
    sleep?: (ms: number) => Promise<void>;
    /** The longest Retry-After that is waited for. A longer one fails at once. */
    maxRetryAfterMs?: number;
}

const DEFAULT_RETRY_AFTER_MS = 1000;
const DEFAULT_MAX_RETRY_AFTER_MS = 15000;

const defaultSleep = (ms: number) => new Promise<void>(resolve => setTimeout(resolve, ms));

/** The HTTP status of a failed Web API call, when the error carries one. */
export function statusOf(err: unknown): number | undefined {
    if (typeof err !== 'object' || err === null) {
        return undefined;
    }
    const status = (err as { statusCode?: unknown }).statusCode;
    return typeof status === 'number' ? status : undefined;
}

/**
 * How long a 429 asks us to wait, in ms. Retry-After is in seconds; when the
 * header is missing or unreadable a second is assumed.
 */
export function retryAfterMs(err: unknown): number {
    const headers = typeof err === 'object' && err !== null
        ? (err as { headers?: unknown }).headers
        : undefined;
    if (typeof headers !== 'object' || headers === null) {
        return DEFAULT_RETRY_AFTER_MS;
    }
    const entry = Object.entries(headers).find(([name]) => name.toLowerCase() === 'retry-after');
    const seconds = entry === undefined ? NaN : Number(entry[1]);
    return Number.isFinite(seconds) && seconds >= 0 ? seconds * 1000 : DEFAULT_RETRY_AFTER_MS;
}

export function createSpotifyDataApi(
    raw: RawSpotifyApi,
    tokens: AccessTokenSource,
    options: DataApiOptions = {},
): SpotifyDataApi {
    const sleep = options.sleep ?? defaultSleep;
    const maxRetryAfterMs = options.maxRetryAfterMs ?? DEFAULT_MAX_RETRY_AFTER_MS;

    const run = async <T>(call: () => Promise<T>): Promise<T> => {
        let token = await tokens.getAccessToken();
        let retriedAuth = false;
        let retriedRateLimit = false;
        for (;;) {
            // The client is shared and holds one token; every call sets the
            // one it was given, and they all come from the same session.
            raw.setAccessToken(token);
            try {
                return await call();
            } catch (err) {
                const status = statusOf(err);
                if (status === 401 && !retriedAuth) {
                    retriedAuth = true;
                    token = await tokens.refreshAccessToken(token);
                    continue;
                }
                if (status === 429 && !retriedRateLimit) {
                    const wait = retryAfterMs(err);
                    if (wait <= maxRetryAfterMs) {
                        retriedRateLimit = true;
                        await sleep(wait);
                        continue;
                    }
                }
                throw err;
            }
        }
    };

    return {
        getMe: () => run(() => raw.getMe()),
        getUserPlaylists: (pageOptions) => run(() => raw.getUserPlaylists(pageOptions)),
        getPlaylistTracks: (playlistId, trackOptions) => run(() => raw.getPlaylistTracks(playlistId, trackOptions)),
        getAudioFeaturesForTracks: (trackIds) => run(() => raw.getAudioFeaturesForTracks(trackIds)),
    };
}

/**
 * What to tell the user when something could not be loaded. The connection is
 * only blamed when Spotify and its sign-in were not reached at all.
 */
export const describeLoadFailure = (err: unknown): string => {
    const status = statusOf(err);
    if (status !== undefined) {
        return `Spotify answered with an error (${status}). Wait a moment and try again. You're still signed in to Spotify.`;
    }
    if (codeOf(err) === 'TOKEN_SWAP_FAILED') {
        return "Tempofy couldn't renew its access to Spotify. Wait a moment and try again. You're still signed in to Spotify.";
    }
    return "Check your internet connection and try again. You're still signed in to Spotify.";
};
