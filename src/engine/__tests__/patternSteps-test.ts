import { TrackTags } from '../../helpers/types';
import { baseConfig, setup, sourceOf, track } from '../testing/harness';
import { PatternStep } from '../patterns';

// Steps with several tracks and with tags, in the engine: the place in the
// pattern has to hold whatever is pressed, and whatever is changed in class.

const step = (count: number, tag: string | null, tempo: number | null = null): PatternStep => ({ count, tempo, tag });
const [e1, e2, e3, h1, h2, b1, b2, none] = [
    track('e1', 90), track('e2', 92), track('e3', 94), track('h1', 115), track('h2', 117), track('b1', null), track('b2', 80), track('none', 130),
];
const all = [e1, e2, e3, h1, h2, b1, b2, none];
const tags: TrackTags = { e1: ['easy'], e2: ['easy'], e3: ['easy'], h1: ['hard'], h2: ['hard'], b1: ['blues'], b2: ['blues'] };
const steps = [step(2, 'easy', 90), step(2, 'hard', 115), step(1, 'blues')];
const configOf = (patternSteps: PatternStep[] = steps, trackTags: TrackTags = tags) => ({
    ...baseConfig, tempoMode: 'pattern' as const, patternSteps, trackTags,
});

const start = async (patternSteps = steps, trackTags = tags, options = {}) => {
    const ctx = setup({ config: configOf(patternSteps, trackTags), ...options });
    ctx.engine.playInOrder(sourceOf(all), null);
    await ctx.flush();
    const on = () => ctx.snapshot().currentTrack?.id;
    /** "e1 1.1/2": the track, its step, which of the step it is and of how many. */
    const place = () => {
        const at = ctx.snapshot().tempo.place;
        return `${on()} ${at ? `${at.index + 1}.${at.turn}/${at.turns}` : '-'}`;
    };
    const next = async () => {
        ctx.engine.next();
        await ctx.settleCue();
        return place();
    };
    const previous = async () => {
        ctx.engine.previous();
        await ctx.settleCue();
        return place();
    };
    const nexts = async (count: number) => {
        const played: string[] = [];
        for (let index = 0; index < count; index++) played.push(await next());
        return played;
    };
    const retag = (changed: TrackTags, to = patternSteps) => ctx.engine.configure(configOf(to, changed));
    const queue = () => ctx.snapshot().queue.map(({ id }) => id);
    return { ...ctx, on, place, next, previous, nexts, retag, queue };
};

beforeEach(() => {
    jest.useFakeTimers();
});

afterEach(() => {
    jest.useRealTimers();
});

it('plays the steps in turn, each with its number of tracks, and says where it is', async () => {
    const { place, nexts, snapshot } = await start();
    expect(place()).toBe('e1 1.1/2');
    expect(snapshot().tempo).toMatchObject({
        stepCount: 3, step: 0, current: 90, nextStep: 0, next: 90,
        place: { index: 0, turn: 1, turns: 2, step: steps[0] },
        nextPlace: { index: 0, turn: 2, turns: 2, step: steps[0] },
    });
    expect(await nexts(6)).toEqual(['e2 1.2/2', 'h1 2.1/2', 'h2 2.2/2', 'b1 3.1/1', 'e3 1.1/2', 'e1 1.2/2']);
    expect(snapshot().selection.listed.map(({ id }) => id)).toEqual(['e1', 'e2', 'e3', 'h1', 'h2', 'b1', 'b2']);
});

it('has no tempo to tell for a step with only a tag', async () => {
    const { snapshot, nexts } = await start();
    await nexts(4);
    expect(snapshot().tempo).toMatchObject({ step: 2, current: null, nextStep: 0, next: 90, place: { step: steps[2] } });
});

it('goes by the timer as by the button', async () => {
    const { place, advance, settleCue } = await start();
    await advance(35000);
    await settleCue();
    expect(place()).toBe('e2 1.2/2');
    await advance(35000);
    await settleCue();
    expect(place()).toBe('h1 2.1/2');
});

