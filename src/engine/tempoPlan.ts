import { filterByStep, matchesStep, shuffle } from '../helpers/trackSelection';
import { TrackObject, TrackTags } from '../helpers/types';
import { PatternStep, isPlainPattern, tracksPerRound } from './patterns';

// The order of play under a pattern: the tracks of each step in turn, as many
// as the step asks for, then again from the first step. No React, no Spotify.

/** A track in the queue, with the pattern step it was taken for (null under one tempo). */
export interface PlanEntry {
    track: TrackObject;
    step: number | null;
    /** The step it was played for, also when `step` is null because the pattern has moved away from the track. */
    place?: number | null;
    /** The tracks of this visit to the step, by URI, up to and with this one. */
    visit?: readonly string[];
    /** How many tracks that visit has in all. */
    turns?: number;
    /** It has been on already, and Previous went back past it. */
    heard?: boolean;
}

/** Where a track stands in the pattern. */
export type PlanPlace = Required<Pick<PlanEntry, 'step' | 'place' | 'visit' | 'turns'>>;

export interface TempoPlanOptions {
    /** Play each step's tracks in a random order instead of the order they came in. */
    shuffle: boolean;
    random?: () => number;
    /** The tags of the tracks, with the parents of sub tags. */
    trackTags?: TrackTags;
}

const NO_TAGS: TrackTags = {};

/**
 * Every track that some step matches, once each, in the order a pattern played
 * from its first step comes to them. For a list on screen. While playing, a
 * step that has run out starts over, so its tracks come back sooner than here.
 */
export function planOrder(tracks: readonly TrackObject[], steps: readonly PatternStep[], range: number, trackTags: TrackTags = NO_TAGS): PlanEntry[] {
    const pools = steps.map(step => ({ tracks: filterByStep(tracks, step, range, trackTags), next: 0 }));
    const taken = new Set<string>();
    const order: PlanEntry[] = [];
    let found = true;
    while (found) {
        found = false;
        steps.forEach(({ count }, step) => {
            const pool = pools[step];
            for (let left = count; left > 0 && pool.next < pool.tracks.length; pool.next++) {
                const track = pool.tracks[pool.next];
                if (!taken.has(track.uri)) {
                    taken.add(track.uri);
                    order.push({ track, step });
                    found = true;
                    left--;
                }
            }
        });
    }
    return order;
}

/** The tracks of a step. Steps that ask for the same share one. */
interface Pool {
    /** Every track that fits, in the order the tracks came in. */
    all: TrackObject[];
    /** The same tracks in the order they are played in this round. */
    order: TrackObject[];
    /** When this round began: a track that was played since then has had its turn. */
    since: number;
    /** The orders of rounds that were drawn and then taken back, the first one first. The next rounds are played in these. */
    drawn: TrackObject[][];
}

interface Step extends PatternStep {
    pool: Pool;
}

/** What `take` changed, to take it back. */
interface Taken {
    entry: PlanEntry;
    visit: Visit | null;
    rounds: { pool: Pool; order: TrackObject[]; since: number }[];
    /** When the track was played before that. */
    played: number | undefined;
}

/** The step the pattern is at, and its tracks that have been taken since it came there. */
interface Visit {
    step: number;
    uris: readonly string[];
}

export class TempoPlan {
    /** What the tags were when the steps were last filled. */
    trackTags: TrackTags;
    private tracks: readonly TrackObject[];
    private readonly steps: Step[];
    private readonly range: number;
    private readonly options: TempoPlanOptions;
    private readonly isPlain: boolean;
    /** Null before the first step. */
    private visit: Visit | null = null;
    /** When each track was last played, by URI, counted in tracks. */
    private readonly played = new Map<string, number>();
    private clock = 0;
    /** The tracks that were taken, the last one at the end. */
    private readonly taken: Taken[] = [];

    /**
     * @param tracks  the playlist
     * @param steps   the steps of the pattern
     * @param range   width of each step's window: a step matches `tempo` to
     *                `tempo + range`, both ends included, as the single tempo
     *                filter does
     */
    constructor(tracks: readonly TrackObject[], steps: readonly PatternStep[], range: number, options: TempoPlanOptions) {
        this.tracks = tracks;
        this.range = range;
        this.options = options;
        this.trackTags = options.trackTags ?? NO_TAGS;
        this.isPlain = isPlainPattern(steps);
        this.steps = [];
        steps.forEach((step) => {
            const twin = this.steps.find(({ tempo, tag }) => tempo === step.tempo && tag === step.tag);
            const all = twin?.pool.all ?? this.fitting(step);
            this.steps.push({ ...step, pool: twin?.pool ?? { all, order: this.inOrder(all), since: 0, drawn: [] } });
        });
    }

    get stepCount(): number {
        return this.steps.length;
    }

    /** How many tracks one time through the pattern is, when every step has enough. */
    get roundLength(): number {
        return tracksPerRound(this.steps);
    }

