// A playlist track as Tempofy uses it: the fields the Web API is asked for (see
// helpers/data.ts) plus the tempo.
export interface TrackObject {
    id: string;
    uri: string;
    name: string;
    artists: { name: string }[];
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
    };
}

export interface PlaybackControls {
    playUri: (uri: string) => Promise<unknown>;
    pause: () => Promise<unknown>;
    resume: () => Promise<unknown>;
    skipToNext: () => Promise<unknown>;
    skipToPrevious: () => Promise<unknown>;
    seek: (positionMs: number) => Promise<unknown>;
    getPlayerState: () => Promise<PlayerState | undefined>;
    // Add a track to Spotify's own playback queue. Experiment: seeding the next
    // track gives a hardware/remote skip-next a real target, since bare-URI
    // playback otherwise leaves Spotify with nothing to skip to.
    queue: (uri: string) => Promise<unknown>;
}

/** The tempo data in Firebase, by Spotify track id. */
export type TempoMap = Record<string, TempoData>;