it('goes back with its step and place, and on in the same order', async () => {
    const { previous, nexts } = await start();
    await nexts(3);
    expect([await previous(), await previous()]).toEqual(['h1 2.1/2', 'e2 1.2/2']);
    expect(await nexts(3)).toEqual(['h1 2.1/2', 'h2 2.2/2', 'b1 3.1/1']);
});

it('shuffles within the steps only', async () => {
    const ctx = setup({ config: configOf(), random: () => 0 });
    ctx.engine.playShuffled(sourceOf(all), null);
    await ctx.flush();
    const played = [ctx.snapshot().tempo.place?.index];
    for (let index = 0; index < 4; index++) {
        ctx.engine.next();
        await ctx.settleCue();
        played.push(ctx.snapshot().tempo.place?.index);
    }
    expect(played).toEqual([0, 0, 1, 1, 2]);
});

it('starts at the step of a row that is tapped, as the first of that step', async () => {
    const { engine, flush, place, nexts } = await start();
    engine.selectTrack(h2, sourceOf(all), [], null, [e1, e2, h1, h2, b1, e3, b2], 1);
    await flush();
    expect(place()).toBe('h2 2.1/2');
    expect(await nexts(3)).toEqual(['h1 2.2/2', 'b1 3.1/1', 'e3 1.1/2']);
});

it('takes the step of the row when a track fits several', async () => {
    const { engine, flush, place, nexts } = await start([step(1, 'easy'), step(2, null, 90)]);
    engine.selectTrack(e2, sourceOf(all), [], null, all, 1);
    await flush();
    expect(place()).toBe('e2 2.1/2');
    expect(await nexts(2)).toEqual(['e3 2.2/2', 'e1 1.1/1']);
});

it('passes over what could not be played, and keeps the order', async () => {
    const { engine, player, flush, next, place, snapshot } = await start();
    player.fail('playUri', new Error('No'));
    engine.next();
    await flush();
    expect(snapshot().phase).toBe('error');
    expect(snapshot().tempo).toMatchObject({ place: { index: 0, turn: 2 }, nextPlace: { index: 1, turn: 1 } });
    player.succeed('playUri');
    expect(await next()).toBe('h1 2.1/2');
    expect(place()).toBe('h1 2.1/2');
});

it('brings the place back with undo', async () => {
    const { engine, flush, advance, nexts, place } = await start();
    await nexts(2);
    engine.selectTrack(none, sourceOf(all), [], null, all, null);
    await flush();
    engine.undo();
    await advance(1000);
    expect(place()).toBe('h1 2.1/2');
    expect(await nexts(2)).toEqual(['h2 2.2/2', 'b1 3.1/1']);
});

it('plays on when no track fits any step', async () => {
    const { engine, snapshot, queue, next, nexts } = await start();
    const before = queue();
    engine.configure(configOf([step(2, 'gone')]));
    expect(snapshot().phase).toBe('playing');
    expect(snapshot().selection.listed).toEqual([]);
    expect(queue()).toEqual(before);
    expect(await next()).toBe('e2 -');
    expect((await nexts(8)).every(each => each.endsWith('-'))).toBe(true);
});

it('plays nothing with Play when no track fits any step', async () => {
    const ctx = setup({ config: configOf([step(2, 'gone')]) });
    ctx.engine.playInOrder(sourceOf(all), null);
    await ctx.flush();
    expect(ctx.player.calls).toEqual([]);
});