    /** How many tracks each step has. */
    trackCounts(): number[] {
        return this.steps.map(({ pool }) => pool.all.length);
    }

    /** Whether it was made from these tracks, whatever is known better about them since. */
    isOf(tracks: readonly TrackObject[]): boolean {
        const known = new Set(this.tracks.map(({ id }) => id));
        return tracks.length === known.size && tracks.every(({ id }) => known.has(id));
    }

    /** Whether the step holds the track. */
    holds(step: number | null | undefined, track: TrackObject): boolean {
        return typeof step === 'number' && (this.steps[step]?.pool.all.some(({ uri }) => uri === track.uri) ?? false);
    }

    /**
     * The step that holds the track, or null when none does. When several do
     * it is `preferred` if that is one of them, else the first.
     */
    stepOf(track: TrackObject, preferred: number | null = null): number | null {
        if (this.holds(preferred, track)) {
            return preferred;
        }
        const index = this.steps.findIndex((_, step) => this.holds(step, track));
        return index === -1 ? null : index;
    }

    /**
     * Where a track that is on stands in this plan. When the pattern was only
     * `moved` to other tempos, the track keeps its place, whatever step has it
     * now. Otherwise it is looked for; in the step that it was played for
     * before, the visit goes on. `before` is the pattern from before.
     */
    locate(entry: PlanEntry, moved: boolean, before: readonly PatternStep[] = []): PlanPlace {
        const { track } = entry;
        const old = entry.step ?? entry.place ?? null;
        if (moved && old !== null) {
            return this.at(old, entry.visit ?? [track.uri], this.holds(old, track) ? old : null);
        }
        const step = this.stepOf(track, entry.step);
        if (step === null) {
            return { step, place: null, visit: [track.uri], turns: 1 };
        }
        const was = entry.step === null ? undefined : before[entry.step];
        const isSame = step === entry.step || (was?.tempo === this.steps[step].tempo && was.tag === this.steps[step].tag);
        return this.at(step, (isSame && entry.visit) || [track.uri]);
    }

    /** The place of a track that begins its visit to the step. */
    begin(track: TrackObject, step: number | null): PlanPlace {
        return step === null ? { step, place: null, visit: [track.uri], turns: 1 } : this.at(step, [track.uri]);
    }

    /** Every track that some step matches, once each, in the order the tracks came in. */
    matching(tracks: readonly TrackObject[]): TrackObject[] {
        const uris = new Set(this.steps.flatMap(({ pool }) => pool.all.map(({ uri }) => uri)));
        return tracks.filter(({ uri }) => uris.has(uri));
    }

    /** The tracks are playing or were just played: no step gives them again this round. */
    markPlayed(...uris: readonly string[]): void {
        uris.forEach(uri => this.played.set(uri, this.clock++));
    }

    /** Goes on after a track: with its step while that has more to play, else with the next one. No place: from the first step. */
    goOnFrom(at: PlanEntry | null | undefined): void {
        const step = at?.step ?? at?.place ?? null;
        this.visit = step === null || step >= this.steps.length ? null : { step, uris: at?.visit ?? (at ? [at.track.uri] : []) };
    }

    /**
     * The next track of the pattern, or null when no step has any. A step with
     * no tracks is passed over, and one that has played them all starts over.
     * `avoidUri` is the track played just before. It does not come again when
     * there is another: in the step, or else in the pattern. `announcedUri` is
     * the track that was said to be next before tags changed. Under Shuffle it
     * goes before others of its step.
     */
    take(avoidUri?: string, announcedUri?: string): PlanEntry | null {
        const next = this.nextStep(avoidUri);
        if (!next) {
            return null;
        }
        const { pool } = this.steps[next.step];
        const { visit } = this;
        const rounds = this.steps.map(step => ({ pool: step.pool, order: step.pool.order, since: step.pool.since }));
        const isFree = ({ uri }: TrackObject) => uri !== avoidUri && !next.uris.includes(uri);
        const isToCome = ({ uri }: TrackObject) => (this.played.get(uri) ?? -1) < pool.since;
        const announced = this.options.shuffle ? pool.order.find(each => each.uri === announcedUri && isFree(each)) : undefined;
        // It can have been the first of a round that was taken back.
        const beginsRound = announced !== undefined && !isToCome(announced) && pool.drawn.length > 0;
        let track = beginsRound ? undefined : pool.order.find(each => each === announced && isToCome(each))
            ?? pool.order.find(each => isFree(each) && isToCome(each));
        if (!track) {
            pool.order = pool.drawn.shift() ?? this.inOrder(pool.all);
            pool.since = this.clock;
            track = (beginsRound ? announced : pool.order.find(isFree)) ?? pool.order[0];
        }
        this.visit = { step: next.step, uris: [...next.uris, track.uri] };
        const entry: PlanEntry = { track, ...this.at(next.step, this.visit.uris) };
        this.taken.push({ entry, visit, rounds, played: this.played.get(track.uri) });
        this.markPlayed(track.uri);
        return entry;
    }

