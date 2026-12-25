import { stepsFromTempos } from '../patterns';
import { TempoPlan, planOrder } from '../tempoPlan';
import { track } from '../testing/harness';

const f1 = track('f1', 150);
const f2 = track('f2', 155);
const s1 = track('s1', 110);
const s2 = track('s2', 112);
const between = track('between', 130);
const unknown = track('unknown', null);
const tracks = [s1, s2, between, f1, f2, unknown];

const inOrder = { shuffle: false };

const take = (plan: TempoPlan, count: number) => {
    const taken: string[] = [];
    let before: string | undefined;
    for (let index = 0; index < count; index++) {
        const entry = plan.take(before);
        if (!entry) {
            break;
        }
        taken.push(`${entry.step}:${entry.track.id}`);
        before = entry.track.uri;
    }
    return taken;
};

describe('TempoPlan', () => {
    it('gives each step the tracks in its window, both ends included', () => {
        const plan = new TempoPlan(tracks, stepsFromTempos([150, 110]), 5, inOrder);

        expect(plan.stepCount).toBe(2);
        expect(plan.trackCounts()).toEqual([2, 2]);
        expect(plan.stepOf(f2)).toBe(0);
        expect(plan.stepOf(s1)).toBe(1);
        expect(plan.stepOf(between)).toBeNull();
        expect(plan.stepOf(unknown)).toBeNull();
        expect(plan.matching(tracks)).toEqual([s1, s2, f1, f2]);
    });

    it('takes one track per step in turn and starts over after the last step', () => {
        const plan = new TempoPlan(tracks, stepsFromTempos([150, 110]), 5, inOrder);

        expect(take(plan, 6)).toEqual(['0:f1', '1:s1', '0:f2', '1:s2', '0:f1', '1:s1']);
    });

    it('passes over a step with no tracks', () => {
        const plan = new TempoPlan(tracks, stepsFromTempos([150, 200, 110]), 5, inOrder);

        expect(plan.trackCounts()).toEqual([2, 0, 2]);
        expect(take(plan, 4)).toEqual(['0:f1', '2:s1', '0:f2', '2:s2']);
    });

    it('gives nothing when no step has a track', () => {
        const plan = new TempoPlan(tracks, stepsFromTempos([200, 210]), 5, inOrder);

        expect(plan.take()).toBeNull();
    });

    it('shuffles within a step, never across steps', () => {
        // This random source reverses a list of two.
        const plan = new TempoPlan(tracks, stepsFromTempos([150, 110]), 5, { shuffle: true, random: () => 0 });

        expect(take(plan, 4)).toEqual(['0:f2', '1:s2', '0:f1', '1:s1']);
    });

    it('does not give the track played just before when the step has another', () => {
        // Two steps with the same tempo share their tracks.
        const plan = new TempoPlan([f1, f2], stepsFromTempos([150, 150]), 5, inOrder);

        expect(take(plan, 4)).toEqual(['0:f1', '1:f2', '0:f1', '1:f2']);
    });

    it('steps of the same tempo go through their tracks together, none twice before all are played', () => {
        const f3 = { ...f2, id: 'f3', uri: 'spotify:track:f3' };
        const plan = new TempoPlan([s1, f1, f2, f3], stepsFromTempos([150, 110, 150]), 5, inOrder);

        expect(take(plan, 5)).toEqual(['0:f1', '1:s1', '2:f2', '0:f3', '1:s1']);
    });

    it('gives the same track again when it is the only one there is', () => {
        const plan = new TempoPlan([f1], stepsFromTempos([150, 150]), 5, inOrder);

        expect(take(plan, 3)).toEqual(['0:f1', '1:f1', '0:f1']);
    });

    it('continues after a given step, and from the first step after none', () => {
        const plan = new TempoPlan(tracks, stepsFromTempos([150, 110]), 5, inOrder);

        plan.goOnFrom({ track: f1, step: 0 });
        expect(plan.take()?.step).toBe(1);

        plan.goOnFrom(null);
        expect(plan.take()?.step).toBe(0);

        plan.goOnFrom({ track: s1, step: 1 });
        expect(plan.take()?.step).toBe(0);
    });

    it('does not give a track marked as played again in the same round', () => {
        const plan = new TempoPlan(tracks, stepsFromTempos([150, 110]), 5, inOrder);

        plan.markPlayed(f1.uri);
        plan.markPlayed(between.uri);

        expect(take(plan, 2)).toEqual(['0:f2', '1:s1']);
    });
});

describe('planOrder', () => {
    it('gives every track once, in the order the pattern plays them', () => {
        const order = planOrder(tracks, stepsFromTempos([150, 110]), 5);
        expect(order.map(entry => `${entry.step}:${entry.track.id}`)).toEqual(take(new TempoPlan(tracks, stepsFromTempos([150, 110]), 5, inOrder), 4));
    });

    it('goes on with the steps that have tracks left', () => {
        const order = planOrder([s1, s2, f1], stepsFromTempos([150, 110]), 5);
        expect(order.map(entry => entry.track.id)).toEqual(['f1', 's1', 's2']);
    });

    it('is empty when no track is at any tempo', () => {
        expect(planOrder(tracks, stepsFromTempos([200, 90]), 5)).toEqual([]);
    });
});