describe('changed in class', () => {
    it('keeps its place when only the tempos are moved', async () => {
        const { engine, snapshot, place, next, nexts } = await start([step(3, null, 90), step(1, 'blues')]);
        await next();
        engine.configure(configOf([step(3, null, 89), step(1, 'blues')]));
        expect(place()).toBe('e2 1.2/3');
        expect(snapshot().tempo.nextPlace).toMatchObject({ index: 0, turn: 3, turns: 3 });
        // Not one that this step has played already.
        expect(await nexts(2)).toEqual(['e3 1.3/3', 'b1 2.1/1']);
    });

    it('stays in the step, also when that is somewhere else now', async () => {
        const { engine, place, next, nexts } = await start();
        await next();
        engine.configure(configOf([steps[1], steps[0], steps[2]]));
        expect(place()).toBe('e2 2.2/2');
        expect(await nexts(2)).toEqual(['b1 3.1/1', 'h1 1.1/2']);
    });

    it('goes on in a step that got more tracks, and leaves one that got fewer', async () => {
        const { engine, place, next } = await start();
        await next();
        engine.configure(configOf([step(3, 'easy', 90), steps[1], steps[2]]));
        expect(place()).toBe('e2 1.2/3');
        engine.configure(configOf([step(1, 'easy', 90), steps[1], steps[2]]));
        expect(await next()).toBe('h1 2.1/2');
    });

    it('starts from the top when no step has the track any more', async () => {
        const { engine, place, next } = await start();
        engine.configure(configOf([steps[1], steps[2]]));
        expect(place()).toBe('e1 -');
        expect(await next()).toBe('h1 1.1/2');
    });

    it('does not mind the tempo range when no step has a tempo', async () => {
        const { engine, snapshot, next } = await start([step(1, 'easy'), step(1, 'blues')]);
        await next();
        engine.configure({ ...configOf([step(1, 'easy'), step(1, 'blues')]), bpmRange: 9 });
        expect(snapshot().canSkipPrevious).toBe(true);
    });
});

