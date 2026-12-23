import { filterByTempo, shuffle } from '../helpers/trackSelection';
import { TrackObject } from '../helpers/types';

// The order of play under a tempo pattern: one track from each step in turn,
// then again from the first step. No React, no Spotify.

/** A track in the queue, with the pattern step it was taken for (null under one tempo). */
export interface PlanEntry {
    track: TrackObject;
    step: number | null;
}

export interface TempoPlanOptions {
    /** Play each step's tracks in a random order instead of the order they came in. */
    shuffle: boolean;
    /**
     * What a step does once every one of its tracks has been played: start
     * over (true), or be passed over like a step with no tracks (false).
     */
    restartExhaustedStep: boolean;
    random?: () => number;
}

interface Step {
    tempo: number;
    /** Every track of the step, in the order the tracks came in. */
    all: TrackObject[];
    /** The tracks still to play in this round of the step. */
    remaining: TrackObject[];
}

export class TempoPlan {
    private readonly steps: Step[];
    private readonly options: TempoPlanOptions;
    /** The step the next track is taken from. */
    private cursor = 0;

    /**
     * @param tracks  the playlist
     * @param tempos  the tempo of each step, in BPM
     * @param range   width of each step's window: a step matches `tempo` to
     *                `tempo + range`, both ends included, as the single tempo
     *                filter does
     */
    constructor(tracks: readonly TrackObject[], tempos: readonly number[], range: number, options: TempoPlanOptions) {
        this.options = options;
        this.steps = tempos.map((tempo) => {
            const all = filterByTempo(tracks, tempo, range);
            return { tempo, all, remaining: this.inOrder(all) };
        });
    }

    get stepCount(): number {
        return this.steps.length;
    }

    /** How many tracks each step has. */
    trackCounts(): number[] {
        return this.steps.map(step => step.all.length);
    }

    /** The first step whose window holds the track, or null when none does. */
    stepOf(track: TrackObject): number | null {
        const index = this.steps.findIndex(step => step.all.some(candidate => candidate.uri === track.uri));
        return index === -1 ? null : index;
    }

    /** Every track that some step matches, once each, in the order the tracks came in. */
    matching(tracks: readonly TrackObject[]): TrackObject[] {
        return tracks.filter(track => this.stepOf(track) !== null);
    }

    /** The track is playing or was just played: its step does not give it again this round. */
    markPlayed(track: TrackObject): void {
        const step = this.stepOf(track);
        if (step !== null) {
            this.steps[step].remaining = this.steps[step].remaining.filter(candidate => candidate.uri !== track.uri);
        }
    }

    /** Continues the pattern after `step`; null starts it from the first step. */
    continueAfter(step: number | null): void {
        this.cursor = step === null || step < 0 || step >= this.steps.length ? 0 : (step + 1) % this.steps.length;
    }

    /**
     * The next track of the pattern, or null when no step has one to give. A
     * step with no tracks is passed over. `avoidUri` is the track played just
     * before: it is not picked again straight away when the step has another.
     */
    take(avoidUri?: string): PlanEntry | null {
        const count = this.steps.length;
        for (let tried = 0; tried < count; tried++) {
            const index = (this.cursor + tried) % count;
            const step = this.steps[index];
            if (step.all.length === 0) {
                continue;
            }
            if (step.remaining.length === 0) {
                if (!this.options.restartExhaustedStep) {
                    continue;
                }
                step.remaining = this.inOrder(step.all);
            }
            const other = step.remaining.findIndex(track => track.uri !== avoidUri);
            const [track] = step.remaining.splice(other === -1 ? 0 : other, 1);
            this.cursor = (index + 1) % count;
            return { track, step: index };
        }
        return null;
    }

    private inOrder(tracks: readonly TrackObject[]): TrackObject[] {
        return this.options.shuffle ? shuffle([...tracks], this.options.random) : [...tracks];
    }
}