describe('steps with counts and tags', () => {
    const [a, b, c, d, e, f] = ['a', 'b', 'c', 'd', 'e', 'f'].map((id, index) => track(id, 90 + 10 * index));
    const all = [a, b, c, d, e, f, unknown];
    const step = (count: number, tag: string | null = null, tempo: number | null = null) => ({ count, tempo, tag });
    const planOf = (steps: ReturnType<typeof step>[], trackTags: Record<string, string[]>, options = {}) => (
        new TempoPlan(all, steps, 5, { ...inOrder, trackTags, ...options })
    );
    const slowFast = { a: ['slow'], b: ['slow'], c: ['slow'], d: ['fast'], e: ['fast'], f: ['blues'] };

    it('plays as many tracks as a step asks for, then goes on, and starts over from the top', () => {
        const plan = planOf([step(2, 'slow'), step(2, 'fast'), step(1, 'blues')], slowFast);
        expect(take(plan, 11)).toEqual(['0:a', '0:b', '1:d', '1:e', '2:f', '0:c', '0:a', '1:d', '1:e', '2:f', '0:b']);
    });

    it('tells which track of the step it is, and of how many', () => {
        const plan = planOf([step(2, 'slow'), step(4, 'fast')], slowFast);
        const places = [1, 2, 3, 4, 5].map(() => plan.take()).map(entry => `${entry?.visit?.length}/${entry?.turns}`);
        expect(places).toEqual(['1/2', '2/2', '1/2', '2/2', '1/2']);
    });

    it('plays each once when there are fewer than it asks for', () => {
        expect(take(planOf([step(5, 'fast'), step(1, 'blues')], slowFast), 6)).toEqual(['0:d', '0:e', '1:f', '0:d', '0:e', '1:f']);
    });

    it('passes over a step without tracks, with a tag that is not there, and a tag at another tempo', () => {
        expect(take(planOf([step(2, 'gone'), step(1, 'slow'), step(2, 'slow', 150), step(1, 'fast')], slowFast), 4)).toEqual(['1:a', '3:d', '1:b', '3:e']);
        expect(planOf([step(2, 'gone')], slowFast).take()).toBeNull();
    });

    it('takes a tempo and a tag together, and no unknown tempo then', () => {
        const tags = { a: ['x'], b: ['x'], unknown: ['x'] };
        expect(take(planOf([step(3, 'x', 100)], tags), 1)).toEqual(['0:b']);
        expect(take(planOf([step(3, 'x')], tags), 3)).toEqual(['0:a', '0:b', '0:unknown']);
        expect(planOf([step(1)], {}).trackCounts()).toEqual([7]);
    });

    it('plays a track that fits several steps for one of them, and it has had its turn in all', () => {
        const plan = planOf([step(1, 'x'), step(1, 'y')], { a: ['x', 'y'], b: ['x', 'y'], c: ['y'], d: ['x'] });
        expect(take(plan, 4)).toEqual(['0:a', '1:b', '0:d', '1:c']);
    });

    it('never gives a track twice in a row while there is another in the pattern', () => {
        const only = planOf([step(1, 'x'), step(1, 'x'), step(1, 'y')], { a: ['x'], b: ['y'] });
        expect(take(only, 4)).toEqual(['0:a', '2:b', '0:a', '2:b']);
        // Of its round only the one just played is left: it waits.
        const three = planOf([step(2, 'x')], { a: ['x'], b: ['x'], c: ['x'] }, { shuffle: true, random: () => 0 });
        const played = take(three, 40);
        expect(played.every((track, index) => track !== played[index - 1])).toBe(true);
        expect(new Set(played).size).toBe(3);
        expect(take(planOf([step(3, 'x')], { a: ['x'] }), 2)).toEqual(['0:a', '0:a']);
    });

    it('shuffles inside a step, never across steps', () => {
        const plan = planOf([step(3, 'slow'), step(2, 'fast')], slowFast, { shuffle: true, random: () => 0 });
        const played = take(plan, 5);
        expect(played.map(each => each[0])).toEqual(['0', '0', '0', '1', '1']);
        expect(played).not.toEqual(['0:a', '0:b', '0:c', '1:d', '1:e']);
        expect(new Set(played).size).toBe(5);
    });

    it('goes back to before a track was taken, also over the start of a new round', () => {
        const plan = planOf([step(2, 'slow'), step(2, 'fast')], slowFast);
        const first = plan.take()!;
        const taken = [1, 2, 3, 4, 5, 6].map(() => plan.take()!);
        plan.putBack(taken[0]);
        plan.putBack(first && taken[3]);
        expect(take(plan, 6)).toEqual(taken.map(entry => `${entry.step}:${entry.track.id}`));
    });

    it('takes in new tags without giving again what was played', () => {
        const plan = planOf([step(1, 'slow'), step(1, 'fast')], slowFast);
        take(plan, 2);
        plan.refill(all, { ...slowFast, a: ['fast'], f: ['slow'], b: [] });
        // a has been played, for the other step.
        expect(take(plan, 5)).toEqual(['0:c', '1:e', '0:f', '1:a', '0:c']);
    });

    it('lists each track once, as many per step as it asks for', () => {
        const order = planOrder(all, [step(2, 'slow'), step(1, 'fast'), step(1)], 5, slowFast);
        expect(order.map(entry => `${entry.step}:${entry.track.id}`)).toEqual(['0:a', '0:b', '1:d', '2:c', '1:e', '2:f', '2:unknown']);
        expect(planOrder(all, [step(1, 'gone')], 5, slowFast)).toEqual([]);
    });
});