describe('tags put on and taken off in class', () => {
    it('leaves the music and the queue alone when the tags are of other tracks', async () => {
        const { player, retag, queue, place, flush, snapshot } = await start();
        const [before, calls] = [queue(), player.calls.length];
        retag({ ...tags, none: ['other'] });
        await flush();
        expect(queue()).toEqual(before);
        expect(player.calls).toHaveLength(calls);
        expect([place(), snapshot().phase]).toEqual(['e1 1.1/2', 'playing']);
    });

    it('keeps the way back, the place and what has been played', async () => {
        const { retag, nexts, previous, snapshot, place } = await start();
        await nexts(2);
        retag({ ...tags, none: ['blues'], b1: [] });
        expect(place()).toBe('h1 2.1/2');
        expect(snapshot().canSkipPrevious).toBe(true);
        // e1 and e2 have been played: e3 comes first when its step does.
        expect(await nexts(3)).toEqual(['h2 2.2/2', 'b2 3.1/1', 'e3 1.1/2']);
        expect([await previous(), await previous(), await previous(), await previous()]).toEqual(['b2 3.1/1', 'h2 2.2/2', 'h1 2.1/2', 'e2 1.2/2']);
    });

    it('takes in a track for the step that is on', async () => {
        const { retag, place, next } = await start([step(2, 'x'), step(1, 'blues')], { ...tags, e1: ['x'] });
        expect(place()).toBe('e1 1.1/1');
        retag({ ...tags, e1: ['x'], h1: ['x'] });
        expect(place()).toBe('e1 1.1/2');
        expect(await next()).toBe('h1 1.2/2');
    });

    it('lets a track that lost its tag play on in its place, and does not come back to it', async () => {
        const { retag, place, nexts } = await start();
        retag({ ...tags, e1: [] });
        expect(place()).toBe('e1 1.1/2');
        expect(await nexts(6)).toEqual(['e2 1.2/2', 'h1 2.1/2', 'h2 2.2/2', 'b1 3.1/1', 'e3 1.1/2', 'e2 1.2/2']);
    });

    it('goes on to the track that was left with Previous, or past it when it lost its tag', async () => {
        const { retag, nexts, previous, next } = await start();
        await nexts(2);
        await previous();
        retag({ ...tags, none: ['easy'] });
        expect(await next()).toBe('h1 2.1/2');
        await previous();
        retag({ ...tags, h1: [] });
        expect(await nexts(2)).toEqual(['h2 2.1/1', 'b1 3.1/1']);
    });

    it('does not stop a track that is on its way, whichever way it goes', async () => {
        const { engine, player, retag, flush, settleCue, place, next, nexts } = await start();
        await nexts(1);
        let release = player.hold('playUri');
        engine.next();
        await flush();
        retag({ ...tags, h1: [], none: ['blues'] });
        release();
        await settleCue();
        // It was alone in its step with h2, which now is what is left of it.
        expect(place()).toMatch(/^h1 2\.1/);
        release = player.hold('playUri');
        engine.previous();
        await flush();
        retag(tags);
        release();
        await settleCue();
        expect(place()).toBe('e2 1.2/2');
        expect(await next()).toMatch(/^h1 2\.1/);
    });

    it('goes on where it was after the last tag was off for a moment', async () => {
        const { retag, nexts, place, previous, queue, snapshot } = await start([step(2, 'easy'), step(1, 'blues')]);
        await nexts(3);
        expect(place()).toBe('e3 1.1/2');
        retag({});
        expect(snapshot().selection.listed).toEqual([]);
        expect(queue().length).toBeGreaterThan(1);
        retag(tags);
        expect(place()).toBe('e3 1.1/2');
        expect(await nexts(2)).toEqual(['e1 1.2/2', 'b2 2.1/1']);
        expect([await previous(), await previous(), await previous()]).toEqual(['e1 1.2/2', 'e3 1.1/2', 'b1 2.1/1']);
    });

    it('begins the pattern when the first track gets its tag', async () => {
        const { engine, retag, next, previous, snapshot } = await start([step(1, null, 90)]);
        await next();
        engine.configure(configOf([step(1, 'new')]));
        expect(snapshot().selection.listed).toEqual([]);
        await next();
        const { currentTrack } = snapshot();
        retag({ h1: ['new'], h2: ['new'] }, [step(1, 'new')]);
        expect(await next()).toBe('h1 1.1/1');
        expect((await previous()).split(' ')[0]).toBe(currentTrack?.id);
    });

    it('counts for what undo brings back', async () => {
        const { engine, flush, advance, retag, snapshot, place, nexts } = await start();
        engine.selectTrack(none, sourceOf(all), [], null, all, null);
        await flush();
        retag({ ...tags, e2: [] });
        expect(snapshot().undo?.track).toBe(e1);
        engine.undo();
        await advance(1000);
        expect(place()).toBe('e1 1.1/2');
        expect(await nexts(2)).toEqual(['e3 1.2/2', 'h1 2.1/2']);
    });

    it('starts the pattern with undo when tracks got their tag since', async () => {
        const { engine, flush, advance, retag, place, nexts } = await start();
        const wanted = [step(2, 'new'), step(1, 'other')];
        engine.configure(configOf(wanted));
        engine.selectTrack(none, sourceOf(all), [], null, all, null);
        await flush();
        retag({ e2: ['new'], e3: ['new'], h1: ['other'] }, wanted);
        engine.undo();
        await advance(1000);
        expect(place()).toBe('e1 -');
        expect(await nexts(3)).toEqual(['e2 1.1/2', 'e3 1.2/2', 'h1 2.1/1']);
    });

    it('goes on in its place with undo when the tags came back since', async () => {
        const { engine, flush, advance, retag, place, nexts } = await start();
        await nexts(1);
        retag({});
        engine.selectTrack(none, sourceOf(all), [], null, all, null);
        await flush();
        retag(tags);
        engine.undo();
        await advance(1000);
        expect(place()).toBe('e2 1.2/2');
        expect(await nexts(4)).toEqual(['h1 2.1/2', 'h2 2.2/2', 'b1 3.1/1', 'e3 1.1/2']);
    });

    it('goes back without the places of a pattern from before', async () => {
        const { engine, retag, nexts, previous, next } = await start();
        await nexts(3);
        const other = [step(1, 'new'), step(2, 'other')];
        engine.configure(configOf(other));
        retag({ b1: ['new'], b2: ['other'], h1: ['other'] }, other);
        expect([await previous(), await previous()]).toEqual(['h1 2.1/2', 'e2 -']);
        expect((await next()).split(' ')[0]).toBe('h1');
    });

    describe('under Shuffle', () => {
        const pairs = [e1, h1, e2, h2, e3, b1];
        const xy: TrackTags = { e1: ['x'], e2: ['x'], e3: ['x'], h1: ['y'], h2: ['y'], b1: ['y'] };
        const each = [step(1, 'x'), step(1, 'y')];
        const shuffled = async (seed: number) => {
            const random = () => {
                seed = (seed * 16807) % 2147483647;
                return (seed - 1) / 2147483646;
            };
            random();
            const ctx = setup({ config: configOf(each, xy), random });
            ctx.engine.playShuffled(sourceOf(pairs), null);
            await ctx.flush();
            const queue = () => ctx.snapshot().queue.map(({ id }) => id);
            const next = async () => {
                ctx.engine.next();
                await ctx.settleCue();
            };
            return { ...ctx, queue, next };
        };

        it('changes nothing for a tag that is not in the pattern', async () => {
            const { engine, queue, next, snapshot } = await shuffled(7919);
            for (let index = 0; index < 40; index++) {
                const [before, { revision }] = [queue(), snapshot().selection];
                engine.configure(configOf(each, { ...xy, none: ['z'], e1: ['x', `z${index}`] }));
                expect(queue()).toEqual(before);
                expect(snapshot().selection.revision).toBe(revision);
                await next();
            }
        });

        it('keeps the next track while that fits, also the first of a new round', async () => {
            for (let seed = 1; seed <= 20; seed++) {
                const { engine, queue, next, snapshot } = await shuffled(seed * 7919);
                for (let index = 0; index < 12; index++) {
                    const [before] = queue();
                    // Another track comes in, and goes again.
                    engine.configure(configOf(each, index % 2 === 0 ? { ...xy, e2: ['x', 'y'], h2: ['x', 'y'] } : xy));
                    const isOut = index % 2 === 1 && !xy[before].includes(each[snapshot().tempo.place?.index === 0 ? 1 : 0].tag ?? '');
                    if (!isOut) expect(queue()[0]).toBe(before);
                    await next();
                }
            }
        });

        it('keeps the order that was drawn when a track loses its tag', async () => {
            for (let seed = 1; seed <= 20; seed++) {
                const { engine, queue, next } = await shuffled(seed * 7919);
                for (let index = 0; index < seed % 6; index++) await next();
                const before = queue();
                // None of those to come.
                const other = pairs.find(({ id }) => !before.includes(id));
                engine.configure(configOf(each, { ...xy, [other?.id ?? '']: [] }));
                expect(queue()).toEqual(before);
            }
        });
    });

    it('takes a deleted tag away: its step is passed over', async () => {
        const { retag, nexts } = await start();
        retag({ ...tags, h1: [], h2: [] });
        expect(await nexts(4)).toEqual(['e2 1.2/2', 'b1 3.1/1', 'e3 1.1/2', 'e1 1.2/2']);
    });

    it('means nothing to a pattern without tags, or to one tempo', async () => {
        const { engine, snapshot, next } = await start([step(1, null, 90), step(1, null, 115)]);
        await next();
        const { revision } = snapshot().selection;
        engine.configure(configOf([step(1, null, 90), step(1, null, 115)], {}));
        expect(snapshot().selection.revision).toBe(revision);
        expect(snapshot().canSkipPrevious).toBe(true);
    });

    it('takes in a corrected tempo without losing the place', async () => {
        const { engine, nexts, place, snapshot } = await start();
        await nexts(2);
        engine.updateTracks(tracks => tracks.map(each => (each.id === 'h2' ? { ...each, tempo: 140 } : each)));
        expect(place()).toBe('h1 2.1/1');
        expect(snapshot().canSkipPrevious).toBe(true);
        expect(await nexts(2)).toEqual(['b1 3.1/1', 'e3 1.1/2']);
    });
});

