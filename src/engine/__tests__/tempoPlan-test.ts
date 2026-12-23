import { TempoPlan, planOrder } from '../tempoPlan';
import { track } from '../testing/harness';

const f1 = track('f1', 150);
const f2 = track('f2', 155);
const s1 = track('s1', 110);
const s2 = track('s2', 112);
const between = track('between', 130);
const unknown = track('unknown', null);
const tracks = [s1, s2, between, f1, f2, unknown];

const inOrder = { shuffle: false, restartExhaustedStep: true };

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
        const plan = new TempoPlan(tracks, [150, 110], 5, inOrder);

        expect(plan.stepCount).toBe(2);
        expect(plan.trackCounts()).toEqual([2, 2]);
        expect(plan.stepOf(f2)).toBe(0);
        expect(plan.stepOf(s1)).toBe(1);
        expect(plan.stepOf(between)).toBeNull();
        expect(plan.stepOf(unknown)).toBeNull();
        expect(plan.matching(tracks)).toEqual([s1, s2, f1, f2]);
    });

    it('takes one track per step in turn and starts over after the last step', () => {
        const plan = new TempoPlan(tracks, [150, 110], 5, inOrder);

        expect(take(plan, 6)).toEqual(['0:f1', '1:s1', '0:f2', '1:s2', '0:f1', '1:s1']);
    });

    it('passes over a step with no tracks', () => {
        const plan = new TempoPlan(tracks, [150, 200, 110], 5, inOrder);

        expect(plan.trackCounts()).toEqual([2, 0, 2]);
        expect(take(plan, 4)).toEqual(['0:f1', '2:s1', '0:f2', '2:s2']);
    });

    it('gives nothing when no step has a track', () => {
        const plan = new TempoPlan(tracks, [200, 210], 5, inOrder);

        expect(plan.take()).toBeNull();
    });

    it('with restartExhaustedStep off, a used-up step is passed over and the plan ends', () => {
        const plan = new TempoPlan([s1, f1, f2], [150, 110], 5, { shuffle: false, restartExhaustedStep: false });

        expect(take(plan, 9)).toEqual(['0:f1', '1:s1', '0:f2']);
        expect(plan.take()).toBeNull();
    });

    it('shuffles within a step, never across steps', () => {
        // This random source reverses a list of two.
        const plan = new TempoPlan(tracks, [150, 110], 5, { shuffle: true, restartExhaustedStep: true, random: () => 0 });

        expect(take(plan, 4)).toEqual(['0:f2', '1:s2', '0:f1', '1:s1']);
    });

    it('does not give the track played just before when the step has another', () => {
        // Two steps with the same tempo share their tracks.
        const plan = new TempoPlan([f1, f2], [150, 150], 5, inOrder);

        expect(take(plan, 4)).toEqual(['0:f1', '1:f2', '0:f1', '1:f2']);
    });

    it('steps of the same tempo go through their tracks together, none twice before all are played', () => {
        const f3 = { ...f2, id: 'f3', uri: 'spotify:track:f3' };
        const plan = new TempoPlan([s1, f1, f2, f3], [150, 110, 150], 5, inOrder);

        expect(take(plan, 5)).toEqual(['0:f1', '1:s1', '2:f2', '0:f3', '1:s1']);
    });

    it('gives the same track again when it is the only one there is', () => {
        const plan = new TempoPlan([f1], [150, 150], 5, inOrder);

        expect(take(plan, 3)).toEqual(['0:f1', '1:f1', '0:f1']);
    });

    it('continues after a given step, and from the first step after none', () => {
        const plan = new TempoPlan(tracks, [150, 110], 5, inOrder);

        plan.continueAfter(0);
        expect(plan.take()?.step).toBe(1);

        plan.continueAfter(null);
        expect(plan.take()?.step).toBe(0);

        plan.continueAfter(1);
        expect(plan.take()?.step).toBe(0);
    });

    it('does not give a track marked as played again in the same round', () => {
        const plan = new TempoPlan(tracks, [150, 110], 5, inOrder);

        plan.markPlayed(f1);
        plan.markPlayed(between);

        expect(take(plan, 2)).toEqual(['0:f2', '1:s1']);
    });
});

describe('planOrder', () => {
    it('gives every track once, in the order the pattern plays them', () => {
        const order = planOrder(tracks, [150, 110], 5);
        expect(order.map(entry => `${entry.step}:${entry.track.id}`)).toEqual(take(new TempoPlan(tracks, [150, 110], 5, inOrder), 4));
    });

    it('goes on with the steps that have tracks left', () => {
        const order = planOrder([s1, s2, f1], [150, 110], 5);
        expect(order.map(entry => entry.track.id)).toEqual(['f1', 's1', 's2']);
    });

    it('is empty when no track is at any tempo', () => {
        expect(planOrder(tracks, [200, 90], 5)).toEqual([]);
    });
});
