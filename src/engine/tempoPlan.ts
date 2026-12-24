import { filterByTempo, shuffle } from '../helpers/trackSelection';
import { TrackObject } from '../helpers/types';

// The order of play under a tempo pattern: one track from each step in turn,
// then again from the first step. No React, no Spotify.

/** A track in the queue, with the pattern step it was taken for (null under one tempo). */
export interface PlanEntry {
    track: TrackObject;
    step: number | null;
    /** The step it was played for, also when `step` is null because the pattern has moved away from the track. */
    place?: number | null;
}

export interface TempoPlanOptions {
    /** Play each step's tracks in a random order instead of the order they came in. */
    shuffle: boolean;
    random?: () => number;
}

/**
 * Every track that some step matches, once each, in the order a pattern played
 * from its first step comes to them. For a list on screen. While playing, a
 * step that has run out starts over, so its tracks come back sooner than here.
 */
export function planOrder(tracks: readonly TrackObject[], tempos: readonly number[], range: number): PlanEntry[] {
    const pools = new Map<number, { tracks: TrackObject[]; next: number }>();
    for (const tempo of tempos) {
        if (!pools.has(tempo)) {
            pools.set(tempo, { tracks: filterByTempo(tracks, tempo, range), next: 0 });
        }
    }
    const taken = new Set<string>();
    const order: PlanEntry[] = [];
    let found = true;
    while (found) {
        found = false;
        tempos.forEach((tempo, step) => {
            const pool = pools.get(tempo);
            if (!pool) return;
            while (pool.next < pool.tracks.length && taken.has(pool.tracks[pool.next].uri)) {
                pool.next++;
            }
            const track = pool.tracks[pool.next];
            if (track) {
                taken.add(track.uri);
                order.push({ track, step });
                found = true;
            }
        });
    }
    return order;
}

interface Step {
    tempo: number;
    /** Every track of the step, in the order the tracks came in. */
    all: TrackObject[];
    /** The tracks still to play in this round. Steps of the same tempo share one. */
    pool: { remaining: TrackObject[] };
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
        this.steps = [];
        tempos.forEach((tempo) => {
            const twin = this.steps.find(step => step.tempo === tempo);
            const all = twin?.all ?? filterByTempo(tracks, tempo, range);
            this.steps.push({ tempo, all, pool: twin?.pool ?? { remaining: this.inOrder(all) } });
        });
    }

    get stepCount(): number {
        return this.steps.length;
    }

    /** How many tracks each step has. */
    trackCounts(): number[] {
        return this.steps.map(step => step.all.length);
    }

    /**
     * The step whose window holds the track, or null when none does. When
     * several do it is `preferred` if that is one of them, else the first.
     */
    stepOf(track: TrackObject, preferred: number | null = null): number | null {
        const holds = (step: Step | undefined) => step?.all.some(candidate => candidate.uri === track.uri) ?? false;
        if (preferred !== null && holds(this.steps[preferred])) {
            return preferred;
        }
        const index = this.steps.findIndex(holds);
        return index === -1 ? null : index;
    }

    /**
     * Where a track that is on stands in this plan. When the pattern was only
     * moved to other tempos, the track keeps its place, whatever step has it now.
     */
    locate(entry: PlanEntry, moved: boolean): { step: number | null; place: number | null } {
        const place = entry.step ?? entry.place ?? null;
        if (moved && place !== null) {
            return { step: this.stepOf(entry.track, place) === place ? place : null, place };
        }
        const step = this.stepOf(entry.track, entry.step);
        return { step, place: step };
    }

    /** Every track that some step matches, once each, in the order the tracks came in. */
    matching(tracks: readonly TrackObject[]): TrackObject[] {
        return tracks.filter(track => this.stepOf(track) !== null);
    }

    /** The track is playing or was just played: no step gives it again this round. */
    markPlayed(track: TrackObject): void {
        this.steps.forEach(({ pool }) => {
            pool.remaining = pool.remaining.filter(candidate => candidate.uri !== track.uri);
        });
    }

    /** Continues the pattern after `step`; null starts it from the first step. */
    continueAfter(step: number | null): void {
        this.cursor = step === null || step < 0 || step >= this.steps.length ? 0 : (step + 1) % this.steps.length;
    }

    /**
     * The next track of the pattern, or null when no step has any. A step with
     * no tracks is passed over, and one that has played them all starts over. `avoidUri` is the track played just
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
            if (step.pool.remaining.length === 0) {
                step.pool.remaining = this.inOrder(step.all);
            }
            const track = step.pool.remaining.find(candidate => candidate.uri !== avoidUri) ?? step.pool.remaining[0];
            this.markPlayed(track);
            this.cursor = (index + 1) % count;
            return { track, step: index };
        }
        return null;
    }

    private inOrder(tracks: readonly TrackObject[]): TrackObject[] {
        return this.options.shuffle ? shuffle([...tracks], this.options.random) : [...tracks];
    }
}