describe('sub tags, as the map holds them', () => {
    // b1 is Blues/Jazz, b2 Blues, e1 both, h1 "Blues/blues".
    const sub: TrackTags = { b1: ['blues', 'jazz'], b2: ['blues'], e1: ['blues', 'jazz'], h1: ['blues', 'real'] };

    it('plays every sub tag under the tag above them, each track once', async () => {
        const { place, nexts } = await start([step(4, 'blues')], sub);
        expect([place(), ...await nexts(3)]).toEqual(['e1 1.1/4', 'h1 1.2/4', 'b1 1.3/4', 'b2 1.4/4']);
    });

    it('plays only its own for a sub tag', async () => {
        const { place, nexts } = await start([step(2, 'jazz'), step(1, 'real')], sub);
        expect([place(), ...await nexts(3)]).toEqual(['e1 1.1/2', 'b1 1.2/2', 'h1 2.1/1', 'e1 1.1/2']);
    });
});

it('has a right place after anything that is pressed or changed', async () => {
    // Small and fixed, so that a fault comes back every time.
    const numbers = (seed: number) => () => {
        seed = (seed * 16807) % 2147483647;
        return (seed - 1) / 2147483646;
    };
    const names = ['easy', 'hard', 'blues', 'gone', null];
    for (let seed = 1; seed <= 60; seed++) {
        const random = numbers(seed);
        const pick = <T>(items: readonly T[]): T => items[Math.floor(random() * items.length)];
        const anySteps = () => Array.from({ length: 1 + Math.floor(random() * 4) }, () => step(1 + Math.floor(random() * 3), pick(names), pick([null, null, 90, 115])));
        const anyTags = () => Object.fromEntries(all.map(({ id }) => [id, names.filter(name => name !== null && random() < 0.4) as string[]]));
        let config = configOf(anySteps(), anyTags());
        const ctx = setup({ config, random });
        ctx.engine.playInOrder(sourceOf(all), null);
        for (let press = 0; press < 40; press++) {
            const history = ctx.snapshot().canSkipPrevious;
            const { phase } = ctx.snapshot();
            const act = Math.floor(random() * 9);
            if (act <= 2) ctx.engine.next();
            else if (act === 3) ctx.engine.previous();
            else if (act === 4) ctx.engine.selectTrack(pick(all), sourceOf(all), [], null, all, 0);
            else if (act === 5) ctx.engine.undo();
            else if (act === 6) {
                config = { ...config, patternSteps: anySteps() };
                ctx.engine.configure(config);
            } else {
                config = { ...config, trackTags: anyTags() };
                ctx.engine.configure(config);
                expect(ctx.snapshot().canSkipPrevious).toBe(history);
                expect(ctx.snapshot().phase).toBe(phase);
            }
            if (random() < 0.7) await ctx.settleCue();
            const { tempo, queue, selection } = ctx.snapshot();
            for (const at of [tempo.place, tempo.nextPlace]) {
                if (!at) continue;
                expect(at.step).toBe(config.patternSteps[at.index]);
                expect(at.turn).toBeGreaterThanOrEqual(1);
                expect(at.turns).toBeGreaterThanOrEqual(at.turn);
            }
            if (selection.listed.length > 1 && ctx.snapshot().phase !== 'idle') expect(queue.length).toBeGreaterThan(1);
        }
        await ctx.advance(1000);
        ctx.engine.reset();
    }
});