    /** As if `entry`, and what was taken after it, had not been taken. */
    putBack(entry: PlanEntry): void {
        const at = this.taken.findIndex(taken => taken.entry === entry);
        if (at === -1) {
            return;
        }
        this.taken.splice(at).reverse().forEach(({ entry: { track }, visit, rounds, played }) => {
            this.visit = visit;
            rounds.forEach(({ pool, order, since }) => {
                if (pool.since !== since) {
                    pool.drawn.unshift(pool.order);
                    pool.order = order;
                    pool.since = since;
                }
            });
            if (played === undefined) {
                this.played.delete(track.uri);
            } else {
                this.played.set(track.uri, played);
            }
        });
    }

    /**
     * Takes in tags that were put on or taken off, and corrected tempos. What
     * has been played, and the place, stay. When that changes which tracks fit
     * a step, `toCome` and what was taken after it are put back.
     *
     * @returns whether it does
     */
    refill(tracks: readonly TrackObject[], trackTags: TrackTags, toCome?: PlanEntry): boolean {
        const place = new Map(this.tracks.map(({ id }, index) => [id, index]));
        this.tracks = [...tracks].sort((a, b) => (place.get(a.id) ?? place.size) - (place.get(b.id) ?? place.size));
        this.trackTags = trackTags;
        const pools = [...new Map(this.steps.map(step => [step.pool, this.fitting(step)]))];
        const isChanged = pools.some(([{ all }, fitting]) => all.length !== fitting.length || all.some(({ uri }, index) => uri !== fitting[index].uri));
        if (isChanged && toCome) {
            this.putBack(toCome);
        }
        pools.forEach(([pool, fitting]) => {
            pool.all = fitting;
            pool.order = this.renewed(pool.order, fitting);
            pool.drawn = pool.drawn.map(order => this.renewed(order, fitting));
        });
        return isChanged;
    }

    /** How many tracks the visit that is going on has now, for those of its tracks that are among `entries`. */
    recount(entries: readonly (PlanEntry | PlanPlace | null | undefined)[]): void {
        const { visit } = this;
        if (!visit) {
            return;
        }
        const { turns } = this.at(visit.step, visit.uris);
        entries.forEach((entry) => {
            if (entry && (entry.step ?? entry.place) === visit.step && entry.visit?.every((uri, index) => uri === visit.uris[index])) {
                entry.turns = turns;
            }
        });
    }

    private at(place: number, visit: readonly string[], step: number | null = place): PlanPlace {
        const { count, pool } = this.steps[place] ?? { count: 1, pool: { all: [] } };
        const others = pool.all.filter(({ uri }) => !visit.includes(uri)).length;
        return { step, place, visit, turns: Math.max(visit.length, Math.min(count, visit.length + others)) };
    }

    /** Which step the next track is taken from, and what its visit has played already. */
    private nextStep(avoidUri: string | undefined): Visit | null {
        const { steps, visit } = this;
        const here = visit && steps[visit.step];
        if (visit && here && visit.uris.length < here.count
            && here.pool.all.some(({ uri }) => uri !== avoidUri && !visit.uris.includes(uri))) {
            return visit;
        }
        const first = visit ? visit.step + 1 : 0;
        let onlyOne: Visit | null = null;
        for (let tried = 0; tried < steps.length; tried++) {
            const step = (first + tried) % steps.length;
            const { all } = steps[step].pool;
            if (all.length === 0) {
                continue;
            }
            // A pattern from version 5.0 plays a step's only track again, as it did there.
            if (this.isPlain || all.some(({ uri }) => uri !== avoidUri)) {
                return { step, uris: [] };
            }
            onlyOne ??= { step, uris: [] };
        }
        return onlyOne;
    }

    /** The order of a round with the tracks that fit now. Under Shuffle those that were in it keep their order, and the others get a place. */
    private renewed(before: readonly TrackObject[], fitting: TrackObject[]): TrackObject[] {
        if (!this.options.shuffle) {
            return fitting;
        }
        const byUri = new Map(fitting.map(track => [track.uri, track]));
        const order = before.flatMap(({ uri }) => byUri.get(uri) ?? []);
        const known = new Set(order.map(({ uri }) => uri));
        fitting.filter(({ uri }) => !known.has(uri)).forEach((track) => {
            order.splice(Math.floor((this.options.random ?? Math.random)() * (order.length + 1)), 0, track);
        });
        return order;
    }

    private fitting(step: PatternStep): TrackObject[] {
        return this.tracks.filter(track => matchesStep(track, step, this.range, this.trackTags));
    }

    private inOrder(tracks: readonly TrackObject[]): TrackObject[] {
        return this.options.shuffle ? shuffle([...tracks], this.options.random) : [...tracks];
    }
}
