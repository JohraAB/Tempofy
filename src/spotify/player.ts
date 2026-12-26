import { PlaybackControls, PlayerState } from '../helpers/types';
import { isConnectionError, isNothingToPause } from './errors';

// The player facade: the playback commands the rest of the app uses, each with
// what it takes to get through to a Spotify app that has been suspended. Owns
// no state. The SDK is passed in, so this runs in tests without the native
// module.

/** The part of the SDK's `Player` the facade uses. `Uri` is the SDK's checked URI type. */
export interface PlayerSdk<Uri> {
    play: (uri: Uri) => Promise<void>;
    pause: () => Promise<void>;
    resume: () => Promise<void>;
    skipNext: () => Promise<void>;
    skipPrevious: () => Promise<void>;
    seekTo: (positionMs: number) => Promise<void>;
    queue: (uri: Uri) => Promise<void>;
    getPlayerState: () => Promise<SdkPlayerState>;
}

/** The part of the SDK's `AppRemote` the facade uses. */
export interface RemoteSdk {
    isConnected: () => boolean;
    connect: (accessToken: string) => Promise<void>;
    /** `isWanted` is asked again when it had to wait. */
    authorizeAndPlay: (accessToken: string, uri?: string, isWanted?: () => boolean) => Promise<void>;
}

/** What the app reads of the SDK's player state. */
export interface SdkPlayerState {
    isPaused: boolean;
    playbackPosition: number;
    track: {
        uri: string;
        name: string;
        duration: number;
        artist: { name: string };
        imageIdentifier?: string;
    };
}

export interface PlayerFacadeDeps<Uri> {
    player: PlayerSdk<Uri>;
    remote: RemoteSdk;
    /** Turns a string into the SDK's URI type; throws when it is not a Spotify URI. */
    toUri: (uri: string) => Uri;
    /** An access token that is not about to expire. */
    getAccessToken: () => Promise<string>;
}

export const mapSdkPlayerState = (s: SdkPlayerState): PlayerState => ({
    isPaused: s.isPaused,
    playbackPosition: s.playbackPosition,
    track: {
        uri: s.track.uri,
        name: s.track.name,
        duration: s.track.duration,
        artist: { name: s.track.artist.name },
        ...(s.track.imageIdentifier && { imageIdentifier: s.track.imageIdentifier }),
    },
});

type IsWanted = () => boolean;

const always: IsWanted = () => true;

const stopUnless = (isWanted: IsWanted) => {
    if (!isWanted()) {
        throw new Error('Not wanted any more');
    }
};

export function createPlayerFacade<Uri>(deps: PlayerFacadeDeps<Uri>): PlaybackControls {
    const { player, remote, toUri, getAccessToken } = deps;

    const ensureConnected = async () => {
        if (remote.isConnected()) {
            return;
        }
        await remote.connect(await getAccessToken());
    };

    // The only way back to a suspended Spotify: plain connect() cannot revive
    // it (CONNECTION_FAILED). authorizeAndPlay launches Spotify, starts
    // playback (of `uri`, or of what it last played) and connects. It always
    // starts audio; there is no silent wake.
    const wake = async (isWanted: IsWanted, uri?: string) => {
        const token = await getAccessToken();
        stopUnless(isWanted);
        await remote.authorizeAndPlay(token, uri, isWanted);
    };

    // Runs a command. When Spotify cannot be reached, runs `recover` in its
    // place; any other failure is the caller's to handle. Each step can take
    // long, and on Android the connection error may come long after the
    // command did its work: nothing is started that is not wanted any more.
    const withRecovery = async (isWanted: IsWanted, command: () => Promise<void>, recover: () => Promise<void>) => {
        try {
            await ensureConnected();
            stopUnless(isWanted);
            await command();
        } catch (err) {
            if (!isConnectionError(err) || !isWanted()) {
                throw err;
            }
            await recover();
        }
    };

    // For commands that waking does not carry out by itself: wake, then run
    // the command again, once. Because waking starts playback, a skip, seek or
    // queue that had to wake Spotify leaves it playing.
    const withWakeAndRetry = (isWanted: IsWanted, command: () => Promise<void>) => withRecovery(isWanted, command, async () => {
        await wake(isWanted);
        stopUnless(isWanted);
        await command();
    });

    return {
        // Waking with the uri is the play: one step.
        playUri: (uri, isWanted = always) => withRecovery(isWanted, () => player.play(toUri(uri)), () => wake(isWanted, uri)),
        // Waking with no uri resumes the current track: one step. This is the
        // case of a long rest that outlasted the connection.
        resume: (isWanted = always) => withRecovery(isWanted, () => player.resume(), () => wake(isWanted)),
        skipToNext: (isWanted = always) => withWakeAndRetry(isWanted, () => player.skipNext()),
        skipToPrevious: () => withWakeAndRetry(always, () => player.skipPrevious()),
        seek: (positionMs, isWanted = always) => withWakeAndRetry(isWanted, () => player.seekTo(positionMs)),
        // Only of use while music plays, and then Spotify is awake. Waking it
        // would put it on the screen just to tell it what comes later.
        queue: async (uri) => {
            await ensureConnected();
            await player.queue(toUri(uri));
        },
        pause: async () => {
            try {
                await ensureConnected();
                await player.pause();
            } catch (err) {
                // The aim of pause is "not playing". A Spotify that cannot be
                // reached is not playing, and one that refuses because nothing
                // is playing is not either, so both count as done. Never wake
                // here: waking starts playback, the opposite of what was asked.
                if (isConnectionError(err) || isNothingToPause(err)) {
                    return;
                }
                throw err;
            }
        },
        peekPlayerState: async () => {
            try {
                return remote.isConnected() ? mapSdkPlayerState(await player.getPlayerState()) : null;
            } catch {
                return null;
            }
        },
        getPlayerState: async () => {
            try {
                await ensureConnected();
                return mapSdkPlayerState(await player.getPlayerState());
            } catch {
                return undefined;
            }
        },
    };
}
