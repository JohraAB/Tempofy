/** One size of a cover, as Spotify lists it. */
export interface CoverImage {
    url: string;
    width?: number | null;
}

// A playlist track as Tempofy uses it: the fields the Web API is asked for (see
// helpers/data.ts) plus the tempo.
export interface TrackObject {
    id: string;
    uri: string;
    name: string;
    artists: { name: string }[];
    /** The cover of its album, in a few sizes. */
    images?: CoverImage[];
    /** Track length in ms. The outro skip needs it. */
    duration_ms?: number;
    is_playable?: boolean;
    /** Beats per minute as a whole number, or null when unknown. */
    tempo: number | null;
}

/**
 * What the timer does when a part has played: nothing, go to the next track at
 * once (Auto-skip), or rest first (Auto-rest).
 */
export type TimerMode = 'off' | 'skip' | 'rest';

/** What plays when a rest of the timer is over. */
export type AfterRest = 'nextTrack' | 'sameTrack';

/** How the timer tells that it is about to change the music. */
export type SignalMode = 'off' | 'sound' | 'vibration' | 'both';

export interface TempoData {
    tempo: number,
    updatedAt: string,
    updatedBy: string
}

export interface PlayerState {
    isPaused: boolean;
    playbackPosition: number;
    track: {
        uri: string;
        name: string;
        duration: number;
        artist: { name: string };
        /** What `loadCover` of the Spotify context gets the cover by. */
        imageIdentifier?: string;
    };
}

export interface PlaybackControls {
    // `isWanted` tells whether a command still has work to do. Once it does
    // not, nothing more is started for it: it was replaced by another, or
    // Spotify was seen to have done it before it answered.
    playUri: (uri: string, isWanted?: () => boolean) => Promise<unknown>;
    pause: () => Promise<unknown>;
    resume: (isWanted?: () => boolean) => Promise<unknown>;
    skipToNext: (isWanted?: () => boolean) => Promise<unknown>;
    skipToPrevious: () => Promise<unknown>;
    seek: (positionMs: number, isWanted?: () => boolean) => Promise<unknown>;
    getPlayerState: () => Promise<PlayerState | undefined>;
    // The same, for asking on the side while another command waits for its
    // answer: it never connects or wakes Spotify. Null when it cannot be asked.
    peekPlayerState?: () => Promise<PlayerState | null>;
    // Add a track to Spotify's own playback queue. Experiment: seeding the next
    // track gives a hardware/remote skip-next a real target, since bare-URI
    // playback otherwise leaves Spotify with nothing to skip to.
    queue: (uri: string) => Promise<unknown>;
}

/** The ids of the tags of each track, by Spotify track id. A track without one is not there. */
export type TrackTags = Readonly<Record<string, readonly string[]>>;

/** The tempo data in Firebase, by Spotify track id. */
export type TempoMap = Record<string, TempoData>;
