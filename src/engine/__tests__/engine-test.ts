import { stepsFromTempos } from '../patterns';
import { AfterRest, TimerMode } from '../../helpers/types';
import { CALL_ABANDON_MS, EngineConfig, QUEUE_AHEAD, QUEUE_AHEAD_MS, TRACK_CHANGE_GUARD_MS } from '../engine';
import { baseConfig, setup, sourceOf, track } from '../testing/harness';

const a = track('a');
const b = track('b');
const c = track('c');
const d = track('d');
/** Every timer that does something. */
const TIMERS: [TimerMode, AfterRest][] = [['skip', 'nextTrack'], ['rest', 'nextTrack'], ['rest', 'sameTrack']];
/** Both choices of what follows the rest. */
const RESTS: [string, AfterRest][] = [['the next track', 'nextTrack'], ['the same track', 'sameTrack']];
const all = sourceOf([a, b, c, d]);

/** An engine that has started track a, with b and c queued. */
/** The other order around a rest: the next track is cued when the rest is over. */
const REST_FIRST = { cueNextTrack: 'afterRest' } as const;

const playing = async (options: Parameters<typeof setup>[0] = {}) => {
    const ctx = setup(options);
    ctx.engine.selectTrack(a, all, [b, c]);
    await ctx.flush();
    return ctx;
};

beforeEach(() => {
    jest.useFakeTimers();
    jest.setSystemTime(new Date('2026-12-23T10:00:00Z'));
});

afterEach(() => {
    jest.useRealTimers();
});

describe('starting a track', () => {
    it('is idle before anything is played', () => {
        const { snapshot } = setup();

        expect(snapshot().phase).toBe('idle');
        expect(snapshot().currentTrack).toBeUndefined();
        expect(snapshot().countdown).toEqual({ endsAt: null, remaining: null, total: null, endsWith: null, timeIsUp: false });
        expect(snapshot().canSkipNext).toBe(false);
        expect(snapshot().canSkipPrevious).toBe(false);
    });

    it('goes idle → starting → playing when a track is picked', async () => {
        const { engine, player, flush, snapshot } = setup();
        const release = player.hold('playUri');

        engine.selectTrack(a, all, [b, c]);
        await flush();

        expect(snapshot().phase).toBe('starting');
        expect(snapshot().targetTrack).toBe(a);
        expect(snapshot().currentTrack).toBeUndefined();
        expect(snapshot().queue).toEqual([b, c]);

        release();
        await flush();

        expect(snapshot().phase).toBe('playing');
        expect(snapshot().currentTrack).toBe(a);
        expect(snapshot().targetTrack).toBeUndefined();
        expect(snapshot().nextTrack).toBe(b);
        // A picked track plays from its beginning: no pause, no seek.
        expect(player.calls).toEqual(['play a', 'queue b']);
    });

    it('starts the countdown at the full part and says what it ends with', async () => {
        const { snapshot } = await playing();

        expect(snapshot().countdown).toEqual({ endsAt: Date.now() + 30000, remaining: null, total: 30000, endsWith: 'restThenNext', timeIsUp: false });
    });

    it('ends the countdown at the outro when the track is shorter than a part', async () => {
        const short = track('short', 120, 20000);
        const { engine, flush, snapshot } = setup();

        engine.selectTrack(short, sourceOf([short, b]), [b]);
        await flush();

        // 20 s long, the last 5 s are never played.
        expect(snapshot().countdown.total).toBe(15000);
        expect(snapshot().countdown.endsWith).toBe('restThenNext');
    });

    it('"Play shuffle" plays the first of the matching tracks and queues the rest', async () => {
        const slow = track('slow', 100);
        const { engine, player, flush, snapshot } = setup();

        engine.playShuffled(sourceOf([slow, a, b]), 120);
        await flush();

        expect(player.calls[0]).toBe('play a');
        expect(snapshot().queue).toEqual([b, a, b]);
        expect(snapshot().selection).toMatchObject({ sourceId: 'playlist-1', tempo: 120, listed: [a, b] });
    });

    it('"Play shuffle" with nothing to play leaves what is playing and its queue alone', async () => {
        const { engine, player, flush, snapshot } = await playing();

        engine.playShuffled(all, 300);
        await flush();

        expect(snapshot().currentTrack).toBe(a);
        expect(snapshot().queue).toEqual([b, c]);
        expect(snapshot().selection.listed).toEqual([]);
        expect(player.callsOf('play')).toEqual(['play a']);
    });
});

describe('the countdown', () => {
    it('fires at the deadline, not a moment before', async () => {
        const { advance, snapshot } = await playing({ options: REST_FIRST });

        await advance(29999);
        expect(snapshot().phase).toBe('playing');

        await advance(1);
        expect(snapshot().phase).toBe('resting');
    });

    it('is decided by the clock: an early wake-up does nothing', async () => {
        const { engine, flush, snapshot } = await playing();

        engine.sync();
        await flush();

        expect(snapshot().phase).toBe('playing');
    });

    it('catches up after the app was in the background', async () => {
        const { engine, flush, snapshot } = await playing({ options: REST_FIRST });

        // Two minutes pass with no timer firing, as when the app is suspended.
        jest.setSystemTime(Date.now() + 120000);
        expect(snapshot().phase).toBe('playing');

        engine.sync();
        await flush();

        expect(snapshot().phase).toBe('resting');
    });

    it('stands still while paused and goes on from where it was', async () => {
        const { advance, report, snapshot } = await playing({ options: REST_FIRST });
        await advance(10000);

        report({ isPaused: true });
        expect(snapshot().phase).toBe('paused');
        expect(snapshot().countdown).toMatchObject({ endsAt: null, remaining: 20000 });

        await advance(60000);
        expect(snapshot().phase).toBe('paused');

        report({ isPaused: false });
        expect(snapshot().phase).toBe('playing');
        expect(snapshot().countdown).toMatchObject({ endsAt: Date.now() + 20000, remaining: null });

        await advance(19999);
        expect(snapshot().phase).toBe('playing');
        await advance(1);
        expect(snapshot().phase).toBe('resting');
    });

    it('with the timer off, goes round again and never skips or pauses', async () => {
        const { advance, player, snapshot } = await playing({ config: { timerMode: 'off' } });

        expect(snapshot().countdown.endsWith).toBe('repeat');
        await advance(30000);

        expect(snapshot().phase).toBe('playing');
        expect(snapshot().countdown).toMatchObject({ endsAt: Date.now() + 30000, total: 30000 });

        await advance(95000);
        expect(snapshot().phase).toBe('playing');
        expect(snapshot().currentTrack).toBe(a);
        // Nothing is put in Spotify's queue either: the track is to play out and stop.
        expect(player.calls).toEqual(['play a']);
    });
});

describe('skip mode: rest, then the next track', () => {
    it('goes playing → resting → introSkip → playing', async () => {
        const { advance, player, settleCue, snapshot } = await playing({ options: REST_FIRST });
        const phases: string[] = [];

        await advance(30000);
        phases.push(snapshot().phase);
        expect(snapshot().rest).toEqual({ endsAt: Date.now() + 5000, total: 5000, timeIsUp: false, index: 0, then: 'nextTrack', startsTrack: true, trackAfter: b });
        expect(snapshot().currentTrack).toBe(a);
        expect(snapshot().nextTrack).toBe(b);

        await advance(4999);
        expect(snapshot().phase).toBe('resting');

        await advance(1);
        phases.push(snapshot().phase);
        expect(snapshot().targetTrack).toBe(b);

        await settleCue();
        phases.push(snapshot().phase);

        expect(phases).toEqual(['resting', 'introSkip', 'playing']);
        expect(snapshot().currentTrack).toBe(b);
        expect(snapshot().queue).toEqual([c, ...all.tracks]);
        expect(snapshot().canSkipPrevious).toBe(true);
        expect(snapshot().countdown).toMatchObject({ endsAt: Date.now() + 30000, total: 30000 });
        // Default: the current track is paused, the rest is silent, and only
        // then is the next track cued past its intro.
        expect(player.calls).toEqual(['play a', 'queue b', 'pause', 'play b', 'pause', 'seek 15000', 'resume']);
    });

    it('plays the track that is first in the queue when the rest ends, not when it began', async () => {
        const fast = track('fast', 150);
        const { engine, advance, settleCue, snapshot } = await playing({ options: REST_FIRST });

        await advance(30000);
        engine.chooseTempo(150, sourceOf([a, b, c, fast]));
        await advance(5000);
        await settleCue();

        expect(snapshot().currentTrack).toBe(fast);
    });

    it('rests after the last track too, and then starts the first one', async () => {
        const { engine, advance, flush, player, settleCue, snapshot } = setup();
        engine.selectTrack(d, all, []);
        await flush();
        expect(snapshot()).toMatchObject({ nextTrack: a, countdown: { endsWith: 'restThenNext' } });

        await advance(30000);
        await settleCue();
        expect(snapshot()).toMatchObject({ phase: 'resting', rest: { startsTrack: true, trackAfter: a } });

        await advance(5000);
        await settleCue();
        expect(snapshot()).toMatchObject({ phase: 'playing', currentTrack: a, nextTrack: b });
        expect(player.callsOf('play')).toEqual(['play d', 'play a']);
    });

    it('still cues the next track when pausing for the rest fails', async () => {
        const { advance, player, settleCue, snapshot } = await playing();
        player.fail('pause', new Error('The request failed.'));

        await advance(35000);
        await settleCue();

        expect(snapshot().phase).toBe('playing');
        expect(snapshot().currentTrack).toBe(b);
    });
});

describe('where the next track is cued around a rest', () => {
    it("'afterRest': rest first, then cue", async () => {
        const { advance, player, settleCue, snapshot } = await playing({ options: { cueNextTrack: 'afterRest' } });

        await advance(30000);
        expect(snapshot().phase).toBe('resting');
        // During the rest the track that was playing is still the current one.
        expect(snapshot().currentTrack).toBe(a);
        expect(player.calls.slice(2)).toEqual(['pause']);

        await advance(5000);
        await settleCue();
        expect(player.calls.slice(2)).toEqual(['pause', 'play b', 'pause', 'seek 15000', 'resume']);
        expect(snapshot().phase).toBe('playing');
    });

    it("'atRestStart' (default): cue first, rest with the next track waiting at its intro, then resume", async () => {
        const { advance, player, settleCue, snapshot } = await playing({ options: { cueNextTrack: 'atRestStart' } });

        await advance(30000);
        expect(snapshot().phase).toBe('introSkip');
        await settleCue();

        expect(snapshot().phase).toBe('resting');
        // The next track is already the current one, paused at its intro.
        expect(snapshot().currentTrack).toBe(b);
        expect(snapshot().rest).toMatchObject({ total: 5000, then: 'resume' });
        expect(player.calls.slice(2)).toEqual(['play b', 'pause', 'seek 15000']);
        expect(player.state).toMatchObject({ uri: b.uri, isPaused: true, position: 15000 });

        await advance(4999);
        expect(snapshot().phase).toBe('resting');
        await advance(1);

        expect(snapshot().phase).toBe('playing');
        expect(player.calls.slice(2)).toEqual(['play b', 'pause', 'seek 15000', 'resume']);
        expect(snapshot().countdown).toMatchObject({ endsAt: Date.now() + 30000, total: 30000 });
    });

    it("'atRestStart': Next during the rest starts the track that is cued, not the one after it", async () => {
        const { engine, advance, flush, player, settleCue, snapshot } = await playing({ options: { cueNextTrack: 'atRestStart' } });
        await advance(30000);
        await settleCue();
        expect(snapshot().rest?.trackAfter).toBe(b);

        engine.next();
        await flush();

        expect(snapshot().phase).toBe('playing');
        expect(snapshot().currentTrack).toBe(b);
        expect(snapshot().queue).toEqual([c, ...all.tracks]);
        expect(player.callsOf('play')).toEqual(['play a', 'play b']);
        expect(snapshot().countdown).toMatchObject({ endsAt: Date.now() + 30000, total: 30000 });
    });

    it("'atRestStart': a longer rest keeps the cued track waiting", async () => {
        const { engine, advance, flush, player, settleCue, snapshot } = await playing({ options: { cueNextTrack: 'atRestStart' } });
        await advance(30000);
        await settleCue();

        engine.extendRest(15000);
        await flush();
        await advance(5000 + 15000 - 1);
        expect(snapshot().phase).toBe('resting');
        expect(player.callsOf('resume')).toEqual([]);

        await advance(1);
        expect(snapshot().phase).toBe('playing');
        expect(snapshot().currentTrack).toBe(b);
        expect(player.callsOf('play')).toEqual(['play a', 'play b']);
    });

    it("'atRestStart': taking over during the rest leaves the cued track paused", async () => {
        const { engine, advance, player, settleCue, snapshot } = await playing({ options: { cueNextTrack: 'atRestStart' } });
        await advance(30000);
        await settleCue();

        engine.holdRest();
        await advance(60000);

        expect(snapshot().phase).toBe('paused');
        expect(snapshot().currentTrack).toBe(b);
        expect(snapshot().countdown.remaining).toBe(30000);
        expect(player.callsOf('resume')).toEqual([]);
    });
});

describe('rest mode: rest, then the same track goes on', () => {
    const restMode = { config: { timerMode: 'rest', afterRest: 'sameTrack' } } as const;

    it('goes playing → resting → playing on the same track', async () => {
        const { advance, player, snapshot } = await playing(restMode);

        expect(snapshot().countdown.endsWith).toBe('restThenSame');
        await advance(30000);

        expect(snapshot().phase).toBe('resting');
        expect(snapshot().rest).toMatchObject({ total: 5000, then: 'resume' });

        player.state.position = 30000;
        await advance(5000);

        expect(snapshot().phase).toBe('playing');
        expect(snapshot().currentTrack).toBe(a);
        expect(player.calls).toEqual(['play a', 'queue b', 'pause', 'resume']);
        expect(snapshot().countdown).toMatchObject({ endsAt: Date.now() + 30000, total: 30000, endsWith: 'restThenSame' });
    });

    it('does not resume a track that is already playing when the rest ends', async () => {
        const { advance, player, snapshot } = await playing(restMode);
        await advance(30000);

        // Something else started it; the engine did not hear of it.
        player.state.isPaused = false;
        await advance(5000);

        expect(snapshot().phase).toBe('playing');
        expect(player.callsOf('resume')).toEqual([]);
    });

    it('moves on to the next track once the outro is reached, instead of resting into it', async () => {
        const medium = track('medium', 120, 40000);
        const { engine, advance, flush, player, settleCue, snapshot } = setup({ ...restMode, options: REST_FIRST });
        engine.selectTrack(medium, sourceOf([medium, b]), [b]);
        await flush();

        await advance(30000);
        player.state.position = 30000;
        player.state.duration = 50000;
        await advance(5000);

        // 50 s long with 5 s of outro: 15 s are left to play.
        expect(snapshot().countdown).toMatchObject({ total: 15000, endsWith: 'restThenNext' });

        await advance(15000);
        expect(snapshot().rest).toMatchObject({ then: 'nextTrack' });
        await advance(5000);
        await settleCue();

        expect(snapshot().currentTrack).toBe(b);
        expect(snapshot().phase).toBe('playing');
    });
});

describe('rest mode in a list of one track', () => {
    const restMode = { config: { timerMode: 'rest', afterRest: 'sameTrack' } } as const;
    const medium = track('medium', 120, 40000);

    it('the only track rests at its outro and starts over', async () => {
        const { engine, advance, flush, player, report, settleCue, snapshot } = setup(restMode);
        player.state.duration = 40000;
        engine.selectTrack(medium, sourceOf([medium]), []);
        await flush();
        report();
        await advance(30000);
        expect(snapshot()).toMatchObject({ phase: 'resting', rest: { startsTrack: false } });
        player.state.position = 30000;
        await advance(5000);
        report();
        expect(snapshot()).toMatchObject({ phase: 'playing', countdown: { endsWith: 'restThenNext' } });
        await advance(5000);
        for (let round = 0; round < 3; round++) {
            await settleCue();
            expect(snapshot()).toMatchObject({ phase: 'resting', rest: { startsTrack: true, trackAfter: medium } });
            await advance(5000);
            report();
            expect(snapshot()).toMatchObject({ phase: 'playing', currentTrack: medium, nextTrack: medium });
            expect(player.state).toMatchObject({ uri: medium.uri, isPaused: false, position: 15000 });
            await advance(20000);
        }
    });
});

describe('with the timer off', () => {
    const off = { config: { timerMode: 'off' } } as const;
    const LENGTH = 200000;
    type Ctx = ReturnType<typeof setup>;

    /** Spotify plays on: `ms` pass, and at the end of a track it takes the next from its queue, or stops. */
    const playOn = async (ctx: Ctx, ms: number, { reports = true, running = true } = {}) => {
        const { player, advance, report } = ctx;
        for (let left = ms; left > 0; left -= 500) {
            if (running) await advance(500);
            else jest.setSystemTime(Date.now() + 500);
            if (player.state.isPaused) continue;
            player.state.position += 500;
            if (player.state.position >= LENGTH) {
                const next = player.queued.shift();
                Object.assign(player.state, next ? { uri: next, position: 0 } : { isPaused: true, position: 0 });
                if (reports) report();
            }
        }
        if (reports) report();
    };

    const started = async (tracks = all, first = 0, options: Parameters<typeof setup>[0] = {}) => {
        const ctx = setup({ ...options, config: { ...off.config, ...options.config } });
        ctx.engine.selectTrack(tracks.tracks[first], tracks, tracks.tracks.slice(first + 1));
        await ctx.flush();
        ctx.report();
        return ctx;
    };
    const onNow = (ctx: Ctx) => ctx.snapshot().currentTrack?.id;

    it('plays track after track, whole, by way of Spotify\'s own queue, and round again', async () => {
        const ctx = await started();
        await playOn(ctx, 179000);
        expect(ctx.player.calls).toEqual(['play a']);
        await playOn(ctx, 2000);
        expect(ctx.player.calls).toEqual(['play a', 'queue b']);

        await playOn(ctx, 20000);
        expect(ctx.snapshot()).toMatchObject({ phase: 'playing', currentTrack: b, nextTrack: c, canSkipPrevious: true });
        await playOn(ctx, 3 * LENGTH);
        // Never started, paused or moved by the engine.
        expect(ctx.player.calls).toEqual(['play a', 'queue b', 'queue c', 'queue d', 'queue a']);
        expect(onNow(ctx)).toBe('a');
        expect(ctx.player.maxInFlight()).toBe(1);
    });

    it('plays the only track of a list again', async () => {
        const ctx = await started(sourceOf([a]));
        await playOn(ctx, 3 * LENGTH + 5000);
        expect(ctx.player.calls).toEqual(['play a', 'queue a', 'queue a', 'queue a']);
        expect(ctx.snapshot()).toMatchObject({ phase: 'playing', currentTrack: a, nextTrack: a });
    });

    it('goes on in the order of the steps of a tempo pattern', async () => {
        const fast = [track('f1', 150), track('f2', 151)];
        const slow = [track('s1', 110), track('s2', 111)];
        const ctx = await started(sourceOf([...fast, ...slow]), 0, { config: { tempoMode: 'pattern', patternSteps: stepsFromTempos([150, 110]) } });
        const seen = [onNow(ctx)];
        for (let count = 0; count < 4; count++) {
            await playOn(ctx, LENGTH);
            seen.push(onNow(ctx));
        }
        expect(seen).toEqual(['f1', 's1', 'f2', 's2', 'f1']);
        expect(ctx.player.callsOf('play')).toEqual(['play f1']);
    });

    it('takes a tempo that is chosen before the last moments without leaving an old track in the queue', async () => {
        const list = sourceOf([track('x', 110), track('y', 110), track('z', 150)]);
        const ctx = await started(list);
        await playOn(ctx, 100000);
        ctx.engine.setTempo(150);
        await playOn(ctx, 105000);
        expect(ctx.player.calls).toEqual(['play x', 'queue z']);
        expect(onNow(ctx)).toBe('z');
    });

    it('starts the right track itself, just before the end, when another one waits in the queue', async () => {
        const list = sourceOf([track('x', 110), track('y', 110), track('z', 150), track('z2', 150)]);
        const ctx = await started(list);
        await playOn(ctx, 190000);
        expect(ctx.player.queued).toEqual(['spotify:track:y']);
        ctx.engine.setTempo(150);
        await playOn(ctx, 8500);
        expect(onNow(ctx)).toBe('x');
        await playOn(ctx, 1000);
        expect(onNow(ctx)).toBe('z');
        // Whole: from its beginning. The old one is skipped past, so that it does not come later.
        expect(ctx.player.calls).toEqual(['play x', 'queue y', 'skip', 'play z']);
        expect(ctx.player.queued).toEqual([]);
        await playOn(ctx, LENGTH);
        expect(onNow(ctx)).toBe('z2');
        expect(ctx.player.callsOf('play')).toEqual(['play x', 'play z']);
    });

    it('starts the next track itself when it could not be queued', async () => {
        const ctx = await started();
        ctx.player.fail('queue', new Error('No'));
        await playOn(ctx, 200000);
        expect(ctx.snapshot()).toMatchObject({ phase: 'playing', currentTrack: b });
        expect(ctx.player.callsOf('play')).toEqual(['play a', 'play b']);
        expect(ctx.player.callsOf('seek')).toEqual([]);
    });

    it('starts the next track when Spotify stopped at the end after all', async () => {
        const ctx = await started();
        await playOn(ctx, 190000);
        // It says it is queued, and Spotify does not have it.
        ctx.player.queued.length = 0;
        await playOn(ctx, 15000);
        expect(ctx.snapshot()).toMatchObject({ phase: 'playing', currentTrack: b });
        expect(ctx.player.callsOf('play')).toEqual(['play a', 'play b']);
    });

    it('goes to our own next track when Spotify goes on with something else', async () => {
        const ctx = await started();
        await playOn(ctx, 190000);
        ctx.player.queued.unshift('spotify:track:other');
        await playOn(ctx, 15000);
        expect(ctx.snapshot()).toMatchObject({ phase: 'playing', currentTrack: b });
        expect(ctx.player.calls).toEqual(['play a', 'queue b', 'skip', 'play b']);
        expect(ctx.player.queued).toEqual([]);
    });

    it('asks Spotify when no report of the change came', async () => {
        const ctx = await started();
        await playOn(ctx, 190000);
        await playOn(ctx, 13000, { reports: false });
        expect(ctx.snapshot()).toMatchObject({ phase: 'playing', currentTrack: b });
        expect(ctx.player.calls).toEqual(['play a', 'queue b']);
    });

    it('is paused when somebody pauses near the end, and goes on from there', async () => {
        const ctx = await started();
        await playOn(ctx, 199000);
        ctx.report({ isPaused: true });
        await playOn(ctx, 60000);
        expect(ctx.snapshot()).toMatchObject({ phase: 'paused', currentTrack: a });
        ctx.report({ isPaused: false });
        await playOn(ctx, 5000);
        expect(ctx.snapshot()).toMatchObject({ phase: 'playing', currentTrack: b });
        expect(ctx.player.callsOf('play')).toEqual(['play a']);
    });

    it('Next skips the intro, also of the track that waits in the queue, and does not play that one twice', async () => {
        const ctx = await started();
        await playOn(ctx, 185000);
        ctx.engine.next();
        await ctx.settleCue();
        ctx.report();
        expect(ctx.snapshot()).toMatchObject({ phase: 'playing', currentTrack: b });
        expect(ctx.player.calls).toEqual(['play a', 'queue b', 'skip', 'pause', 'seek 15000', 'resume']);
        expect(ctx.player.queued).toEqual([]);
        await playOn(ctx, LENGTH);
        expect(onNow(ctx)).toBe('c');
        expect(ctx.player.callsOf('play')).toEqual(['play a']);
    });

    it('Next plays our track when the skip led to something else', async () => {
        const ctx = await started();
        await playOn(ctx, 185000);
        ctx.player.queued.unshift('spotify:track:other');
        ctx.engine.next();
        await ctx.settleCue();
        ctx.report();
        expect(ctx.snapshot()).toMatchObject({ phase: 'playing', currentTrack: b });
        expect(ctx.player.state.uri).toBe(b.uri);
        expect(ctx.player.calls.slice(2, 4)).toEqual(['skip', 'play b']);
    });

    it('stays on the track when somebody moves back in it near its end', async () => {
        const ctx = await started();
        await playOn(ctx, 198000);
        ctx.report({ position: 100000 });
        await ctx.flush();
        expect(ctx.snapshot()).toMatchObject({ phase: 'playing', currentTrack: a });
        expect(ctx.player.callsOf('play')).toEqual(['play a']);
        // And it still goes on at the end.
        await playOn(ctx, 101000);
        expect(ctx.snapshot()).toMatchObject({ phase: 'playing', currentTrack: b });
    });

    it('is paused near the end also when the music had stalled before', async () => {
        const ctx = await started();
        await playOn(ctx, 100000);
        await ctx.advance(4000);
        await playOn(ctx, 94000, { reports: false });
        ctx.report({ isPaused: true });
        await ctx.flush();
        expect(ctx.snapshot()).toMatchObject({ phase: 'paused', currentTrack: a });
        expect(ctx.player.callsOf('play')).toEqual(['play a']);
    });

    it('plays the track it started itself to its end when no report of it comes', async () => {
        const ctx = await started();
        ctx.player.fail('queue', new Error('No'));
        await playOn(ctx, 199500, { reports: false });
        expect(onNow(ctx)).toBe('b');
        await playOn(ctx, 60000, { reports: false });
        expect(onNow(ctx)).toBe('b');
        expect(ctx.player.callsOf('play')).toEqual(['play a', 'play b']);
    });

    it('leaves the music alone when Spotify fades over to the next track before the end', async () => {
        const ctx = await started();
        await playOn(ctx, 190000);
        ctx.report({ uri: ctx.player.queued.shift(), position: 0 });
        await ctx.flush();
        expect(ctx.snapshot()).toMatchObject({ phase: 'playing', currentTrack: b });
        expect(ctx.player.calls).toEqual(['play a', 'queue b']);
    });

    it('a Next on a headset skips the intro', async () => {
        const ctx = await started();
        await playOn(ctx, 185000);
        ctx.report({ uri: ctx.player.queued.shift(), position: 0 });
        await ctx.flush();
        expect(ctx.snapshot()).toMatchObject({ phase: 'playing', currentTrack: b });
        expect(ctx.player.calls).toEqual(['play a', 'queue b', 'seek 15000']);
    });

    describe('while the app is not on the screen', () => {
        const AHEAD = Math.ceil(QUEUE_AHEAD_MS / LENGTH);
        const waiting = (ctx: Ctx) => ctx.player.queued.map(uri => uri.split(':')[2]);
        /** The phone is locked: nothing of ours runs, and no report comes. */
        const locked = async (ctx: Ctx, ms: number) => {
            ctx.engine.leave();
            await ctx.flush();
            await playOn(ctx, ms, { reports: false, running: false });
        };

        it('gives Spotify the tracks to go on with, once', async () => {
            const ctx = await started();
            await playOn(ctx, 10000);
            await locked(ctx, 1000);
            const names = ['b', 'c', 'd', 'a', 'b', 'c', 'd', 'a', 'b', 'c', 'd', 'a', 'b', 'c'];
            expect(names).toHaveLength(AHEAD);
            expect(waiting(ctx)).toEqual(names);
            ctx.engine.sync();
            await locked(ctx, 1000);
            expect(ctx.player.queued).toHaveLength(AHEAD);
        });

        it('gives it no more than so many when they are short', async () => {
            const ctx = await started(sourceOf([track('s1', 120, 60000), track('s2', 120, 60000)]));
            await locked(ctx, 1000);
            expect(ctx.player.queued).toHaveLength(QUEUE_AHEAD);
        });

        it('gives it all of them also when the hidden round ends meanwhile', async () => {
            const ctx = await started();
            await playOn(ctx, 29500);
            const { queue } = ctx.player.controls;
            ctx.player.controls.queue = async (uri) => {
                await new Promise(resolve => setTimeout(resolve, 100));
                return queue(uri);
            };
            ctx.engine.leave();
            await playOn(ctx, 5000, { reports: false });
            expect(ctx.player.queued).toHaveLength(AHEAD);
        });

        it('gives it all of them also when a pause is still on its way', async () => {
            const ctx = await started();
            await playOn(ctx, 10000);
            const release = ctx.player.hold('pause');
            ctx.engine.pause();
            ctx.engine.leave();
            release();
            await ctx.advance(100);
            expect(ctx.player.queued).toHaveLength(AHEAD);
            expect(ctx.snapshot().phase).toBe('paused');
        });

        it('does not ask again and again when Spotify takes nothing', async () => {
            const ctx = await started();
            await playOn(ctx, 10000);
            ctx.player.fail('queue', new Error('No'));
            ctx.engine.leave();
            await playOn(ctx, 100000, { reports: false });
            expect(ctx.player.callsOf('queue')).toHaveLength(3);
        });

        describe.each(['sync', 'report', 'both'])('and is opened again (%s)', (how) => {
            const opened = async (ctx: Ctx) => {
                if (how !== 'report') ctx.engine.sync();
                if (how !== 'sync') ctx.report();
                await ctx.advance(100);
            };

            it('stays on a track that was paused for long on the lock screen', async () => {
                const ctx = await started();
                await playOn(ctx, 10000);
                await locked(ctx, 50000);
                ctx.player.state.isPaused = true;
                await playOn(ctx, 300000, { reports: false, running: false });
                ctx.player.state.isPaused = false;
                await playOn(ctx, 40000, { reports: false, running: false });
                await opened(ctx);
                expect(ctx.snapshot()).toMatchObject({ phase: 'playing', currentTrack: a, nextTrack: b });
                expect(ctx.player.state).toMatchObject({ uri: a.uri, position: 100000 });
                expect(ctx.player.callsOf('play')).toEqual(['play a']);
            });

            it('stays on a track that was started over on the lock screen', async () => {
                const ctx = await started();
                await playOn(ctx, 10000);
                await locked(ctx, 100000);
                ctx.player.state.position = 0;
                await playOn(ctx, 150000, { reports: false, running: false });
                await opened(ctx);
                expect(ctx.snapshot()).toMatchObject({ phase: 'playing', currentTrack: a });
                expect(ctx.player.callsOf('play')).toEqual(['play a']);
            });
        });

        it('plays every track once after a long pause on the lock screen', async () => {
            const ctx = await started();
            await playOn(ctx, 10000);
            await locked(ctx, 50000);
            ctx.player.state.isPaused = true;
            await playOn(ctx, 300000, { reports: false, running: false });
            ctx.engine.sync();
            ctx.report();
            await ctx.advance(100);
            ctx.engine.togglePlayPause();
            await ctx.advance(100);
            ctx.report();
            await playOn(ctx, 160000);
            expect(onNow(ctx)).toBe('b');
            await locked(ctx, LENGTH);
            expect(ctx.player.state.uri).toBe(c.uri);
            expect(ctx.player.callsOf('play')).toEqual(['play a']);
        });

        it('plays what was picked, and what comes after that, the next time it is locked', async () => {
            const many = Array.from({ length: 30 }, (_, index) => track(`t${index}`));
            const ctx = await started(sourceOf(many));
            await playOn(ctx, 10000);
            await locked(ctx, 5000);
            ctx.engine.sync();
            await ctx.flush();
            ctx.engine.selectTrack(many[20], sourceOf(many), many.slice(21));
            await ctx.flush();
            ctx.report();
            expect(ctx.player.state.uri).toBe(many[20].uri);
            await playOn(ctx, 5000);
            await locked(ctx, 1000);
            expect(waiting(ctx).slice(0, 3)).toEqual(['t21', 't22', 't23']);
        });

        it('drops the old tracks when another tempo has come on', async () => {
            const list = Array.from({ length: 20 }, (_, index) => track(`t${index}`, index % 2 ? 150 : 110));
            const ctx = await started(sourceOf(list));
            ctx.engine.setTempo(110);
            await playOn(ctx, 10000);
            await locked(ctx, 5000);
            ctx.engine.sync();
            await ctx.flush();
            ctx.engine.setTempo(150);
            await playOn(ctx, LENGTH);
            expect(onNow(ctx)).toBe('t1');
            await locked(ctx, 1000);
            expect(waiting(ctx).slice(0, 3)).toEqual(['t3', 't5', 't7']);
        });

        it('Previous on a headset goes back, also when the same track waits further on in the queue', async () => {
            const ctx = await started();
            await playOn(ctx, LENGTH + 30000);
            await locked(ctx, 5000);
            ctx.engine.sync();
            await ctx.flush();
            await playOn(ctx, 20000);
            expect(onNow(ctx)).toBe('b');
            ctx.report({ position: 0 });
            await ctx.advance(200);
            expect(onNow(ctx)).toBe('a');
        });

        it('Play goes on with the next track when all that was queued has been played', async () => {
            const ctx = await started();
            await playOn(ctx, 10000);
            await locked(ctx, (AHEAD + 2) * LENGTH);
            expect(ctx.player.state).toMatchObject({ uri: c.uri, isPaused: true });
            ctx.engine.sync();
            ctx.report();
            await ctx.advance(100);
            expect(ctx.snapshot()).toMatchObject({ phase: 'paused', currentTrack: c, nextTrack: d });
            ctx.engine.togglePlayPause();
            await ctx.advance(100);
            expect(ctx.snapshot()).toMatchObject({ phase: 'playing', currentTrack: d });
        });

        it.each([[1, 'b'], [2, 'c'], [5, 'b'], [9, 'b'], [10, 'c']])('follows after %s tracks, without touching the music', async (count, name) => {
            const ctx = await started();
            await playOn(ctx, 10000);
            await locked(ctx, count * LENGTH);
            const before = [...ctx.player.calls];
            ctx.engine.sync();
            await ctx.flush();
            ctx.report();
            await ctx.flush();
            expect(ctx.snapshot()).toMatchObject({ phase: 'playing', currentTrack: { id: name } });
            expect(ctx.player.calls).toEqual(before);
            // It is topped up the next time.
            await locked(ctx, 1000);
            expect(ctx.player.queued).toHaveLength(AHEAD);
            const order = ['a', 'b', 'c', 'd'];
            const at = order.indexOf(name);
            expect(waiting(ctx)).toEqual(Array.from({ length: AHEAD }, (_, index) => order[(at + 1 + index) % 4]));
        });

        it('follows when the report comes before the app has looked', async () => {
            const ctx = await started();
            await playOn(ctx, 10000);
            await locked(ctx, 2 * LENGTH);
            ctx.report();
            ctx.engine.sync();
            await ctx.flush();
            expect(ctx.snapshot()).toMatchObject({ phase: 'playing', currentTrack: c });
            expect(ctx.player.callsOf('seek')).toEqual([]);
        });

        it('follows Next pressed on the lock screen, more than once', async () => {
            const ctx = await started();
            await playOn(ctx, 10000);
            await locked(ctx, 1000);
            ctx.player.queued.splice(0, 2);
            Object.assign(ctx.player.state, { uri: ctx.player.queued.shift(), position: 0 });
            await playOn(ctx, 20000, { reports: false, running: false });
            ctx.report();
            await ctx.flush();
            expect(ctx.snapshot()).toMatchObject({ phase: 'playing', currentTrack: d });
            expect(ctx.player.callsOf('seek')).toEqual([]);
        });

        it('goes on with the list when Spotify had nothing left of it and played something else', async () => {
            const ctx = await started();
            await playOn(ctx, 10000);
            ctx.player.fail('queue', new Error('No'));
            await locked(ctx, 1000);
            jest.setSystemTime(Date.now() + 300000);
            Object.assign(ctx.player.state, { uri: 'spotify:track:other', position: 50000 });
            ctx.engine.sync();
            await ctx.flush();
            expect(ctx.snapshot()).toMatchObject({ phase: 'playing', currentTrack: b });
            expect(ctx.player.callsOf('seek')).toEqual([]);
        });

        it('starts nothing when the music had stopped', async () => {
            const ctx = await started();
            await playOn(ctx, 10000);
            ctx.player.fail('queue', new Error('No'));
            await locked(ctx, 300000);
            ctx.engine.sync();
            await ctx.flush();
            ctx.report();
            await ctx.advance(30000);
            expect(ctx.snapshot().phase).toBe('paused');
            expect(ctx.player.callsOf('play')).toEqual(['play a']);
            // The track has been heard: Play is for the next one.
            ctx.engine.togglePlayPause();
            await ctx.advance(100);
            expect(ctx.snapshot()).toMatchObject({ phase: 'playing', currentTrack: b });
        });

        it('queues them for paused music too, which can be started from the lock screen', async () => {
            const ctx = await started();
            await playOn(ctx, 10000);
            ctx.report({ isPaused: true });
            await locked(ctx, 1000);
            expect(ctx.player.queued).toHaveLength(AHEAD);
            expect(ctx.snapshot().phase).toBe('paused');
        });

        it('does not cut short what is running when the app leaves', async () => {
            const ctx = await started();
            await playOn(ctx, 10000);
            ctx.engine.next();
            ctx.engine.leave();
            await ctx.settleCue();
            expect(ctx.snapshot()).toMatchObject({ phase: 'playing', currentTrack: b });
            expect(ctx.player.queued).toHaveLength(AHEAD);
        });

        it('queues no more than one with a timer on', async () => {
            const ctx = await started(all, 0, { config: { timerMode: 'rest' } });
            await locked(ctx, 1000);
            expect(ctx.player.callsOf('queue')).toEqual(['queue b']);
        });

        it('a timer that is switched on after that plays our list, whatever still waits in the queue', async () => {
            const ctx = await started();
            await playOn(ctx, 10000);
            await locked(ctx, 1000);
            ctx.engine.sync();
            ctx.engine.configure({ ...baseConfig, timerMode: 'skip' });
            for (const name of ['b', 'c', 'd']) {
                await playOn(ctx, 31000);
                expect(onNow(ctx)).toBe(name);
            }
        });
    });
});

describe('tracks with hardly anything between their intro and their outro', () => {
    it.each([
        ['skip', 15000, 5000, 19000],
        ['skip', 60000, 60000, 115000],
        ['skip', 15000, 5000, 4000],
        ['rest', 60000, 60000, 115000],
    ] as const)('are heard from the start, and do not go round without a pause (%s, %s, %s, %s)', async (timerMode, introSkipTime, outroSkipTime, duration) => {
        const short = [track('s1', 120, duration), track('s2', 120, duration)];
        const ctx = setup({ config: { timerMode, introSkipTime, outroSkipTime } });
        ctx.engine.selectTrack(short[0], sourceOf(short), [short[1]]);
        await ctx.flush();
        ctx.report();
        await ctx.advance(60000);
        const before = ctx.player.callsOf('play').length;
        await ctx.advance(60000);
        const starts = ctx.player.callsOf('play').length - before;
        expect(starts).toBeGreaterThanOrEqual(1);
        expect(starts).toBeLessThanOrEqual(12);
        expect(ctx.player.callsOf('seek').every(call => call === 'seek 0')).toBe(true);
    });
});

describe('a list of one track', () => {
    const only = track('only', 120, 60000);

    it.each(TIMERS)('goes round, whatever Spotify reports in between (%s, then %s)', async (timerMode, afterRest) => {
        const { engine, advance, flush, player, report, settleCue, snapshot } = setup({ config: { timerMode, afterRest } });
        player.state.duration = 60000;
        engine.selectTrack(only, sourceOf([only]), []);
        await flush();
        report();
        let starts = 0;
        for (let second = 0; second < 300; second++) {
            const before = player.callsOf('play').length;
            await advance(1000);
            if (player.callsOf('play').length > before) starts++;
            expect(player.callsOf('play').length - before).toBeLessThan(2);
            if (!player.state.isPaused) player.state.position += 1000;
            report();
            expect(snapshot().currentTrack).toBe(only);
        }
        await settleCue();
        // Each time round takes 30 to 45 seconds, with or without a rest.
        expect(starts).toBeGreaterThanOrEqual(4);
        expect(starts).toBeLessThanOrEqual(10);
        expect(snapshot().canSkipNext).toBe(true);
    });

    it.each(TIMERS)('goes on after an absence in which Spotify played it again (%s, then %s)', async (timerMode, afterRest) => {
        const { engine, advance, flush, player, report, settleCue, snapshot } = setup({ config: { timerMode, afterRest } });
        player.state.duration = 60000;
        engine.selectTrack(only, sourceOf([only]), []);
        await flush();
        report();
        await advance(1000);
        jest.setSystemTime(Date.now() + 90000);
        report({ uri: only.uri, isPaused: false, position: 20000 });
        engine.sync();
        await settleCue();
        await advance(5000);
        await settleCue();
        report();
        expect(snapshot()).toMatchObject({ phase: 'playing', currentTrack: only, nextTrack: only });
        expect(snapshot().countdown.endsAt).toBeGreaterThan(Date.now());
        expect(player.state.isPaused).toBe(false);
    });
});

describe("the report of the engine's own play", () => {
    it('arriving late, during the next rest, is not taken for play pressed on a remote', async () => {
        // 36 s long with 5 s of outro: after the first rest there is 1 s left
        // to play, so the next rest begins 1 s after the engine's own resume.
        const brief = track('brief', 120, 36000);
        const { engine, advance, flush, player, report, reportLate, settleCue, snapshot } = setup({ options: REST_FIRST, config: { timerMode: 'rest', afterRest: 'sameTrack' } });
        engine.selectTrack(brief, sourceOf([brief, b]), [b]);
        await flush();
        player.state.duration = 36000;
        await advance(30000);
        report({ uri: brief.uri, isPaused: true, position: 30000 });
        await advance(5000);
        expect(snapshot().countdown).toMatchObject({ total: 1000, endsWith: 'restThenNext' });
        await advance(1000);
        expect(snapshot().phase).toBe('resting');

        // Only now does Spotify tell of the resume the engine sent a second ago.
        reportLate({ isPaused: false });
        await flush();
        expect(snapshot().phase).toBe('resting');

        await advance(5000);
        await settleCue();
        expect(snapshot().phase).toBe('playing');
        expect(snapshot().currentTrack).toBe(b);
    });

    it('a play during a rest that Spotify confirms is the instructor', async () => {
        const { advance, flush, report, snapshot } = await playing({ config: { timerMode: 'rest', afterRest: 'sameTrack' } });
        await advance(30000);
        report({ uri: a.uri, isPaused: true, position: 30000 });
        await advance(5000);
        await advance(30000);
        report({ isPaused: true });

        report({ isPaused: false });
        await flush();

        expect(snapshot().phase).toBe('paused');
    });
});

describe('a new time for what is running', () => {
    const part = (ctx: Awaited<ReturnType<typeof playing>>) => {
        const { endsAt, remaining, total, timeIsUp } = ctx.snapshot().countdown;
        return { left: endsAt === null ? remaining : endsAt - Date.now(), total, timeIsUp };
    };
    const rest = (ctx: Awaited<ReturnType<typeof playing>>) => {
        const { endsAt = 0, total, timeIsUp } = ctx.snapshot().rest ?? {};
        return { left: endsAt - Date.now(), total, timeIsUp };
    };

    it('counts from when the part began, both ways', async () => {
        const ctx = await playing();
        await ctx.advance(10000);
        ctx.engine.configure({ ...baseConfig, autoSkipTime: 45000 });
        expect(part(ctx)).toEqual({ left: 35000, total: 45000, timeIsUp: false });
        ctx.engine.configure({ ...baseConfig, autoSkipTime: 20000 });
        expect(part(ctx)).toEqual({ left: 10000, total: 20000, timeIsUp: false });
        await ctx.advance(9999);
        expect(ctx.snapshot().phase).toBe('playing');
        await ctx.advance(1);
        expect(ctx.snapshot().phase).not.toBe('playing');
    });

    it('leaves five seconds when it has passed, and gives the time back when it is made longer again', async () => {
        const ctx = await playing();
        await ctx.advance(20000);
        ctx.engine.configure({ ...baseConfig, autoSkipTime: 15000 });
        expect(part(ctx)).toEqual({ left: 5000, total: 25000, timeIsUp: true });
        await ctx.advance(1000);
        ctx.engine.configure({ ...baseConfig, autoSkipTime: 40000 });
        expect(part(ctx)).toEqual({ left: 19000, total: 40000, timeIsUp: false });
    });

    it('never goes past the outro of the track, and comes back from it', async () => {
        const ctx = await playing();
        await ctx.advance(10000);
        ctx.report({ position: 10000 });
        const untilOutro = (ctx.snapshot().currentTrack?.duration_ms ?? 0) - baseConfig.outroSkipTime - (ctx.engine.getPosition() ?? 0);
        ctx.engine.configure({ ...baseConfig, autoSkipTime: 300000 });
        expect(part(ctx).left).toBe(untilOutro);
        ctx.engine.configure({ ...baseConfig, autoSkipTime: 295000 });
        expect(part(ctx).left).toBe(untilOutro);
        ctx.engine.configure({ ...baseConfig, autoSkipTime: 30000 });
        expect(part(ctx)).toEqual({ left: 20000, total: 30000, timeIsUp: false });
    });

    it('holds for a part that is paused', async () => {
        const ctx = await playing();
        await ctx.advance(10000);
        ctx.engine.pause();
        await ctx.flush();
        ctx.engine.configure({ ...baseConfig, autoSkipTime: 60000 });
        expect(ctx.snapshot().countdown).toMatchObject({ endsAt: null, remaining: 50000, total: 60000 });
        await ctx.advance(3000);
        ctx.engine.resume();
        await ctx.flush();
        expect(part(ctx)).toEqual({ left: 50000, total: 60000, timeIsUp: false });
    });

    it('is not lost when it comes while the music is being paused', async () => {
        const ctx = await playing();
        await ctx.advance(10000);
        const release = ctx.player.hold('pause');
        ctx.engine.pause();
        await ctx.flush();
        ctx.engine.configure({ ...baseConfig, autoSkipTime: 60000 });
        release();
        await ctx.flush();
        expect(ctx.snapshot()).toMatchObject({ phase: 'paused', countdown: { remaining: 50000, total: 60000 } });
    });

    it('makes the rest that is going on longer or shorter, without a word to Spotify', async () => {
        const config = { restPattern: [20000] };
        const ctx = await playing({ options: REST_FIRST, config });
        await ctx.advance(30000);
        await ctx.advance(8000);
        const calls = [...ctx.player.calls];
        ctx.engine.configure({ ...baseConfig, restPattern: [30000] });
        await ctx.flush();
        expect(rest(ctx)).toEqual({ left: 22000, total: 30000, timeIsUp: false });
        ctx.engine.configure({ ...baseConfig, restPattern: [6000] });
        await ctx.flush();
        expect(rest(ctx)).toEqual({ left: 5000, total: 13000, timeIsUp: true });
        expect(ctx.player.calls).toEqual(calls);
        await ctx.advance(4999);
        expect(ctx.snapshot().phase).toBe('resting');
        await ctx.advance(1);
        await ctx.settleCue();
        expect(ctx.snapshot()).toMatchObject({ phase: 'playing', currentTrack: b });
    });

    it('keeps what was added to this rest', async () => {
        const ctx = await playing({ options: REST_FIRST, config: { restPattern: [20000] } });
        await ctx.advance(30000);
        await ctx.advance(5000);
        ctx.engine.extendRest(15000);
        await ctx.flush();
        ctx.engine.configure({ ...baseConfig, restPattern: [25000] });
        await ctx.flush();
        expect(rest(ctx)).toEqual({ left: 35000, total: 40000, timeIsUp: false });
    });

    it('leaves the rest alone when another rest of the pattern changes', async () => {
        const ctx = await playing({ options: REST_FIRST, config: { restPattern: [20000, 40000] } });
        await ctx.advance(30000);
        await ctx.advance(5000);
        ctx.engine.configure({ ...baseConfig, restPattern: [20000, 60000] });
        await ctx.flush();
        expect(rest(ctx)).toEqual({ left: 15000, total: 20000, timeIsUp: false });
    });

    it('leaves the rest alone when a rest is taken out of the pattern', async () => {
        const ctx = await playing({ options: REST_FIRST, config: { restPattern: [20000, 40000] } });
        await ctx.advance(30000);
        await ctx.advance(5000);
        ctx.engine.configure({ ...baseConfig, restPattern: [40000] });
        await ctx.flush();
        expect(rest(ctx)).toEqual({ left: 15000, total: 20000, timeIsUp: false });
    });

    it('never makes a rest shorter with a longer time, after time was added to one that was up', async () => {
        const ctx = await playing({ options: REST_FIRST, config: { restPattern: [30000] } });
        await ctx.advance(30000);
        await ctx.advance(25000);
        ctx.engine.configure({ ...baseConfig, restPattern: [10000] });
        ctx.engine.extendRest(15000);
        await ctx.flush();
        expect(rest(ctx)).toEqual({ left: 20000, total: 45000, timeIsUp: false });
        ctx.engine.configure({ ...baseConfig, restPattern: [15000] });
        await ctx.flush();
        expect(rest(ctx)).toEqual({ left: 25000, total: 50000, timeIsUp: false });
    });

    it('says that the time is up only when it is, and not with the timer off', async () => {
        const ctx = await playing();
        await ctx.advance(21000);
        ctx.engine.configure({ ...baseConfig, autoSkipTime: 25000 });
        expect(part(ctx)).toEqual({ left: 5000, total: 26000, timeIsUp: false });
        ctx.engine.configure({ ...baseConfig, autoSkipTime: 20000 });
        expect(part(ctx).timeIsUp).toBe(true);
        ctx.engine.configure({ ...baseConfig, autoSkipTime: 20000, timerMode: 'off' });
        expect(part(ctx).timeIsUp).toBe(false);
    });

    it('knows that a part began after the intro before Spotify has said so', async () => {
        const short = { ...b, duration_ms: 90000 };
        const ctx = setup({ config: { autoSkipTime: 60000 } });
        ctx.engine.selectTrack(a, all, [short, c]);
        await ctx.flush();
        ctx.engine.next();
        await ctx.settleCue();
        await ctx.advance(1000);
        expect(ctx.snapshot()).toMatchObject({ phase: 'playing', currentTrack: { id: 'b' } });
        ctx.engine.configure({ ...baseConfig, autoSkipTime: 80000 });
        // 90 s, less 15 s of intro and 5 s of outro.
        expect(part(ctx).total).toBe(70000);
    });

    it('stays at the end of the track when that is where the part ends already', async () => {
        const ctx = await playing({ config: { autoSkipTime: 300000 } });
        await ctx.advance(10000);
        // Spotify's reports are never quite in step with the clock: the end does not move with them.
        ctx.report({ position: 10400 });
        const before = part(ctx);
        ctx.engine.configure({ ...baseConfig, autoSkipTime: 310000 });
        expect(part(ctx)).toEqual(before);
    });

    it('does not end a part while the music is being paused', async () => {
        const ctx = await playing();
        await ctx.advance(10000);
        const release = ctx.player.hold('pause');
        ctx.engine.pause();
        await ctx.flush();
        ctx.engine.configure({ ...baseConfig, autoSkipTime: 12000 });
        await ctx.advance(6000);
        release();
        await ctx.flush();
        expect(ctx.snapshot()).toMatchObject({ phase: 'paused', currentTrack: a });
    });

    it('turns the music up again when a part that was about to end is made longer', async () => {
        const ctx = await playing({ leadMs: 1200 });
        await ctx.advance(29000);
        expect(ctx.player.calls).toContain('lower');
        ctx.player.calls.length = 0;
        ctx.engine.configure({ ...baseConfig, softTransitions: true, autoSkipTime: 45000 });
        await ctx.flush();
        expect(ctx.player.calls).toEqual(['raise']);
        await ctx.advance(14900);
        expect(ctx.player.calls).toEqual(['raise', 'lower']);
    });

    it('does nothing with the timer off, and a whole part follows when Auto-skip comes with a new time', async () => {
        const ctx = await playing({ config: { timerMode: 'off' } });
        await ctx.advance(10000);
        ctx.engine.configure({ ...baseConfig, timerMode: 'off', autoSkipTime: 60000 });
        expect(part(ctx)).toEqual({ left: 20000, total: 30000, timeIsUp: false });
        ctx.engine.configure({ ...baseConfig, timerMode: 'skip', autoSkipTime: 45000 });
        expect(part(ctx)).toEqual({ left: 45000, total: 45000, timeIsUp: false });
    });
});

describe('making a rest longer', () => {
    it('adds to the rest that is going on, and then goes on as it would have', async () => {
        const { engine, advance, flush, player, settleCue, snapshot } = await playing({ options: REST_FIRST });
        await advance(30000);
        await advance(2000);

        engine.extendRest(15000);
        await flush();

        expect(snapshot().phase).toBe('resting');
        expect(snapshot().rest).toEqual({
            endsAt: Date.now() + 3000 + 15000, total: 20000, timeIsUp: false, index: 0, then: 'nextTrack', startsTrack: true, trackAfter: b,
        });

        await advance(17999);
        expect(snapshot().phase).toBe('resting');
        await advance(1);
        await settleCue();

        expect(snapshot().phase).toBe('playing');
        expect(snapshot().currentTrack).toBe(b);
        // The rest was not started twice: one pause before it, none for the extension.
        expect(player.calls).toEqual(['play a', 'queue b', 'pause', 'play b', 'pause', 'seek 15000', 'resume']);
    });

    it('changes only that rest: the pattern and the next rest are as they were', async () => {
        const { engine, advance, flush, player, snapshot } = await playing({
            config: { timerMode: 'rest', afterRest: 'sameTrack', restPattern: [5000, 10000] },
        });
        await advance(30000);
        expect(snapshot().restPattern).toEqual({ lengths: [5000, 10000], nextIndex: 1, nextLength: 10000 });

        engine.extendRest(15000);
        await flush();

        expect(snapshot().rest).toMatchObject({ index: 0, total: 20000, then: 'resume', trackAfter: a });
        expect(snapshot().restPattern).toEqual({ lengths: [5000, 10000], nextIndex: 1, nextLength: 10000 });

        await advance(20000);
        expect(snapshot().phase).toBe('playing');
        expect(snapshot().currentTrack).toBe(a);
        expect(player.calls.slice(2)).toEqual(['pause', 'resume']);

        await advance(30000);
        expect(snapshot().rest).toMatchObject({ index: 1, total: 10000 });
        await advance(10000);
        await advance(30000);
        // Round again: the first rest is its own length, not the extended one.
        expect(snapshot().rest).toMatchObject({ index: 0, total: 5000 });
    });

    it('can be done more than once, each on top of the last', async () => {
        const { engine, advance, flush, snapshot } = await playing({ options: REST_FIRST });
        await advance(30000);

        engine.extendRest(15000);
        engine.extendRest(15000);
        await flush();
        expect(snapshot().rest).toMatchObject({ endsAt: Date.now() + 35000, total: 35000 });

        await advance(10000);
        engine.extendRest(5000);
        await flush();
        expect(snapshot().rest).toMatchObject({ endsAt: Date.now() + 30000, total: 40000 });
    });

    it('never leaves more than 300 s of rest', async () => {
        const { engine, advance, flush, snapshot } = await playing({ options: REST_FIRST });
        await advance(30000);
        await advance(1000);

        engine.extendRest(600000);
        await flush();

        expect(snapshot().rest).toMatchObject({ endsAt: Date.now() + 300000, total: 301000 });
    });

    it('does nothing outside a rest, or with a length that is not one', async () => {
        const { engine, advance, flush, player, snapshot } = await playing({ options: REST_FIRST });

        engine.extendRest(15000);
        await flush();
        expect(snapshot().phase).toBe('playing');
        expect(snapshot().countdown.endsAt).toBe(Date.now() + 30000);

        await advance(30000);
        const rest = snapshot().rest;
        engine.extendRest(0);
        engine.extendRest(-5000);
        engine.extendRest(Number.NaN);
        await flush();

        expect(snapshot().rest).toEqual(rest);
        expect(player.calls).toEqual(['play a', 'queue b', 'pause']);
    });

    it('a longer rest can still be ended now, held, or skipped with Next', async () => {
        const ended = await playing({ options: REST_FIRST });
        await ended.advance(30000);
        ended.engine.extendRest(60000);
        await ended.flush();
        ended.engine.skipRest();
        await ended.settleCue();
        expect(ended.snapshot().phase).toBe('playing');
        expect(ended.snapshot().currentTrack).toBe(b);

        const held = await playing({ options: REST_FIRST });
        await held.advance(30000);
        held.engine.extendRest(60000);
        await held.flush();
        held.engine.holdRest();
        await held.settleCue();
        await held.advance(120000);
        expect(held.snapshot().phase).toBe('paused');
        expect(held.snapshot().currentTrack).toBe(b);
        expect(held.player.callsOf('resume')).toEqual([]);

        const skipped = await playing({ options: REST_FIRST });
        await skipped.advance(30000);
        skipped.engine.extendRest(60000);
        await skipped.flush();
        skipped.engine.next();
        await skipped.settleCue();
        await skipped.advance(20000);
        expect(skipped.snapshot().currentTrack).toBe(b);
        expect(skipped.player.callsOf('play')).toEqual(['play a', 'play b']);
    });

    it('a rest made longer while the app was away is counted from when it would have ended', async () => {
        const { engine, advance, flush, snapshot } = await playing({ options: REST_FIRST });
        await advance(30000);
        const endsAt = Date.now() + 5000;

        engine.extendRest(15000);
        await flush();

        expect(snapshot().rest?.endsAt).toBe(endsAt + 15000);
    });

    it('never has two player calls open at once', async () => {
        const { engine, advance, flush, player, settleCue } = await playing();
        await advance(30000);
        const release = player.hold('playUri');
        engine.skipRest();
        await flush();
        engine.extendRest(15000);
        release();
        await settleCue();
        await advance(60000);

        expect(player.maxInFlight()).toBe(1);
    });
});

describe('the rest pattern', () => {
    it('takes the rests in order and starts over after the last', async () => {
        const { advance, snapshot } = await playing({
            config: { timerMode: 'rest', afterRest: 'sameTrack', restPattern: [5000, 10000, 20000] },
        });
        const rests: number[] = [];

        for (let round = 0; round < 5; round++) {
            await advance(30000);
            const rest = snapshot().rest;
            rests.push(rest?.total ?? -1);
            expect(rest?.index).toBe(round % 3);
            await advance(rest?.total ?? 0);
            expect(snapshot().phase).toBe('playing');
        }

        expect(rests).toEqual([5000, 10000, 20000, 5000, 10000]);
    });

    it('tells where the pattern is and how long the next rest will be', async () => {
        const { advance, snapshot } = await playing({
            config: { timerMode: 'rest', afterRest: 'sameTrack', restPattern: [20000, 20000, 60000] },
        });

        expect(snapshot().restPattern).toEqual({ lengths: [20000, 20000, 60000], nextIndex: 0, nextLength: 20000 });

        await advance(30000 + 20000);
        expect(snapshot().restPattern).toMatchObject({ nextIndex: 1, nextLength: 20000 });

        await advance(30000 + 20000);
        // Two rests done, the long one is next: "Long rest starts in …".
        expect(snapshot().restPattern).toMatchObject({ nextIndex: 2, nextLength: 60000 });
        expect(snapshot().countdown.endsWith).toBe('restThenSame');

        await advance(30000);
        expect(snapshot().rest).toMatchObject({ index: 2, total: 60000 });
        expect(snapshot().restPattern).toMatchObject({ nextIndex: 0, nextLength: 20000 });
    });

    it('runs through skip mode the same way', async () => {
        const { advance, settleCue, snapshot } = await playing({ options: REST_FIRST, config: { restPattern: [5000, 10000] } });

        await advance(30000);
        expect(snapshot().rest?.total).toBe(5000);
        await advance(5000);
        await settleCue();
        expect(snapshot().currentTrack).toBe(b);

        await advance(30000);
        expect(snapshot().rest?.total).toBe(10000);
        await advance(9999);
        expect(snapshot().phase).toBe('resting');
        await advance(1);
        await settleCue();
        expect(snapshot().currentTrack).toBe(c);
    });

    it('with one entry rests the same length every time, as before', async () => {
        const { advance, snapshot } = await playing({ config: { timerMode: 'rest', afterRest: 'sameTrack', restPattern: [10000] } });

        for (let round = 0; round < 3; round++) {
            await advance(30000);
            expect(snapshot().rest).toMatchObject({ total: 10000, index: 0 });
            await advance(10000);
        }
    });

    it('starts from the first rest again when the pattern is changed or playback is started anew', async () => {
        const { engine, advance, flush, snapshot } = await playing({
            config: { timerMode: 'rest', afterRest: 'sameTrack', restPattern: [5000, 10000, 20000] },
        });
        await advance(35000);
        expect(snapshot().restPattern.nextIndex).toBe(1);

        engine.configure({ ...baseConfig, timerMode: 'rest', afterRest: 'sameTrack', restPattern: [15000, 30000] });
        expect(snapshot().restPattern).toEqual({ lengths: [15000, 30000], nextIndex: 0, nextLength: 15000 });

        await advance(30000 + 15000);
        expect(snapshot().restPattern.nextIndex).toBe(1);

        engine.selectTrack(b, all, [c]);
        await flush();
        expect(snapshot().restPattern.nextIndex).toBe(0);
    });
});

describe('commands never interleave, and a new one cancels the one in flight', () => {
    it('manual Next during a rest ends the rest with one skip, not two', async () => {
        const { engine, advance, player, settleCue, snapshot } = await playing({ options: REST_FIRST });
        await advance(30000);
        expect(snapshot().phase).toBe('resting');

        engine.next();
        await settleCue();

        expect(snapshot().phase).toBe('playing');
        expect(snapshot().currentTrack).toBe(b);
        expect(snapshot().rest).toBeNull();
        expect(player.calls.slice(2)).toEqual(['pause', 'play b', 'pause', 'seek 15000', 'resume']);

        // The rest that was cut short does nothing when its time comes.
        await advance(10000);
        expect(player.callsOf('play')).toEqual(['play a', 'play b']);
        expect(snapshot().currentTrack).toBe(b);
        expect(snapshot().queue).toEqual([c, ...all.tracks]);
    });

    it('a second command waits for the player call of the first and then takes over', async () => {
        const { engine, flush, player, settleCue, snapshot } = await playing();
        const release = player.hold('playUri');

        engine.next();
        await flush();
        expect(player.calls.slice(2)).toEqual(['play b']);

        engine.selectTrack(d, all, []);
        await flush();
        // Still only the first command's call: the second has not touched the player.
        expect(player.calls.slice(2)).toEqual(['play b']);

        release();
        await settleCue();

        // The first command stopped after its call; none of its pause, seek or resume ran.
        expect(player.calls.slice(2)).toEqual(['play b', 'play d']);
        expect(player.maxInFlight()).toBe(1);
        expect(snapshot().phase).toBe('playing');
        expect(snapshot().currentTrack).toBe(d);
    });

    it('of several commands in a row only the last one runs', async () => {
        const { engine, player, settleCue, snapshot } = await playing();

        engine.next();
        engine.next();
        engine.selectTrack(c, all, [d]);
        await settleCue();

        expect(player.callsOf('play')).toEqual(['play a', 'play c']);
        expect(player.maxInFlight()).toBe(1);
        expect(snapshot().currentTrack).toBe(c);
        expect(snapshot().queue).toEqual([d, ...all.tracks]);
    });

    it('never has two player calls open at once through a whole session', async () => {
        const { engine, advance, player, settleCue } = await playing();

        await advance(30000);
        engine.next();
        await settleCue();
        engine.previous();
        await settleCue();
        await advance(35000);
        engine.togglePlayPause();
        await settleCue();
        engine.togglePlayPause();
        await advance(40000);
        await settleCue();

        expect(player.maxInFlight()).toBe(1);
    });

    it('a command stuck in a player call that never returns does not block the next one for good', async () => {
        const { engine, advance, flush, player, snapshot } = await playing();
        player.hold('playUri');

        engine.next();
        await flush();
        engine.pause();
        engine.next();
        await advance(CALL_ABANDON_MS - 1);
        expect(player.callsOf('play')).toEqual(['play a', 'play b']);

        await advance(1);
        // Given up on: the next command goes ahead.
        expect(player.callsOf('play')).toEqual(['play a', 'play b', 'play c']);
        expect(snapshot().phase).toBe('introSkip');
    });

    it('a cancelled cue stops before its next step', async () => {
        const { engine, flush, player, settleCue, snapshot } = await playing();
        const release = player.hold('pause');

        engine.next();
        await flush();
        expect(player.calls.slice(2)).toEqual(['play b', 'pause']);

        engine.next();
        release();
        await settleCue();

        // b was reached (its play went through), then the second Next moved on to c.
        expect(player.calls.slice(2)).toEqual(['play b', 'pause', 'play c', 'pause', 'seek 15000', 'resume']);
        expect(snapshot().currentTrack).toBe(c);
        expect(snapshot().queue).toEqual(all.tracks);
    });
});

describe('next and previous', () => {
    it('Next cues the next track past its intro without a rest', async () => {
        const { engine, flush, player, settleCue, snapshot } = await playing();

        engine.next();
        await flush();
        expect(snapshot().phase).toBe('introSkip');
        await settleCue();

        expect(snapshot().phase).toBe('playing');
        expect(snapshot().currentTrack).toBe(b);
        expect(player.calls.slice(2)).toEqual(['play b', 'pause', 'seek 15000', 'resume']);
        // 200 s track from 15 s: a full part.
        expect(snapshot().countdown.total).toBe(30000);
    });

    it('Next in a list of one track plays that track again, also when it is pressed twice', async () => {
        const { engine, player, settleCue, flush, snapshot } = setup();
        engine.selectTrack(a, sourceOf([a]), []);
        await flush();
        expect(snapshot()).toMatchObject({ canSkipNext: true, nextTrack: a });

        engine.next();
        await settleCue();
        engine.next();
        engine.next();
        await settleCue();

        expect(snapshot()).toMatchObject({ phase: 'playing', currentTrack: a, canSkipNext: true });
        expect(player.callsOf('play').length).toBeGreaterThan(1);
        expect(player.state).toMatchObject({ uri: a.uri, isPaused: false, position: 15000 });
    });

    it('Previous goes back through the history, and Next returns to the same track', async () => {
        const { engine, player, settleCue, snapshot } = await playing();
        engine.next();
        await settleCue();

        engine.previous();
        await settleCue();

        expect(snapshot().currentTrack).toBe(a);
        expect(snapshot().queue).toEqual([b, c, ...all.tracks]);
        expect(snapshot().canSkipPrevious).toBe(false);

        engine.next();
        await settleCue();
        expect(snapshot().currentTrack).toBe(b);
        expect(player.callsOf('play')).toEqual(['play a', 'play b', 'play a', 'play b']);
    });

    it('Previous with no history does nothing', async () => {
        const { engine, flush, player } = await playing();

        engine.previous();
        await flush();

        expect(player.callsOf('play')).toEqual(['play a']);
    });

    it('Next pressed before a picked track has started leaves nothing to go back to', async () => {
        const { engine, flush, player, settleCue, snapshot } = await playing();
        const release = player.hold('playUri');
        engine.selectTrack(c, all, [d]);
        await flush();
        expect(snapshot().phase).toBe('starting');

        engine.next();
        release();
        await settleCue();

        expect(snapshot().currentTrack).toBe(d);
        // Track a belongs to what was playing before the pick.
        expect(snapshot().canSkipPrevious).toBe(false);
    });

    it('picking a track starts a fresh history', async () => {
        const { engine, flush, settleCue, snapshot } = await playing();
        engine.next();
        await settleCue();
        expect(snapshot().canSkipPrevious).toBe(true);

        engine.selectTrack(d, all, []);
        await flush();

        expect(snapshot().canSkipPrevious).toBe(false);
    });
});

describe('play and pause', () => {
    it('the button pauses while playing and resumes while paused', async () => {
        const { engine, advance, flush, player, snapshot } = await playing();
        await advance(12000);

        engine.togglePlayPause();
        await flush();
        expect(snapshot().phase).toBe('paused');
        expect(snapshot().countdown.remaining).toBe(18000);

        engine.togglePlayPause();
        await flush();
        expect(snapshot().phase).toBe('playing');
        expect(snapshot().countdown.endsAt).toBe(Date.now() + 18000);
        expect(player.calls.slice(2)).toEqual(['pause', 'resume']);
    });

    it('does not send a resume when Spotify is already playing', async () => {
        const { engine, flush, player, report, snapshot } = await playing();
        report({ uri: a.uri, isPaused: true });
        expect(snapshot().phase).toBe('paused');

        // Started again from outside, and the engine did not hear of it.
        player.state.isPaused = false;
        engine.togglePlayPause();
        await flush();

        expect(snapshot().phase).toBe('playing');
        expect(player.callsOf('resume')).toEqual([]);
    });

    it('during a rest the button keeps the music paused: the next track is cued and waits', async () => {
        const { engine, advance, player, settleCue, snapshot } = await playing({ options: REST_FIRST });
        await advance(30000);

        engine.togglePlayPause();
        await settleCue();

        expect(snapshot().phase).toBe('paused');
        expect(snapshot().rest).toBeNull();
        expect(snapshot().currentTrack).toBe(b);
        expect(snapshot().countdown).toMatchObject({ endsAt: null, remaining: 30000 });
        expect(player.calls.slice(2)).toEqual(['pause', 'play b', 'pause', 'seek 15000']);

        // The rest's time comes and goes; nothing resumes by itself.
        await advance(60000);
        expect(player.callsOf('resume')).toEqual([]);

        engine.togglePlayPause();
        await advance(0);
        expect(snapshot().phase).toBe('playing');
        expect(snapshot().countdown.endsAt).toBe(Date.now() + 30000);
    });

    it('in rest mode, holding the rest keeps the same track paused with a fresh countdown', async () => {
        const { engine, advance, flush, player, snapshot } = await playing({ config: { timerMode: 'rest', afterRest: 'sameTrack' } });
        await advance(30000);
        player.state.position = 30000;

        engine.holdRest();
        await flush();

        expect(snapshot().phase).toBe('paused');
        expect(snapshot().currentTrack).toBe(a);
        expect(snapshot().countdown.remaining).toBe(30000);

        await advance(60000);
        expect(player.callsOf('resume')).toEqual([]);
    });

    it('skipRest ends the rest now and goes on with what was to follow', async () => {
        const { engine, advance, settleCue, snapshot } = await playing();
        await advance(31000);

        engine.skipRest();
        await settleCue();

        expect(snapshot().phase).toBe('playing');
        expect(snapshot().currentTrack).toBe(b);

        const rest = await playing({ config: { timerMode: 'rest', afterRest: 'sameTrack' } });
        await rest.advance(31000);
        rest.engine.skipRest();
        await rest.flush();

        expect(rest.snapshot().phase).toBe('playing');
        expect(rest.snapshot().currentTrack).toBe(a);
        expect(rest.player.calls.slice(2)).toEqual(['pause', 'resume']);
    });

    it('while idle the button plays or pauses whatever Spotify has', async () => {
        const { engine, flush, player, report, snapshot } = setup();
        report({ uri: 'spotify:track:other', isPaused: false });

        engine.togglePlayPause();
        await flush();
        expect(player.calls).toEqual(['pause']);

        report({ isPaused: true });
        engine.togglePlayPause();
        await flush();
        expect(player.calls).toEqual(['pause', 'resume']);
        expect(snapshot().phase).toBe('idle');
    });

    it('the button is ignored while a track is being cued', async () => {
        const { engine, flush, player, settleCue, snapshot } = await playing();
        engine.next();
        await flush();

        engine.togglePlayPause();
        await settleCue();

        expect(snapshot().phase).toBe('playing');
        expect(snapshot().currentTrack).toBe(b);
        expect(player.calls.slice(2)).toEqual(['play b', 'pause', 'seek 15000', 'resume']);
    });
});

describe('a track that cannot be played', () => {
    it('gives the error phase with the track and the reason, and stops counting', async () => {
        const { engine, advance, flush, player, snapshot } = await playing();
        player.fail('playUri', new Error('Track is not available'));

        engine.next();
        await flush();

        expect(snapshot().phase).toBe('error');
        expect(snapshot().error).toEqual({ track: b, message: 'Track is not available', connection: false });
        // The queue is as it was: b was never reached.
        expect(snapshot().currentTrack).toBe(a);
        expect(snapshot().queue).toEqual([b, c]);
        expect(snapshot().countdown.endsAt).toBeNull();

        await advance(120000);
        expect(snapshot().phase).toBe('error');
    });

    it('retry plays the track that failed', async () => {
        const { engine, flush, player, settleCue, snapshot } = await playing();
        player.fail('playUri', new Error('Track is not available'));
        engine.next();
        await flush();

        player.succeed('playUri');
        engine.retry();
        await settleCue();

        expect(snapshot().phase).toBe('playing');
        expect(snapshot().error).toBeNull();
        expect(snapshot().currentTrack).toBe(b);
        expect(snapshot().queue).toEqual([c, ...all.tracks]);
    });

    it('a retry that fails again is the error phase again', async () => {
        const { engine, flush, player, snapshot } = await playing();
        player.fail('playUri', new Error('Track is not available'));
        engine.next();
        await flush();

        engine.retry();
        await flush();

        expect(snapshot().phase).toBe('error');
        expect(player.callsOf('play')).toEqual(['play a', 'play b', 'play b']);
    });

    it('a picked track that fails can be retried, and the play button retries too', async () => {
        const { engine, flush, player, snapshot } = setup();
        player.fail('playUri', 'Spotify is not reachable');

        engine.selectTrack(a, all, [b]);
        await flush();
        expect(snapshot().phase).toBe('error');
        expect(snapshot().error).toEqual({ track: a, message: 'Spotify is not reachable', connection: false });

        player.succeed('playUri');
        engine.togglePlayPause();
        await flush();

        expect(snapshot().phase).toBe('playing');
        expect(snapshot().currentTrack).toBe(a);
        expect(snapshot().queue).toEqual([b, ...all.tracks]);
    });

    it('a failure after the rest is an error too, not a silent stop', async () => {
        const { advance, player, snapshot } = await playing({ options: REST_FIRST });
        await advance(30000);
        player.fail('playUri', new Error('Track is not available'));

        await advance(5000);

        expect(snapshot().phase).toBe('error');
        expect(snapshot().error?.track).toBe(b);
        expect(snapshot().rest).toBeNull();
    });

    it('a resume that fails after a rest can be retried', async () => {
        const { engine, advance, flush, player, snapshot } = await playing({ config: { timerMode: 'rest', afterRest: 'sameTrack' } });
        await advance(30000);
        player.fail('resume', new Error('The request failed.'));
        await advance(5000);

        expect(snapshot().phase).toBe('error');
        expect(snapshot().error?.track).toBe(a);

        player.succeed('resume');
        engine.retry();
        await flush();

        expect(snapshot().phase).toBe('playing');
        expect(snapshot().countdown.endsAt).not.toBeNull();
    });

    it('Next passes over the track that could not be played', async () => {
        const { engine, flush, player, settleCue, snapshot } = await playing();
        player.fail('playUri', new Error('Track is not available'));
        engine.next();
        await flush();
        expect(snapshot().error?.track).toBe(b);
        player.succeed('playUri');

        engine.next();
        await settleCue();

        expect(snapshot().phase).toBe('playing');
        expect(snapshot().error).toBeNull();
        expect(snapshot().currentTrack).toBe(c);
        expect(snapshot().queue).toEqual(all.tracks);
        // Back from there is the track that played before the failed one.
        engine.previous();
        await settleCue();
        expect(snapshot().currentTrack).toBe(a);
    });

    it('Next after the last track failed goes to the first one, and there is one more after that', async () => {
        const { engine, flush, player, settleCue, snapshot } = setup();
        engine.selectTrack(c, all, [d]);
        await flush();
        player.fail('playUri', new Error('Track is not available'));
        engine.next();
        await flush();
        expect(snapshot()).toMatchObject({ phase: 'error', canSkipNext: true, nextTrack: a });

        player.succeed('playUri');
        engine.next();
        await settleCue();
        expect(snapshot()).toMatchObject({ phase: 'playing', currentTrack: a, nextTrack: b });
    });

    it('picking another track moves on from the error', async () => {
        const { engine, flush, player, settleCue, snapshot } = await playing();
        player.fail('playUri', new Error('Track is not available'));
        engine.next();
        await flush();
        player.succeed('playUri');

        engine.selectTrack(c, all, [d]);
        await settleCue();

        expect(snapshot().phase).toBe('playing');
        expect(snapshot().error).toBeNull();
        expect(snapshot().currentTrack).toBe(c);
    });

    it('says when the reason is that Spotify could not be reached', async () => {
        const { engine, flush, player, snapshot } = setup();
        player.fail('playUri', Object.assign(new Error('Connection attempt failed.'), { code: 'CONNECTION_FAILED' }));

        engine.selectTrack(a, all, [b]);
        await flush();

        expect(snapshot().phase).toBe('error');
        expect(snapshot().error).toEqual({ track: a, message: 'Connection attempt failed.', connection: true });

        player.succeed('playUri');
        engine.retry();
        await flush();
        expect(snapshot().phase).toBe('playing');
        expect(snapshot().error).toBeNull();
    });
});

describe("Spotify's own queue", () => {
    it('holds at most one track of ours, however many tracks are played', async () => {
        const { engine, advance, player, settleCue } = await playing();
        expect(player.callsOf('queue')).toEqual(['queue b']);

        engine.next();
        await settleCue();
        await advance(35000);
        await settleCue();

        // Two more tracks were played; nothing more was queued.
        expect(player.callsOf('play')).toEqual(['play a', 'play b', 'play c']);
        expect(player.callsOf('queue')).toEqual(['queue b']);
    });

    it('gets another track only once Spotify has taken the one that was there', async () => {
        const { advance, player, report, settleCue, snapshot } = await playing();
        report({ uri: a.uri, isPaused: false });

        // "Next" on a remote: Spotify moves to the track in its queue.
        report({ uri: b.uri, isPaused: false, position: 0 });
        await advance(0);

        expect(snapshot().currentTrack).toBe(b);
        expect(player.callsOf('queue')).toEqual(['queue b', 'queue c']);
        await settleCue();
        expect(player.callsOf('queue')).toEqual(['queue b', 'queue c']);
    });

    it('does not count a track whose queueing failed', async () => {
        const { engine, flush, player, settleCue } = setup();
        player.fail('queue', new Error('The request failed.'));
        engine.selectTrack(a, all, [b, c]);
        await flush();

        player.succeed('queue');
        engine.next();
        await settleCue();

        expect(player.callsOf('queue')).toEqual(['queue b', 'queue c']);
    });
});

describe('what Spotify reports', () => {
    it('ignores reports of the track it just left until the new one is confirmed', async () => {
        const { engine, player, report, settleCue, snapshot } = await playing();
        engine.next();
        await settleCue();

        // A late report of a, after the engine moved to b.
        report({ uri: a.uri, isPaused: true });
        expect(snapshot().currentTrack).toBe(b);
        expect(snapshot().phase).toBe('playing');
        expect(player.callsOf('play')).toEqual(['play a', 'play b']);
    });

    it('stops ignoring them after a while even when the new track is never confirmed', async () => {
        const { engine, advance, report, settleCue, snapshot } = await playing();
        engine.next();
        await settleCue();
        await advance(TRACK_CHANGE_GUARD_MS);

        report({ uri: c.uri, isPaused: false, position: 0 });
        await advance(0);

        expect(snapshot().currentTrack).toBe(c);
    });

    it('follows a skip pressed on a remote to the next track, past its intro', async () => {
        const { advance, player, report, snapshot } = await playing();
        report({ uri: a.uri });

        report({ uri: b.uri, isPaused: false, position: 0 });
        await advance(0);

        expect(snapshot().phase).toBe('playing');
        expect(snapshot().currentTrack).toBe(b);
        expect(snapshot().queue).toEqual([c, ...all.tracks]);
        expect(snapshot().canSkipPrevious).toBe(true);
        // Spotify is already playing it: only the intro is skipped.
        expect(player.calls.slice(2)).toEqual(['seek 15000', 'queue c']);
        expect(snapshot().countdown.endsAt).toBe(Date.now() + 30000);
    });

    it('a skip on a remote during a rest ends the rest and follows it', async () => {
        const { advance, player, report, snapshot } = await playing({ options: REST_FIRST });
        report({ uri: a.uri });
        await advance(30000);
        report({ isPaused: true });

        report({ uri: b.uri, isPaused: false, position: 0 });
        await advance(0);

        expect(snapshot().phase).toBe('playing');
        expect(snapshot().rest).toBeNull();
        expect(snapshot().currentTrack).toBe(b);

        await advance(10000);
        expect(player.callsOf('play')).toEqual(['play a']);
    });

    it('goes to its own next track when Spotify plays something that is not in the queue', async () => {
        const { report, settleCue, snapshot } = await playing();
        report({ uri: a.uri });

        report({ uri: 'spotify:track:other', isPaused: false, position: 0 });
        await settleCue();

        expect(snapshot().currentTrack).toBe(b);
        expect(snapshot().phase).toBe('playing');
    });

    it('goes to the first track when Spotify plays something else after the last one', async () => {
        const { engine, flush, report, settleCue, snapshot } = setup();
        engine.selectTrack(d, all, []);
        await flush();
        report({ uri: d.uri });

        report({ uri: 'spotify:track:other', isPaused: false, position: 0 });
        await settleCue();

        expect(snapshot()).toMatchObject({ phase: 'playing', currentTrack: a });
    });

    it('play pressed on a remote during a rest: the music is paused again and stays paused', async () => {
        const { advance, player, report, settleCue, snapshot } = await playing({ options: REST_FIRST });
        report({ uri: a.uri });
        await advance(30000);
        report({ isPaused: true });

        report({ isPaused: false });
        await settleCue();

        expect(snapshot().phase).toBe('paused');
        expect(snapshot().currentTrack).toBe(b);
        expect(player.calls.slice(2)).toEqual(['pause', 'pause', 'play b', 'pause', 'seek 15000']);

        await advance(60000);
        expect(player.callsOf('resume')).toEqual([]);
    });

    it('a restart of the track (previous on a remote) goes back through the history', async () => {
        const { advance, report, settleCue, snapshot } = await playing();
        report({ uri: a.uri });
        // Spotify took b from its queue (next on a remote), so nothing of ours is left there but c.
        report({ uri: b.uri, isPaused: false, position: 0 });
        await advance(0);
        report({ position: 20000 });

        report({ position: 0 });
        await settleCue();

        expect(snapshot().currentTrack).toBe(a);
    });

    it('with the timer off nothing is queued in Spotify, and a restart is always "previous"', async () => {
        const { engine, player, report, settleCue, snapshot } = await playing({ config: { timerMode: 'off' } });
        engine.next();
        await settleCue();
        report({ uri: b.uri, isPaused: false, position: 40000 });

        report({ position: 0 });
        await settleCue();

        expect(player.callsOf('queue')).toEqual([]);
        expect(snapshot().currentTrack).toBe(a);
    });

    it("next on a remote that lands on our own track, still in Spotify's queue, goes on to the next", async () => {
        const { engine, flush, player, report, settleCue, snapshot } = setup();
        engine.selectTrack(a, all, [b, c, d]);
        await flush();
        // The engine goes to b by itself. Spotify still has the b that was
        // queued for it, and its queue cannot be edited.
        engine.next();
        await settleCue();
        report({ uri: b.uri, isPaused: false, position: 40000 });

        // Next on a remote: Spotify plays the queued b, from the top.
        report({ position: 0 });
        await settleCue();

        expect(snapshot().currentTrack).toBe(c);
        expect(snapshot().queue).toEqual([d, ...all.tracks]);
        // That b is gone from Spotify's queue now, so the next of ours goes in.
        expect(player.callsOf('queue')).toEqual(['queue b', 'queue d']);
    });

    it("next on a remote that lands on a track of ours played earlier goes on, not back", async () => {
        const { engine, flush, report, settleCue, snapshot } = setup();
        engine.selectTrack(a, all, [b, c, d]);
        await flush();
        engine.next();
        await settleCue();
        engine.next();
        await settleCue();
        report({ uri: c.uri, isPaused: false, position: 20000 });
        expect(snapshot().currentTrack).toBe(c);

        // Spotify plays the b that is still in its queue.
        report({ uri: b.uri, isPaused: false, position: 0 });
        await settleCue();

        expect(snapshot().currentTrack).toBe(d);
        expect(snapshot().queue).toEqual(all.tracks);
    });

    it('does nothing with reports while idle', async () => {
        const { player, report, snapshot } = setup();

        report({ uri: a.uri, isPaused: false });
        report({ uri: b.uri, isPaused: false });

        expect(snapshot().phase).toBe('idle');
        expect(player.calls).toEqual([]);
    });
});

describe('signing out', () => {
    it('stops a rest in progress and forgets everything', async () => {
        const { engine, advance, player, snapshot } = await playing();
        await advance(30000);
        const before = [...player.calls];

        engine.reset();

        expect(snapshot()).toMatchObject({
            phase: 'idle',
            currentTrack: undefined,
            queue: [],
            rest: null,
            canSkipNext: false,
            canSkipPrevious: false,
            error: null,
        });
        expect(snapshot().selection).toMatchObject({ sourceId: null, tempo: null, listed: [] });

        // The rest's time comes, and a long while after: no command is sent.
        await advance(600000);
        expect(player.calls).toEqual(before);
        expect(snapshot().phase).toBe('idle');
    });

    it('stops the countdown', async () => {
        const { engine, advance, player, snapshot } = await playing();

        engine.reset();
        await advance(600000);

        expect(player.calls).toEqual(['play a', 'queue b']);
        expect(snapshot().countdown).toEqual({ endsAt: null, remaining: null, total: null, endsWith: null, timeIsUp: false });
    });

    it('stops a cue halfway: nothing follows the call that was open', async () => {
        const { engine, advance, flush, player, snapshot } = await playing();
        const release = player.hold('playUri');
        engine.next();
        await flush();

        engine.reset();
        release();
        await advance(600000);

        expect(player.calls.slice(2)).toEqual(['play b']);
        expect(snapshot().phase).toBe('idle');
        expect(snapshot().currentTrack).toBeUndefined();
    });

    it('can be used again by the next account', async () => {
        const { engine, flush, snapshot } = await playing();
        engine.reset();

        engine.selectTrack(c, all, [d]);
        await flush();

        expect(snapshot().phase).toBe('playing');
        expect(snapshot().currentTrack).toBe(c);
    });
});

describe('the queue follows the tempo filter from anywhere', () => {
    const slow1 = track('slow1', 100);
    const slow2 = track('slow2', 102);
    const mid = track('mid', 120);
    const fast1 = track('fast1', 150);
    const fast2 = track('fast2', 152);
    const playlist = sourceOf([slow1, slow2, mid, fast1, fast2]);

    const started = async (options: Parameters<typeof setup>[0] = {}) => {
        const ctx = setup(options);
        ctx.engine.selectTrack(slow1, playlist, [slow2, mid, fast1, fast2]);
        await ctx.flush();
        return ctx;
    };

    it('plus and minus on the now-playing screen rebuild the queue with no track list open', async () => {
        const { engine, player, snapshot } = await started();

        engine.setTempo(150);

        expect(snapshot().queue).toEqual([fast1, fast2]);
        expect(snapshot().tempo).toMatchObject({ mode: 'single', selected: 150, current: 150, next: 150 });
        expect(snapshot().selection).toMatchObject({ sourceId: 'playlist-1', tempo: 150, listed: [fast1, fast2] });
        // What is playing keeps playing.
        expect(snapshot().currentTrack).toBe(slow1);
        expect(player.callsOf('play')).toEqual(['play slow1']);
    });

    it('a new range in Settings rebuilds the queue', async () => {
        const { engine, snapshot } = await started();
        engine.setTempo(150);
        const revision = snapshot().selection.revision;

        engine.configure({ ...baseConfig, bpmRange: 1 });

        expect(snapshot().queue).toEqual([fast1, fast1]);
        expect(snapshot().selection.revision).toBeGreaterThan(revision);
    });

    it('a new range leaves the queue alone when no tempo is chosen', async () => {
        const { engine, snapshot } = await started();

        engine.configure({ ...baseConfig, bpmRange: 1 });

        expect(snapshot().queue).toEqual([slow2, mid, fast1, fast2]);
    });

    it('a queue rebuilt while a track is being started goes on after that track', async () => {
        const { engine, flush, player, settleCue, snapshot } = await started({ config: { bpmRange: 20 } });
        const release = player.hold('playUri');
        engine.next();
        await flush();
        expect(snapshot().targetTrack).toBe(slow2);

        engine.setTempo(100);

        expect(snapshot().selection.listed).toEqual([slow1, slow2, mid]);
        expect(snapshot().queue).toEqual([mid, slow1, slow2, mid]);

        release();
        await settleCue();
        expect(snapshot().currentTrack).toBe(slow2);
        expect(snapshot().queue).toEqual([mid, slow1, slow2, mid]);
    });

    it('a track picked in another playlist does not bring along the tempo chosen in the first', async () => {
        const { engine, flush, snapshot } = await started();
        engine.setTempo(150);
        const x = track('x', 100);
        const y = track('y', 130);
        const z = track('z', 160);

        engine.selectTrack(x, sourceOf([x, y, z], 'playlist-2'), [y, z]);
        await flush();
        expect(snapshot().selection).toMatchObject({ sourceId: 'playlist-2', tempo: null, listed: [x, y, z] });

        engine.configure({ ...baseConfig, bpmRange: 1 });

        expect(snapshot().queue).toEqual([y, z]);
    });

    it('a track picked from a narrowed list keeps that tempo for the rebuilds that follow', async () => {
        const { engine, flush, snapshot } = setup();

        engine.selectTrack(fast1, playlist, [fast2], 150, [fast1, fast2]);
        await flush();
        expect(snapshot().selection).toMatchObject({ sourceId: 'playlist-1', tempo: 150, listed: [fast1, fast2] });
        expect(snapshot().queue).toEqual([fast2, fast1, fast2]);

        engine.configure({ ...baseConfig, bpmRange: 1 });

        expect(snapshot().selection.listed).toEqual([fast1]);
        expect(snapshot().queue).toEqual([fast1, fast1]);
    });

    it('a rebuilt queue goes on after the track that is playing', async () => {
        const { engine, snapshot } = await started();

        engine.setTempo(100);

        expect(snapshot().selection.listed).toEqual([slow1, slow2]);
        expect(snapshot().queue).toEqual([slow2, slow1, slow2]);
    });

    it('a tempo no track has keeps the queue, so the music does not stop', async () => {
        const { engine, snapshot } = await started();

        engine.setTempo(300);

        expect(snapshot().selection.listed).toEqual([]);
        expect(snapshot().queue).toEqual([slow2, mid, fast1, fast2]);
    });

    it('settings that come with a tempo rebuild the queue once, from both', async () => {
        const other = sourceOf([track('x', 150), track('y', 158)], 'playlist-2');
        const { engine, snapshot } = await started({ config: { tempoMode: 'pattern', patternSteps: stepsFromTempos([150, 100]) } });

        engine.configure({ ...baseConfig, tempoMode: 'single', bpmRange: 1 }, { tempo: 150, source: other });

        expect(snapshot().selection).toMatchObject({ sourceId: 'playlist-2', tempo: 150, listed: [other.tracks[0]] });
        expect(snapshot().queue[0]).toBe(other.tracks[0]);
    });

    it('settings that come with a tempo no track has leave the queue as it was, not half changed', async () => {
        const { engine, snapshot } = await started({ config: { tempoMode: 'pattern', patternSteps: stepsFromTempos([150, 100]) } });
        const before = snapshot().queue;

        engine.configure({ ...baseConfig, tempoMode: 'single' }, { tempo: 300, source: playlist });

        expect(snapshot().queue).toEqual(before);
    });

    it('choosing a tempo on a playlist makes that playlist the source', async () => {
        const other = sourceOf([track('x', 150), track('y', 151)], 'playlist-2');
        const { engine, snapshot } = await started();

        engine.chooseTempo(150, other);

        expect(snapshot().selection.sourceId).toBe('playlist-2');
        expect(snapshot().queue).toEqual(other.tracks);
    });

    describe('and the order of the playlist', () => {
        const ids = (tracks: readonly { id: string }[]) => tracks.map(({ id }) => id);
        const list = sourceOf(['a', 'b', 'c', 'd', 'e', 'f'].map((id, index) => track(id, index % 2 ? 150 : 110)));

        it('keeps it: a tempo only leaves tracks out', async () => {
            const { engine, flush, snapshot } = setup({ random: () => 0 });
            engine.chooseTempo(150, list);
            expect(ids(snapshot().selection.listed)).toEqual(['b', 'd', 'f']);
            engine.selectTrack(list.tracks[1], list, [list.tracks[3], list.tracks[5]], 150, snapshot().selection.listed);
            await flush();
            engine.setTempo(null);
            expect(ids(snapshot().selection.listed)).toEqual(['a', 'b', 'c', 'd', 'e', 'f']);
            expect(snapshot().selection.shuffled).toBe(false);
        });

        it('goes on from the place of the track that is on, also when that one is not at the tempo', async () => {
            const { engine, flush, snapshot } = setup();
            engine.selectTrack(list.tracks[2], list, list.tracks.slice(3));
            await flush();
            engine.setTempo(150);
            expect(ids(snapshot().queue)).toEqual(['d', 'f']);
            engine.setTempo(110);
            expect(ids(snapshot().queue).slice(0, 2)).toEqual(['e', 'a']);
        });

        it('stays shuffled, in the same order, until it is played in order', async () => {
            const { engine, flush, player, snapshot } = setup({ random: () => 0 });
            engine.playShuffled(list, null);
            await flush();
            const shuffled = ids(snapshot().selection.listed);
            expect(shuffled).not.toEqual(['a', 'b', 'c', 'd', 'e', 'f']);
            expect([...shuffled].sort()).toEqual(['a', 'b', 'c', 'd', 'e', 'f']);
            engine.setTempo(150);
            expect(ids(snapshot().selection.listed)).toEqual(shuffled.filter(id => 'bdf'.includes(id)));
            engine.chooseTempo(null, list);
            expect(ids(snapshot().selection.listed)).toEqual(shuffled);
            const { listed } = snapshot().selection;
            engine.selectTrack(listed[3], list, listed.slice(4), null, listed);
            await flush();
            engine.setTempo(110);
            expect(ids(snapshot().selection.listed)).toEqual(shuffled.filter(id => 'ace'.includes(id)));
            expect(snapshot().selection.shuffled).toBe(true);

            engine.playInOrder(list, 150);
            await flush();
            expect(player.callsOf('play').pop()).toBe('play b');
            expect(ids(snapshot().selection.listed)).toEqual(['b', 'd', 'f']);
            expect(snapshot().selection.shuffled).toBe(false);
        });

        it('has another order each time Shuffle is pressed', () => {
            let seed = 1;
            const { engine, snapshot } = setup({ random: () => { seed = (seed * 16807) % 2147483647; return seed / 2147483647; } });
            const orders = [1, 2, 3, 4].map(() => {
                engine.playShuffled(list, null);
                return ids(snapshot().selection.listed).join('');
            });
            expect(new Set(orders).size).toBeGreaterThan(1);
        });

        it('is not shuffled in the next playlist', async () => {
            const { engine, flush, snapshot } = setup({ random: () => 0 });
            engine.playShuffled(list, null);
            await flush();
            engine.chooseTempo(150, { ...list, id: 'playlist-2' });
            expect(snapshot().selection.shuffled).toBe(false);
            expect(ids(snapshot().selection.listed)).toEqual(['b', 'd', 'f']);
        });

        it('is still known after a pick in a tempo pattern', async () => {
            const { engine, flush, snapshot } = setup({ config: { tempoMode: 'pattern', patternSteps: stepsFromTempos([150, 110]) } });
            engine.selectTrack(list.tracks[3], list, [], null, [1, 0, 3, 2, 5, 4].map(index => list.tracks[index]), 0);
            await flush();
            // The rows below it.
            expect(ids(snapshot().queue).slice(0, 2)).toEqual(['c', 'f']);
            engine.configure({ ...baseConfig });
            expect(ids(snapshot().selection.listed)).toEqual(['a', 'b', 'c', 'd', 'e', 'f']);
        });
    });

});

describe('the tempo pattern', () => {
    const f1 = track('f1', 150);
    const f2 = track('f2', 152);
    const s1 = track('s1', 110);
    const s2 = track('s2', 112);
    const other = track('other', 130);
    const playlist = sourceOf([s1, s2, other, f1, f2]);
    const patternMode = { tempoMode: 'pattern' as const, patternSteps: stepsFromTempos([150, 110]) };

    /** Plays `count` tracks by pressing Next, and gives the ids in the order they came. */
    const playThrough = async (ctx: ReturnType<typeof setup>, count: number) => {
        const played = [ctx.snapshot().currentTrack?.id];
        for (let index = 1; index < count; index++) {
            if (!ctx.snapshot().canSkipNext) {
                break;
            }
            ctx.engine.next();
            await ctx.settleCue();
            played.push(ctx.snapshot().currentTrack?.id);
        }
        return played;
    };

    it('plays one track per step and starts over after the last step', async () => {
        const ctx = setup({ config: patternMode });
        ctx.engine.playShuffled(playlist, null);
        await ctx.flush();

        expect(await playThrough(ctx, 4)).toEqual(['f1', 's1', 'f2', 's2']);
    });

    it('tells the step, the step count and the tempo now and next', async () => {
        const ctx = setup({ config: patternMode });
        ctx.engine.playShuffled(playlist, null);
        await ctx.flush();

        expect(ctx.snapshot().tempo).toMatchObject({ mode: 'pattern', stepCount: 2, step: 0, current: 150, nextStep: 1, next: 110 });
        expect(ctx.snapshot().nextTrack).toBe(s1);

        ctx.engine.next();
        await ctx.settleCue();

        expect(ctx.snapshot().tempo).toMatchObject({ step: 1, current: 110, nextStep: 0, next: 150 });
    });

    it('matches a step with the same inclusive window as the one tempo', async () => {
        const low = track('low', 150);
        const high = track('high', 155);
        const over = track('over', 156);
        const ctx = setup({ config: patternMode });
        ctx.engine.playShuffled(sourceOf([low, high, over, s1]), null);
        await ctx.flush();

        expect(ctx.snapshot().selection.listed).toEqual([low, high, s1]);
    });

    it('lists the tracks that some step matches', async () => {
        const ctx = setup({ config: patternMode });
        ctx.engine.playShuffled(playlist, null);
        await ctx.flush();

        expect(ctx.snapshot().selection.listed).toEqual([s1, s2, f1, f2]);
    });

    it('passes over a step with no matching tracks', async () => {
        const ctx = setup({ config: { tempoMode: 'pattern', patternSteps: stepsFromTempos([150, 200, 110]) } });
        ctx.engine.playShuffled(playlist, null);
        await ctx.flush();

        expect(ctx.snapshot().tempo).toMatchObject({ stepCount: 3, step: 0, nextStep: 2, next: 110 });
        expect(await playThrough(ctx, 4)).toEqual(['f1', 's1', 'f2', 's2']);
    });

    it('plays a three-step pattern with a repeated tempo: fast, slow, fast', async () => {
        const f3 = track('f3', 154);
        const ctx = setup({ config: { tempoMode: 'pattern', patternSteps: stepsFromTempos([150, 110, 150]) } });
        ctx.engine.playShuffled(sourceOf([s1, s2, f1, f2, f3]), null);
        await ctx.flush();
        const played = await playThrough(ctx, 6);

        expect(played.map(id => id?.[0])).toEqual(['f', 's', 'f', 'f', 's', 'f']);
    });

    it('has nothing to play when no step matches any track', async () => {
        const ctx = setup({ config: { tempoMode: 'pattern', patternSteps: stepsFromTempos([200, 210]) } });
        ctx.engine.playShuffled(playlist, null);
        await ctx.flush();

        expect(ctx.snapshot().phase).toBe('idle');
        expect(ctx.player.calls).toEqual([]);
    });

    describe('assumption: a step that has used all its tracks starts over', () => {
        it('restartExhaustedTempoStep on (default): the steps go round for ever', async () => {
            const ctx = setup({ config: patternMode });
            ctx.engine.playShuffled(playlist, null);
            await ctx.flush();

            expect(await playThrough(ctx, 9)).toEqual(['f1', 's1', 'f2', 's2', 'f1', 's1', 'f2', 's2', 'f1']);
        });

    });

    describe('assumption: shuffle shuffles within each step', () => {
        // This random source reverses a list of two.
        const reversing = () => 0;

        it('shuffleWithinTempoStep on (default): each step is shuffled, the steps keep their order', async () => {
            const ctx = setup({ config: patternMode, random: reversing });
            ctx.engine.playShuffled(playlist, null);
            await ctx.flush();

            expect(await playThrough(ctx, 4)).toEqual(['f2', 's2', 'f1', 's1']);
        });

        it('shuffleWithinTempoStep off: each step plays in playlist order even when shuffled', async () => {
            const ctx = setup({ config: patternMode, random: reversing, options: { shuffleWithinTempoStep: false } });
            ctx.engine.playShuffled(playlist, null);
            await ctx.flush();

            expect(await playThrough(ctx, 4)).toEqual(['f1', 's1', 'f2', 's2']);
        });

        it('a picked track is not a shuffle: the steps play in playlist order after it', async () => {
            const ctx = setup({ config: patternMode, random: reversing });
            ctx.engine.selectTrack(s2, playlist, []);
            await ctx.flush();

            expect(ctx.snapshot().tempo).toMatchObject({ step: 1, current: 110, nextStep: 0 });
            expect(await playThrough(ctx, 4)).toEqual(['s2', 'f1', 's1', 'f2']);
        });
    });

    it('a picked track that fits no step starts the pattern from its first step', async () => {
        const ctx = setup({ config: patternMode });
        ctx.engine.selectTrack(other, playlist, []);
        await ctx.flush();

        expect(ctx.snapshot().tempo).toMatchObject({ step: null, current: null, nextStep: 0, next: 150 });
        expect(await playThrough(ctx, 3)).toEqual(['other', 'f1', 's1']);
    });

    it('runs on the timer like any queue', async () => {
        const ctx = setup({ config: patternMode });
        ctx.engine.playShuffled(playlist, null);
        await ctx.flush();

        await ctx.advance(35000);
        await ctx.settleCue();
        expect(ctx.snapshot().currentTrack).toBe(s1);

        await ctx.advance(35000);
        await ctx.settleCue();
        expect(ctx.snapshot().currentTrack).toBe(f2);
    });

    it('switching from one tempo to the pattern rebuilds the queue, and back again', async () => {
        const ctx = setup();
        ctx.engine.selectTrack(f1, playlist, [f2]);
        await ctx.flush();

        ctx.engine.configure({ ...baseConfig, ...patternMode });

        expect(ctx.snapshot().tempo).toMatchObject({ mode: 'pattern', step: 0, nextStep: 1 });
        expect(ctx.snapshot().queue).toEqual([s1, f2]);

        ctx.engine.configure({ ...baseConfig });

        expect(ctx.snapshot().tempo).toMatchObject({ mode: 'single', stepCount: 0, step: null });
        // In the order of the playlist, from the one that is playing.
        expect(ctx.snapshot().queue.slice(0, 6)).toEqual([...playlist.tracks.slice(playlist.tracks.indexOf(f1) + 1), ...playlist.tracks].slice(0, 6));
    });

    it('a queue rebuilt while a track is being started goes on from that track, without it', async () => {
        const { engine, flush, player, settleCue, snapshot } = setup({ config: patternMode });
        engine.selectTrack(f1, playlist, []);
        await flush();
        const release = player.hold('playUri');
        engine.next();
        await flush();
        expect(snapshot().targetTrack).toBe(s1);

        engine.configure({ ...baseConfig, ...patternMode, bpmRange: 3 });

        // s1 is the slow step, so the fast step is next; s1 itself is not queued again.
        expect(snapshot().nextTrack).toBe(f2);
        expect(snapshot().queue).not.toContain(s1);

        release();
        await settleCue();
        expect(snapshot().currentTrack).toBe(s1);
        expect(snapshot().nextTrack).toBe(f2);
        expect(snapshot().tempo).toMatchObject({ current: 110, next: 150 });
    });

    it('a changed pattern or range rebuilds the queue', async () => {
        const ctx = setup({ config: patternMode });
        ctx.engine.playShuffled(playlist, null);
        await ctx.flush();

        ctx.engine.configure({ ...baseConfig, tempoMode: 'pattern', patternSteps: stepsFromTempos([150, 130]) });
        expect(ctx.snapshot().queue).toEqual([other, f2]);

        ctx.engine.configure({ ...baseConfig, tempoMode: 'pattern', patternSteps: stepsFromTempos([150, 130]), bpmRange: 1 });
        expect(ctx.snapshot().selection.listed).toEqual([other, f1]);
    });

    it('the one tempo is only remembered while the pattern is on', async () => {
        const ctx = setup({ config: patternMode });
        ctx.engine.playShuffled(playlist, null);
        await ctx.flush();
        const queue = ctx.snapshot().queue;

        ctx.engine.setTempo(110);

        expect(ctx.snapshot().tempo.selected).toBe(110);
        expect(ctx.snapshot().queue).toEqual(queue);
    });
});

describe('one tempo stays as it was', () => {
    it('a picked track is followed by the tracks listed below it, in that order', async () => {
        const { advance, settleCue, snapshot } = await playing({ random: () => 0 });

        expect(snapshot().queue).toEqual([b, c]);
        await advance(35000);
        await settleCue();
        expect(snapshot().currentTrack).toBe(b);
        expect(snapshot().tempo).toEqual({
            mode: 'single', selected: null, stepCount: 0, step: null, current: null, nextStep: null, next: null,
        });
    });
});

describe('subscribing', () => {
    it('tells its listeners of every change and gives the same snapshot until one', async () => {
        const { engine, flush, snapshot } = setup();
        const listener = jest.fn();
        const unsubscribe = engine.subscribe(listener);
        const before = snapshot();
        expect(snapshot()).toBe(before);

        engine.selectTrack(a, all, [b]);
        await flush();

        expect(listener).toHaveBeenCalled();
        expect(snapshot()).not.toBe(before);

        const settled = snapshot();
        expect(snapshot()).toBe(settled);
        unsubscribe();
        listener.mockClear();
        engine.next();
        await flush();
        expect(listener).not.toHaveBeenCalled();
    });

    it('settled() resolves once no command is in flight', async () => {
        jest.useRealTimers();
        const { engine, snapshot } = setup();

        engine.selectTrack(a, all, [b]);
        await engine.settled();

        expect(snapshot().phase).toBe('playing');
        engine.reset();
    });
});

describe('awkward orders found in review', () => {
    it('picking the playing track again (reached by the engine itself) restarts it, and stays on it', async () => {
        const { engine, flush, report, settleCue, snapshot, player } = setup();
        engine.selectTrack(a, all, [b, c, d]);
        await flush();
        engine.next();
        await settleCue();
        report({ uri: b.uri, isPaused: false, position: 40000 });
        expect(snapshot().currentTrack).toBe(b);

        engine.selectTrack(b, all, [c, d]);
        await flush();
        expect(player.state.position).toBe(0);
        // Spotify reports the restart, after the call has returned.
        report({});
        await settleCue();

        expect(snapshot().currentTrack).toBe(b);
        expect(player.callsOf('play')).toEqual(['play a', 'play b', 'play b']);
    });

    it('picking the playing track again restarts it, also when the engine reached it on the timer', async () => {
        const { engine, advance, report, settleCue, snapshot, player } = await playing();
        await advance(35000);
        await settleCue();
        expect(snapshot().currentTrack).toBe(b);
        report({ uri: b.uri, isPaused: false, position: 25000 });

        engine.selectTrack(b, all, [c]);
        await advance(0);
        report({});
        await settleCue();

        expect(snapshot().currentTrack).toBe(b);
        expect(player.callsOf('play')).toEqual(['play a', 'play b', 'play b']);
    });

    it('back from the background, Spotify is on our next track: the engine takes it over and stays on it', async () => {
        const { flush, report, settleCue, snapshot } = await playing();
        report({ uri: a.uri, isPaused: false, position: 10000 });
        jest.setSystemTime(Date.now() + 300000);

        // Spotify played a to its end and went on to b, the track of ours in its queue.
        report({ uri: b.uri, isPaused: false, position: 100000 });
        await flush();
        expect(snapshot().currentTrack).toBe(b);
        // The report of the engine's seek to the intro.
        report({});
        await settleCue();

        expect(snapshot().currentTrack).toBe(b);
    });

    it('back from the background, timer first: the rest ends and the music goes on', async () => {
        const { engine, advance, flush, report, snapshot } = await playing({ options: REST_FIRST });
        report({ uri: a.uri, isPaused: false, position: 10000 });
        jest.setSystemTime(Date.now() + 300000);

        engine.sync();
        await flush();
        expect(snapshot().phase).toBe('resting');
        // What Spotify reports now: it had gone on to b by itself, and the engine paused it.
        report({ uri: b.uri, isPaused: true, position: 100000 });
        await advance(60000);

        expect(snapshot().phase).toBe('playing');
    });

    it('error, rebuild, retry: the queue does not hold the playing track', async () => {
        const { engine, flush, player, snapshot } = setup();
        player.fail('playUri', new Error('nope'));
        engine.selectTrack(a, all, [b, c, d], 120, [a, b, c, d]);
        await flush();
        expect(snapshot().phase).toBe('error');

        engine.configure({ ...baseConfig, bpmRange: 6 });
        player.succeed('playUri');
        engine.retry();
        await flush();

        expect(snapshot().currentTrack).toBe(a);
        expect(snapshot().queue).not.toContain(a);
    });

    it("T6 'atRestStart': when the next track cannot be cued, the music does not play on", async () => {
        const { advance, player, snapshot } = await playing({ options: { cueNextTrack: 'atRestStart' } });
        player.fail('playUri', new Error('nope'));

        await advance(30000);

        expect(snapshot().phase).toBe('error');
        expect(player.state.isPaused).toBe(true);
    });

    it('back to one tempo with a tempo no track has: the pattern does not go on feeding the queue', async () => {
        const f1 = track('f1', 150);
        const f2 = track('f2', 152);
        const s1 = track('s1', 110);
        const s2 = track('s2', 112);
        const playlist = sourceOf([s1, s2, f1, f2]);
        const { engine, flush, settleCue, snapshot } = setup();
        engine.chooseTempo(300, playlist);
        engine.selectTrack(f1, playlist, [f2], 300, []);
        await flush();
        engine.configure({ ...baseConfig, tempoMode: 'pattern', patternSteps: stepsFromTempos([150, 110]) });
        const patternQueue = snapshot().queue.length;
        engine.configure({ ...baseConfig, tempoMode: 'single', patternSteps: stepsFromTempos([150, 110]) });
        expect(snapshot().queue.length).toBe(patternQueue);
        engine.next();
        await settleCue();
        engine.next();
        await settleCue();

        // Both of the queue that was kept are played now. It starts over, without the pattern.
        expect(snapshot().tempo.mode).toBe('single');
        expect(snapshot().queue.map(({ id }) => id)).toEqual(['f1', 's1', 'f2']);
    });

    it('a pattern with a repeated tempo does not play the same track twice while others wait', async () => {
        const f1 = track('f1', 150);
        const f2 = track('f2', 152);
        const f3 = track('f3', 154);
        const s1 = track('s1', 110);
        const s2 = track('s2', 112);
        const ctx = setup({ config: { tempoMode: 'pattern', patternSteps: stepsFromTempos([150, 110, 150]) } });
        ctx.engine.playShuffled(sourceOf([s1, s2, f1, f2, f3]), null);
        await ctx.flush();
        const played = [ctx.snapshot().currentTrack?.id];
        for (let index = 1; index < 6; index++) {
            ctx.engine.next();
            await ctx.settleCue();
            played.push(ctx.snapshot().currentTrack?.id);
        }

        const fast = played.filter(id => id?.[0] === 'f');
        expect(fast.slice(0, 3).sort()).toEqual(['f1', 'f2', 'f3']);
    });

    it('off mode keeps to its beat after the background', async () => {
        const { engine, flush, snapshot } = await playing({ config: { timerMode: 'off' } });
        const start = Date.now();
        jest.setSystemTime(start + 40000);
        engine.sync();
        await flush();
        expect(snapshot().countdown.endsAt).toBe(start + 60000);
    });

    it('"previous" on a remote still works after the playing track was picked again', async () => {
        const { engine, advance, flush, report, settleCue, snapshot } = await playing({ config: { timerMode: 'off' } });
        engine.next();
        await settleCue();
        engine.next();
        await settleCue();
        report({ uri: c.uri, isPaused: false, position: 40000 });
        engine.previous();
        await settleCue();
        report({ uri: b.uri, isPaused: false, position: 15000 });
        await advance(5000);
        report({ position: 20000 });

        report({ position: 0 });
        await flush();
        await settleCue();

        expect(snapshot().currentTrack).toBe(a);
    });

    it('rest mode: when Spotify had gone on by itself before the rest, our next track follows it', async () => {
        const { engine, advance, flush, player, report, settleCue, snapshot } = await playing({ config: { timerMode: 'rest', afterRest: 'sameTrack' } });
        report({ uri: a.uri, isPaused: false, position: 10000 });
        jest.setSystemTime(Date.now() + 300000);
        engine.sync();
        await flush();
        report({ uri: b.uri, isPaused: true, position: 100000 });
        expect(snapshot().phase).toBe('resting');

        await advance(5000);
        await settleCue();

        expect(snapshot().phase).toBe('playing');
        expect(snapshot().currentTrack).toBe(b);
        expect(player.callsOf('play')).toEqual(['play a', 'play b']);
    });

    it("'atRestStart': when Spotify left the cued track during the rest, that track is cued again", async () => {
        const { advance, player, settleCue, snapshot } = await playing({ options: { cueNextTrack: 'atRestStart' } });
        await advance(30000);
        await settleCue();
        player.state.uri = 'spotify:track:other';

        await advance(5000);
        await settleCue();

        expect(snapshot().phase).toBe('playing');
        expect(snapshot().currentTrack).toBe(b);
        expect(snapshot().queue).toEqual([c, ...all.tracks]);
        expect(player.callsOf('play')).toEqual(['play a', 'play b', 'play b']);
    });

    it('a failed play stops the music that was on, and Next or Retry starts it again', async () => {
        const { engine, flush, player, settleCue, snapshot } = await playing();
        player.fail('playUri', new Error('nope'));
        engine.next();
        await flush();
        expect(snapshot().phase).toBe('error');
        expect(player.state.isPaused).toBe(true);

        player.succeed('playUri');
        engine.retry();
        await settleCue();
        expect(snapshot().phase).toBe('playing');
        expect(player.state.isPaused).toBe(false);
    });

    it('a counter with no length, with the timer off, does not spin', async () => {
        const { advance, snapshot } = await playing({ config: { timerMode: 'off', autoSkipTime: 0 } });
        await advance(1000);
        expect(snapshot().phase).toBe('playing');
        expect(snapshot().countdown.endsAt).toBeNull();
    });

    it('a pattern that no track fits keeps the queue but shows no step for it', async () => {
        const f1 = track('f1', 150);
        const s1 = track('s1', 110);
        const pattern = { ...baseConfig, tempoMode: 'pattern' as const, patternSteps: stepsFromTempos([150, 110]) };
        const { engine, flush, snapshot } = setup({ config: pattern });
        engine.playShuffled(sourceOf([f1, s1]), null);
        await flush();
        const queue = snapshot().queue;

        engine.configure({ ...pattern, patternSteps: stepsFromTempos([60, 65]) });

        expect(snapshot().queue).toEqual(queue);
        expect(snapshot().tempo).toMatchObject({ step: null, current: null, nextStep: null, next: null });
    });
});

describe('reports that come at an awkward moment', () => {
    const queued = async (options: Parameters<typeof setup>[0] = {}) => {
        const ctx = setup(options);
        ctx.engine.selectTrack(a, all, [b, c, d]);
        await ctx.flush();
        return ctx;
    };

    it('back from the background, a late "playing" does not turn the rest into a pause for good', async () => {
        const { engine, advance, flush, report, reportLate, settleCue, snapshot } = await queued({ options: REST_FIRST });
        report({ uri: a.uri, isPaused: false, position: 10000 });
        jest.setSystemTime(Date.now() + 300000);
        engine.sync();
        await flush();
        expect(snapshot().phase).toBe('resting');

        // From just before the pause: Spotify had gone on to b by itself.
        reportLate({ uri: b.uri, isPaused: false, position: 100000 });
        await flush();
        report({ uri: b.uri, isPaused: true, position: 100000 });
        await flush();
        expect(snapshot().phase).toBe('resting');

        await advance(5000);
        await settleCue();
        expect(snapshot().phase).toBe('playing');
        expect(snapshot().currentTrack).toBe(b);
    });

    it('a late "playing" of the same track does not end the rest either', async () => {
        const { advance, flush, report, reportLate, settleCue, snapshot } = await queued({ options: REST_FIRST });
        await advance(30000);
        report({ uri: a.uri, isPaused: true, position: 30000 });
        reportLate({ isPaused: false });
        await flush();
        expect(snapshot().phase).toBe('resting');

        await advance(5000);
        await settleCue();
        expect(snapshot().phase).toBe('playing');
        expect(snapshot().currentTrack).toBe(b);
    });

    it('next on a remote early in a track is followed, when Spotify confirmed the track while it was being started', async () => {
        const { engine, advance, flush, player, report, snapshot } = setup();
        const release = player.hold('playUri');
        engine.selectTrack(a, all, [b, c, d]);
        await flush();
        report({ uri: a.uri, isPaused: false, position: 0 });
        release();
        await flush();
        await advance(3000);

        report({ uri: b.uri, isPaused: false, position: 0 });
        await flush();

        expect(snapshot().currentTrack).toBe(b);
        expect(player.callsOf('play')).toEqual(['play a']);
    });

    for (const [name, afterRest] of [['next track', 'nextTrack'], ['same track', 'sameTrack']] as const) {
        it(`Auto-rest, ${name}: next on a remote during a rest, landing on the same track from Spotify's queue, goes on`, async () => {
            const { engine, advance, player, report, settleCue, snapshot } = await queued({ options: REST_FIRST, config: { afterRest } });
            engine.next();
            await settleCue();
            report({ uri: b.uri, isPaused: false, position: 15000 });
            await advance(30000);
            report({ isPaused: true, position: 45000 });

            report({ isPaused: false, position: 0 });
            await settleCue();
            await advance(1000);

            expect(snapshot().phase).toBe('playing');
            expect(snapshot().currentTrack).toBe(c);
            // Spotify's queue is empty again, so the next of ours went in.
            expect(player.callsOf('queue')).toEqual(['queue b', 'queue d']);
        });
    }

    it("'atRestStart': the same press starts the track that was waiting, past its intro", async () => {
        const { advance, player, report, settleCue, snapshot } = await queued({ options: { cueNextTrack: 'atRestStart' } });
        await advance(30000);
        await settleCue();
        report({ uri: b.uri, isPaused: true, position: 15000 });

        report({ isPaused: false, position: 0 });
        await settleCue();

        expect(snapshot().phase).toBe('playing');
        expect(snapshot().currentTrack).toBe(b);
        expect(player.state.position).toBe(15000);
        expect(snapshot().queue).toEqual([c, d]);
    });

    it('a play that is reported while the engine takes over a track counts', async () => {
        const { advance, flush, player, report, snapshot } = await queued();
        report({ uri: a.uri });
        const release = player.hold('seek');
        report({ uri: b.uri, isPaused: true, position: 0 });
        await flush();
        report({ isPaused: false });
        release();
        await advance(1000);

        expect(snapshot().phase).toBe('playing');
        expect(snapshot().countdown.endsAt).not.toBeNull();
    });

    it('a skip on a remote while the engine resumes is followed afterwards', async () => {
        const { advance, player, report, settleCue, snapshot } = await queued({ config: { timerMode: 'rest', afterRest: 'sameTrack' } });
        report({ uri: a.uri });
        const release = player.hold('resume');
        await advance(30000);
        report({ isPaused: true, position: 30000 });
        await advance(5000);
        player.state.uri = b.uri;
        report({ uri: b.uri, isPaused: false, position: 0 });
        release();
        await settleCue();

        expect(snapshot().currentTrack).toBe(b);
        expect(snapshot().phase).toBe('playing');
    });

    it('a track that stops at its end does not start the one before it', async () => {
        const { engine, advance, player, report, settleCue, snapshot } = await queued({ config: { timerMode: 'off' } });
        engine.next();
        await settleCue();
        report({ uri: b.uri, isPaused: false, position: 190000 });
        const calls = player.calls.length;

        report({ isPaused: true, position: 0 });
        await advance(1000);

        expect(player.calls.length).toBe(calls);
        expect(snapshot().phase).toBe('paused');
        expect(snapshot().currentTrack).toBe(b);
    });
});

describe('buttons pressed while something is still under way', () => {
    const queued = async (options: Parameters<typeof setup>[0] = {}) => {
        const ctx = setup(options);
        ctx.engine.selectTrack(a, all, [b, c, d]);
        await ctx.flush();
        return ctx;
    };

    it('Next twice before the track has started goes two tracks on, and Previous twice goes back again', async () => {
        const { engine, player, settleCue, snapshot } = await queued();
        const release = player.hold('playUri');
        engine.next();
        engine.next();
        release();
        await settleCue();
        expect(snapshot().currentTrack).toBe(c);
        expect(snapshot().queue).toEqual([d, ...all.tracks]);

        engine.previous();
        engine.previous();
        await settleCue();
        expect(snapshot().currentTrack).toBe(a);
        expect(snapshot().queue).toEqual([b, c, d, ...all.tracks]);
        expect(snapshot().canSkipPrevious).toBe(false);
    });

    it('Next more often than there are tracks starts over', async () => {
        const { engine, settleCue, snapshot } = await queued();
        for (let press = 0; press < 6; press++) {
            engine.next();
        }
        await settleCue();
        expect(snapshot().currentTrack).toBe(c);
        expect(snapshot().phase).toBe('playing');
    });

    it('play and pause pressed right after a pick does not undo the pick', async () => {
        const { engine, flush, player, snapshot } = await queued();
        const release = player.hold('pause');
        engine.pause();
        await flush();
        engine.selectTrack(d, all, []);
        engine.togglePlayPause();
        expect(snapshot().phase).toBe('starting');
        release();
        await flush();

        expect(snapshot().phase).toBe('playing');
        expect(snapshot().currentTrack).toBe(d);
    });

    it("turning the timer on puts the next track in Spotify's queue, and the countdown goes on", async () => {
        const { engine, advance, flush, player, snapshot } = await queued({ options: REST_FIRST, config: { timerMode: 'off' } });
        await advance(10000);
        engine.configure({ ...baseConfig, timerMode: 'rest', afterRest: 'nextTrack' });
        await flush();
        expect(player.callsOf('queue')).toEqual(['queue b']);

        await advance(20000);
        expect(snapshot().phase).toBe('resting');
    });

    it('a tempo set while the pattern is on is the one used when going back to one tempo', async () => {
        const f1 = track('f1', 150);
        const s1 = track('s1', 110);
        const s2 = track('s2', 111);
        const { engine, flush, snapshot } = setup({ config: { tempoMode: 'pattern' } });
        engine.playShuffled(sourceOf([f1, s1, s2]), null);
        await flush();
        engine.setTempo(110);
        engine.configure({ ...baseConfig, tempoMode: 'single' });

        expect(snapshot().tempo).toMatchObject({ selected: 110, current: 110 });
        expect(snapshot().queue).toEqual([s1, s2]);
    });

    it('being offline counts as Spotify not being reachable', async () => {
        const { engine, flush, player, snapshot } = setup();
        player.fail('playUri', Object.assign(new Error('offline'), { code: 'NETWORK_ERROR' }));
        engine.selectTrack(a, all, [b]);
        await flush();
        expect(snapshot().error?.connection).toBe(true);
    });
});

describe('what the third review found', () => {
    /** Spotify takes the first track of its own queue, as "next" on a remote does. */
    const remoteNext = (ctx: ReturnType<typeof setup>) => {
        const uri = ctx.player.queued.shift();
        if (uri) {
            ctx.report({ uri, isPaused: false, position: 0 });
        }
        return uri;
    };
    const queued = async (options: Parameters<typeof setup>[0] = {}) => {
        const ctx = setup(options);
        ctx.engine.selectTrack(a, all, [b, c, d]);
        await ctx.flush();
        ctx.report();
        return ctx;
    };

    it("next on a remote goes on also after the track in Spotify's queue was picked in the app", async () => {
        const ctx = await queued();
        const { engine, flush, report, advance, settleCue, snapshot, player } = ctx;
        await advance(5000);
        engine.selectTrack(b, all, [c, d]);
        await flush();
        report();
        await advance(20000);

        expect(remoteNext(ctx)).toBe(b.uri);
        await settleCue();

        expect(snapshot().currentTrack).toBe(c);
        expect(player.queued).toEqual([d.uri]);
    });

    it('previous on a remote is seen without a report from later in the track', async () => {
        const { engine, report, advance, settleCue, snapshot } = await queued({ config: { introSkipTime: 0, timerMode: 'off' } });
        engine.next();
        await settleCue();
        report();
        await advance(20000);

        report({ position: 0 });
        await settleCue();

        expect(snapshot().currentTrack).toBe(a);
    });

    it('a track that stalls while it loads is not a restart', async () => {
        const { report, advance, settleCue, snapshot, player } = await queued();
        await advance(5000);
        report({ position: 0 });
        await settleCue();
        expect(snapshot().currentTrack).toBe(a);
        expect(player.callsOf('play')).toEqual(['play a']);
    });

    it('moving back within the track in Spotify is not a restart', async () => {
        const { engine, report, advance, settleCue, snapshot } = await queued();
        engine.next();
        await settleCue();
        report({ position: 100000 });
        report({ position: 60000 });
        await advance(1000);
        expect(snapshot().currentTrack).toBe(b);
    });

    it("tracks that ended in the background leave Spotify's queue empty, and it is filled again", async () => {
        const { advance, report, settleCue, snapshot, player } = await queued();
        jest.setSystemTime(Date.now() + 600000);
        player.queued.shift();

        report({ uri: 'spotify:track:autoplay', isPaused: false, position: 5000 });
        await settleCue();
        // The part ended long ago, so its rest comes first.
        expect(snapshot().phase).toBe('resting');
        await advance(5000);
        await settleCue();

        expect(snapshot().currentTrack).toBe(b);
        expect(player.queued).toEqual([c.uri]);
    });

    for (const cueNextTrack of ['afterRest', 'atRestStart'] as const) {
        const config = { afterRest: cueNextTrack === 'afterRest' ? 'sameTrack' as const : 'nextTrack' as const };
        const resuming = async () => {
            const ctx = await queued({ config, options: { cueNextTrack } });
            await ctx.advance(30050);
            ctx.report();
            const release = ctx.player.hold('resume');
            await ctx.advance(5000);
            expect(ctx.snapshot().phase).toBe('resting');
            return { ...ctx, release };
        };

        it(`'${cueNextTrack}': pause pressed while the rest's own resume is under way keeps the music paused`, async () => {
            const { engine, advance, flush, player, release, snapshot } = await resuming();
            engine.togglePlayPause();
            release();
            await flush();
            await advance(60000);
            expect(snapshot().phase).toBe('paused');
            expect(player.state.isPaused).toBe(true);
        });

        it(`'${cueNextTrack}': more rest asked for at that moment is given, in silence`, async () => {
            const { engine, advance, flush, player, release, snapshot } = await resuming();
            engine.extendRest(15000);
            release();
            await flush();
            expect(snapshot().phase).toBe('resting');
            expect(player.state.isPaused).toBe(true);
            await advance(15000);
            expect(snapshot().phase).toBe('playing');
            expect(player.state.isPaused).toBe(false);
        });
    }

    it("'atRestStart': Next while the rest's own resume is under way starts the waiting track", async () => {
        const { engine, advance, flush, player, report, snapshot } = await queued({ options: { cueNextTrack: 'atRestStart' } });
        await advance(30050);
        report();
        const release = player.hold('resume');
        await advance(5000);
        engine.next();
        release();
        await flush();
        expect(snapshot().phase).toBe('playing');
        expect(snapshot().currentTrack).toBe(b);
    });

    for (const isPaused of [false, true]) {
        it(`a retry plays our own track when Spotify was used for something else (${isPaused ? 'paused' : 'playing'})`, async () => {
            const { engine, flush, report, player, settleCue, snapshot } = await queued();
            engine.togglePlayPause();
            await flush();
            report();
            player.fail('resume', new Error('nope'));
            engine.togglePlayPause();
            await flush();
            expect(snapshot().phase).toBe('error');
            player.succeed('resume');
            report({ uri: 'spotify:track:x', isPaused, position: 70000 });

            engine.retry();
            await settleCue();

            expect(player.state).toMatchObject({ uri: a.uri, isPaused: false });
            expect(snapshot().currentTrack).toBe(a);
            expect(snapshot().queue).toEqual([b, c, d]);
        });
    }

    it('something else that is paused in Spotify starts nothing; Play goes on with our own track', async () => {
        const { engine, advance, flush, player, report, settleCue, snapshot } = await queued();
        engine.togglePlayPause();
        await flush();
        report();
        report({ uri: 'spotify:track:x', isPaused: true, position: 70000 });
        await advance(1000);
        expect(player.state.isPaused).toBe(true);
        expect(snapshot().phase).toBe('paused');

        engine.togglePlayPause();
        await settleCue();
        expect(player.state).toMatchObject({ uri: a.uri, isPaused: false });
        expect(snapshot().currentTrack).toBe(a);
    });

    it('pause pressed while Spotify is asked about a play on a remote keeps the music paused', async () => {
        const { engine, advance, player, report, snapshot } = await queued({ config: { timerMode: 'rest', afterRest: 'sameTrack' } });
        await advance(30000);
        report();
        await advance(1000);
        report({ isPaused: false });
        engine.togglePlayPause();
        await advance(60000);
        expect(snapshot().phase).toBe('paused');
        expect(player.state.isPaused).toBe(true);
    });

    it('a resume that is refused because somebody pressed play just before is no error', async () => {
        const { advance, flush, player, report, snapshot } = await queued({ config: { timerMode: 'rest', afterRest: 'sameTrack' } });
        await advance(30000);
        report();
        player.fail('resume', new Error('The request failed.'));
        const release = player.hold('resume');
        await advance(5000);
        player.state.isPaused = false;
        release();
        await flush();
        expect(snapshot().phase).toBe('playing');
        expect(snapshot().countdown.endsAt).not.toBeNull();
    });

    it('Previous and Next right after each other take each other back', async () => {
        const { engine, settleCue, snapshot } = await queued();
        engine.next();
        await settleCue();
        engine.previous();
        engine.next();
        await settleCue();
        expect(snapshot().currentTrack).toBe(b);
        expect(snapshot().queue).toEqual([c, d]);

        engine.next();
        engine.previous();
        await settleCue();
        expect(snapshot().currentTrack).toBe(b);
        expect(snapshot().queue).toEqual([c, d, ...all.tracks]);
    });

    it('a skip on a remote reported before the play call has returned is followed', async () => {
        const { engine, flush, report, advance, player, settleCue, snapshot } = await queued();
        await advance(8000);
        const release = player.hold('playUri');
        engine.selectTrack(c, all, [d]);
        await flush();
        report({ uri: c.uri, isPaused: false, position: 0 });
        report({ uri: b.uri });
        const real = { ...player.state };
        release();
        // Spotify was on c and is now on b, which is not next here: the engine goes to d.
        await Promise.resolve();
        Object.assign(player.state, real);
        await settleCue();
        expect(snapshot().currentTrack).toBe(d);
        expect(player.state.uri).toBe(d.uri);
    });
});

describe("keeping track of Spotify's queue", () => {
    /** Spotify takes the first track of its own queue: "next" on a remote, or the end of a track. */
    const takeFromQueue = (ctx: ReturnType<typeof setup>) => {
        const uri = ctx.player.queued.shift();
        if (uri) {
            ctx.report({ uri, isPaused: false, position: 0 });
        }
    };

    it('next on a remote goes on every time, also when the queue began with a track that is not ours', async () => {
        const ctx = setup();
        ctx.player.queued.push('spotify:track:old');
        ctx.engine.selectTrack(a, all, [b, c, d]);
        await ctx.flush();
        ctx.report();
        const seen = [];
        for (let press = 0; press < 3; press++) {
            await ctx.advance(12000);
            takeFromQueue(ctx);
            await ctx.settleCue();
            ctx.report();
            seen.push(ctx.snapshot().currentTrack);
        }
        expect(seen).toEqual([b, c, d]);
        expect(ctx.player.queued.length).toBeLessThanOrEqual(2);
    });

    it('next on a remote goes on after a song was picked by hand in Spotify', async () => {
        const ctx = setup();
        ctx.engine.selectTrack(a, all, [b, c, d]);
        await ctx.flush();
        ctx.report();
        await ctx.advance(12000);
        ctx.report({ uri: 'spotify:track:x', isPaused: false, position: 0 });
        await ctx.settleCue();
        ctx.report();
        expect(ctx.snapshot().currentTrack).toBe(b);

        await ctx.advance(12000);
        takeFromQueue(ctx);
        await ctx.settleCue();
        expect(ctx.snapshot().currentTrack).toBe(c);
    });

    it('the last track played to its end goes on to the first, and does not start again itself', async () => {
        const last = track('last', 120, 60000);
        const ctx = setup();
        ctx.engine.selectTrack(b, sourceOf([a, b, last]), [last]);
        await ctx.flush();
        ctx.report();
        ctx.engine.next();
        await ctx.settleCue();
        ctx.report();
        ctx.engine.configure({ ...baseConfig, timerMode: 'off' });
        await ctx.advance(45000);

        // The one that waited in Spotify's queue when the engine started it is skipped past.
        expect(ctx.player.queued).toEqual([]);
        ctx.report();
        await ctx.settleCue();

        expect(ctx.player.callsOf('play')).toEqual(['play b', 'play last', 'play a']);
        expect(ctx.snapshot()).toMatchObject({ phase: 'playing', currentTrack: a });
    });

    it('a queue entry that Spotify may have used unseen is replaced', async () => {
        const ctx = setup();
        ctx.engine.selectTrack(a, all, [b, c, d]);
        await ctx.flush();
        ctx.report();
        await ctx.advance(8000);
        ctx.engine.selectTrack(b, all, [c, d]);
        await ctx.flush();
        ctx.report();
        await ctx.advance(5000);
        takeFromQueue(ctx);
        await ctx.advance(60000);
        expect(ctx.player.queued).toHaveLength(1);
    });

    for (const cueNextTrack of ['afterRest', 'atRestStart'] as const) {
        it(`'${cueNextTrack}': the queue is filled again when the app comes back long after the track ended`, async () => {
            const ctx = setup({ options: { cueNextTrack } });
            ctx.engine.selectTrack(a, all, [b, c, d]);
            await ctx.flush();
            ctx.report();
            jest.setSystemTime(Date.now() + 900000);
            ctx.player.queued.shift();
            ctx.engine.sync();
            await ctx.advance(6000);
            expect(ctx.snapshot().phase).toBe('playing');
            expect(ctx.snapshot().currentTrack).toBe(b);
            expect(ctx.player.queued).toHaveLength(1);
        });
    }

    it('ordinary play for many rounds leaves one track in it', async () => {
        const ctx = setup({ config: { tempoMode: 'pattern', patternSteps: stepsFromTempos([120, 120]) } });
        ctx.engine.playShuffled(all, null);
        await ctx.flush();
        for (let round = 0; round < 12; round++) {
            ctx.report();
            await ctx.advance(36000);
        }
        expect(ctx.player.queued).toHaveLength(1);
    });

    it('play pressed on a remote after the timer was turned on while paused fills it', async () => {
        const ctx = setup({ config: { timerMode: 'off' } });
        ctx.engine.selectTrack(a, all, [b]);
        await ctx.flush();
        ctx.report();
        ctx.report({ isPaused: true });
        ctx.engine.configure(baseConfig);
        ctx.report({ isPaused: false });
        await ctx.flush();
        expect(ctx.player.queued).toEqual([b.uri]);
        expect(ctx.snapshot().phase).toBe('playing');
    });
});

describe('a pause that does not take', () => {
    it.each(['afterRest', 'atRestStart'] as const)("'%s': the cued track waits in silence all the same", async (cueNextTrack) => {
        const { engine, advance, flush, player, settleCue, snapshot } = await playing({ options: { cueNextTrack } });
        await advance(29999);
        const pause = player.controls.pause;
        let calls = 0;
        // The pause right after the play of b is reported as done but is not.
        const failing = cueNextTrack === 'afterRest' ? 2 : 1;
        player.controls.pause = async () => {
            calls++;
            return calls === failing ? undefined : pause();
        };
        await advance(1);
        if (cueNextTrack === 'afterRest') {
            engine.holdRest();
        }
        await settleCue();
        await flush();
        expect(snapshot().currentTrack).toBe(b);
        expect(snapshot().phase).toBe(cueNextTrack === 'afterRest' ? 'paused' : 'resting');
        expect(player.state.isPaused).toBe(true);
    });
});

describe('turning the timer on in the middle of a track', () => {
    it('ends the countdown at the outro when that comes first', async () => {
        const short = track('short', 120, 55000);
        const { engine, advance, flush, report, snapshot } = setup({ config: { timerMode: 'off' } });
        engine.selectTrack(short, sourceOf([short, b]), [b]);
        await flush();
        report();
        await advance(31000);
        engine.configure(baseConfig);
        await flush();
        // 55 s long with 5 s of outro, 31 s in: 19 s are left.
        expect(snapshot().countdown).toMatchObject({ endsAt: Date.now() + 19000, endsWith: 'restThenNext' });
    });

});

describe('settings at their limits', () => {
    const takeFromQueue = (ctx: ReturnType<typeof setup>) => {
        const uri = ctx.player.queued.shift();
        if (uri) {
            ctx.report({ uri, isPaused: false, position: 0 });
        }
    };

    for (const [name, afterRest] of [['next track', 'nextTrack'], ['same track', 'sameTrack']] as const) {
        it(`${name} mode with no outro: every track that plays out is followed by a rest`, async () => {
            const [x, y, z] = ['x', 'y', 'z'].map(id => track(id, 120, 40000));
            const ctx = setup({ options: REST_FIRST, config: { outroSkipTime: 0, autoSkipTime: 60000, afterRest } });
            ctx.player.state.duration = 40000;
            ctx.engine.selectTrack(x, sourceOf([x, y, z]), [y, z]);
            await ctx.flush();
            ctx.report();
            await ctx.advance(38950);
            // x ended a moment before the countdown, and Spotify took y.
            takeFromQueue(ctx);
            await ctx.flush();
            expect(ctx.snapshot().phase).toBe('resting');
            expect(ctx.player.state.isPaused).toBe(true);
            await ctx.advance(5000);
            await ctx.settleCue();
            expect(ctx.snapshot().currentTrack).toBe(y);
            expect(ctx.snapshot().phase).toBe('playing');
            ctx.report();

            // y is in Spotify's queue again and starts over at its end.
            ctx.player.queued.unshift(...(ctx.player.queued.includes(y.uri) ? [] : [y.uri]));
            await ctx.advance(23950);
            takeFromQueue(ctx);
            await ctx.flush();
            expect(ctx.snapshot().phase).toBe('resting');
            await ctx.advance(5000);
            await ctx.settleCue();
            expect(ctx.snapshot().currentTrack).toBe(z);
        });
    }

    it.each([2000, 6000])('with no intro, next on a remote %i ms into a track works on the second press at the latest', async (at) => {
        const ctx = setup({ config: { introSkipTime: 0 } });
        ctx.engine.selectTrack(a, all, [b, c, d]);
        await ctx.flush();
        ctx.report();
        await ctx.advance(35000);
        await ctx.settleCue();
        ctx.report();
        expect(ctx.snapshot().currentTrack).toBe(b);
        await ctx.advance(at);
        takeFromQueue(ctx);
        await ctx.advance(1000);
        takeFromQueue(ctx);
        await ctx.advance(1000);
        expect(ctx.snapshot().currentTrack).toBe(c);
        expect(ctx.player.queued).toEqual([d.uri]);
    });

    it('with no outro the countdown still ends a second before the track does', async () => {
        const short = track('short', 120, 25000);
        const ctx = setup({ config: { outroSkipTime: 0 } });
        ctx.engine.selectTrack(short, sourceOf([short, b]), [b]);
        await ctx.flush();
        expect(ctx.snapshot().countdown).toMatchObject({ total: 24000, endsWith: 'restThenNext' });
    });

    it('a track that stops at its end just before its countdown is followed by the rest and the next track', async () => {
        const [x, y] = ['x', 'y'].map(id => track(id, 120, 40000));
        const ctx = setup({ options: REST_FIRST, config: { outroSkipTime: 0, autoSkipTime: 60000 } });
        ctx.player.fail('queue', new Error('refused'));
        ctx.engine.selectTrack(x, sourceOf([x, y]), [y]);
        await ctx.flush();
        ctx.report();
        await ctx.advance(38950);
        ctx.report({ position: 0, isPaused: true });
        await ctx.flush();
        expect(ctx.snapshot().phase).toBe('resting');
        await ctx.advance(5000);
        await ctx.settleCue();
        expect(ctx.snapshot().currentTrack).toBe(y);
        expect(ctx.snapshot().phase).toBe('playing');
    });

    it("a queue filled again while the last track plays goes into Spotify's queue too", async () => {
        const ctx = setup();
        ctx.engine.selectTrack(d, all, []);
        await ctx.flush();
        ctx.report();
        await ctx.advance(3000);
        const { endsAt } = ctx.snapshot().countdown;
        ctx.engine.chooseTempo(120, all);
        await ctx.flush();
        expect(ctx.player.queued).toEqual([a.uri]);
        // The countdown is not disturbed by it.
        expect(ctx.snapshot().countdown.endsAt).toBe(endsAt);
        expect(ctx.snapshot().phase).toBe('playing');
    });

    it('a track reported as stopped at its end means that the queue is used up', async () => {
        const ctx = setup();
        ctx.engine.selectTrack(a, all, [b, c, d]);
        await ctx.flush();
        ctx.report();
        await ctx.advance(35000);
        await ctx.settleCue();
        ctx.report();
        await ctx.advance(10000);
        jest.setSystemTime(Date.now() + 900000);
        ctx.player.queued.shift();
        ctx.report({ isPaused: true, position: 0 });
        ctx.engine.next();
        await ctx.settleCue();
        expect(ctx.snapshot().currentTrack).toBe(c);
        expect(ctx.player.queued).toEqual([d.uri]);
    });

    it('the timer turned on while paused late in a track counts to the outro', async () => {
        const ctx = setup({ options: REST_FIRST, config: { timerMode: 'off' } });
        ctx.engine.selectTrack(a, all, [b, c]);
        await ctx.flush();
        ctx.report();
        await ctx.advance(183000);
        ctx.engine.togglePlayPause();
        await ctx.flush();
        ctx.report({ position: 183000 });
        ctx.engine.configure(baseConfig);
        expect(ctx.snapshot().countdown).toMatchObject({ endsAt: null, remaining: 12000, endsWith: 'restThenNext' });
        ctx.engine.togglePlayPause();
        await ctx.flush();
        await ctx.advance(12000);
        expect(ctx.snapshot().phase).toBe('resting');
    });
});

describe.each(RESTS)('Auto-rest after an absence in which Spotify went on by itself (then %s)', (_then, afterRest) => {
    const short = ['a1', 'b1', 'c1', 'd1', 'e1'].map(id => track(id, 120, 100000));
    const rests = [5000, 12000];

    /** On the track at `at`, long after its part; Spotify is on `other` by now. */
    const back = async (at: number, other: string, reportFirst: boolean, config: Partial<EngineConfig> = {}, tracks = short) => {
        const ctx = setup({ config: { timerMode: 'rest', afterRest, restPattern: rests, ...config } });
        ctx.player.state.duration = 100000;
        ctx.engine.selectTrack(tracks[0], sourceOf(tracks), tracks.slice(1));
        await ctx.flush();
        ctx.report();
        for (let step = 0; step < at; step++) {
            // The one that waited in Spotify's queue is started past it, and stays there.
            ctx.engine.next();
            await ctx.settleCue();
            ctx.report();
        }
        const { currentTrack } = ctx.snapshot();
        await ctx.advance(1000);
        jest.setSystemTime(Date.now() + 130000);
        const change = { uri: other, isPaused: false, position: 45000 };
        if (reportFirst) ctx.report(change);
        else Object.assign(ctx.player.state, change);
        ctx.engine.sync();
        await ctx.settleCue();
        return { ...ctx, currentTrack };
    };

    describe.each([['report', true], ['timer', false]] as const)('the %s comes first', (_name, reportFirst) => {
        it.each([
            ['one left in its queue', 3, 1, 4],
            ['the one before, left in its queue', 2, 1, 3],
            ['the one before, never in its queue', 1, 0, 2],
        ])('rests, then goes to our own next track and not to %s', async (_what, at, other, next) => {
            const { advance, player, settleCue, snapshot } = await back(at, short[other].uri, reportFirst);
            expect(snapshot()).toMatchObject({ phase: 'resting', rest: { total: 5000 } });
            expect(player.state.isPaused).toBe(true);
            await advance(5000);
            await settleCue();
            expect(snapshot()).toMatchObject({ phase: 'playing', currentTrack: short[next], countdown: { total: 30000 } });
            expect(player.state).toMatchObject({ uri: short[next].uri, isPaused: false });
        });

        it.each([['one left in its queue', 1], ['the one before', 3]])('goes to the first track after the last one, when Spotify is on %s', async (_what, other) => {
            const { advance, player, report, settleCue, snapshot } = await back(4, short[other].uri, reportFirst);
            expect(snapshot()).toMatchObject({ phase: 'resting', rest: { startsTrack: true, trackAfter: short[0] } });
            expect(player.state.isPaused).toBe(true);
            report();
            await advance(5000);
            await settleCue();
            expect(snapshot()).toMatchObject({ phase: 'playing', currentTrack: short[0] });
            expect(player.state).toMatchObject({ uri: short[0].uri, isPaused: false });
        });

        it('names the track that follows, and Stay paused and Play lead to it', async () => {
            const { engine, advance, player, report, settleCue, snapshot } = await back(2, short[1].uri, reportFirst);
            expect(snapshot()).toMatchObject({ currentTrack: short[3], rest: { startsTrack: true } });
            report();
            engine.holdRest();
            await advance(20000);
            expect(snapshot()).toMatchObject({ phase: 'paused', currentTrack: short[3] });
            engine.togglePlayPause();
            await settleCue();
            expect(player.state).toMatchObject({ uri: short[3].uri, isPaused: false });
        });

        it('has the track after it ready in the queue of Spotify', async () => {
            const { advance, player, settleCue } = await back(2, short[1].uri, reportFirst);
            await advance(5000);
            await settleCue();
            expect(player.queued[player.queued.length - 1]).toBe(short[4].uri);
        });

        it('takes the next rest of the pattern at the end of the part after it', async () => {
            const { advance, report, settleCue, snapshot } = await back(2, short[1].uri, reportFirst);
            await advance(5000);
            await settleCue();
            report();
            await advance(30000);
            await settleCue();
            expect(snapshot()).toMatchObject({ phase: 'resting', rest: { total: 12000 } });
        });

        it('goes on with the next step of a tempo pattern', async () => {
            const fast = ['f1', 'f2', 'f3'].map(id => track(id, 150, 100000));
            const slow = ['s1', 's2', 's3'].map(id => track(id, 110, 100000));
            const pattern = { tempoMode: 'pattern' as const, patternSteps: stepsFromTempos([150, 110]) };
            const tracks = [fast[0], slow[0], fast[1], slow[1], fast[2], slow[2]];
            // On the second fast one, and Spotify on the slow one before it.
            const { advance, currentTrack, settleCue, snapshot } = await back(2, slow[0].uri, reportFirst, pattern, tracks);
            expect(currentTrack?.tempo).toBe(150);
            expect(snapshot()).toMatchObject({ phase: 'resting', rest: { total: 5000 } });
            await advance(5000);
            await settleCue();
            expect(snapshot().phase).toBe('playing');
            expect(snapshot().currentTrack?.tempo).toBe(110);
        });
    });

    it.each([1, 3])('goes to the first track once when reports from before the pause come late (Spotify on %s)', async (other) => {
        const { engine, advance, flush, player, report, settleCue, snapshot } = setup({ config: { timerMode: 'rest', afterRest } });
        player.state.duration = 100000;
        engine.selectTrack(short[0], sourceOf(short), short.slice(1));
        await flush();
        for (let step = 0; step < 4; step++) {
            engine.next();
            await settleCue();
            report();
        }
        await advance(1000);
        jest.setSystemTime(Date.now() + 130000);
        Object.assign(player.state, { uri: short[other].uri, position: 45000 });
        engine.sync();
        report();
        report();
        await settleCue();
        report();
        await advance(1000);
        expect(snapshot()).toMatchObject({ phase: 'resting', rest: { trackAfter: short[0] } });
        await advance(5000);
        await settleCue();
        expect(snapshot()).toMatchObject({ phase: 'playing', currentTrack: short[0], nextTrack: short[1] });
        expect(player.state).toMatchObject({ uri: short[0].uri, isPaused: false });
    });

    it('takes over our own next track, that Spotify plays already', async () => {
        const { player, snapshot } = await back(1, short[2].uri, true);
        expect(snapshot()).toMatchObject({ phase: 'playing', currentTrack: short[2] });
        expect(player.state.isPaused).toBe(false);
    });

    it('goes on with the list when music was picked in Spotify after the last track', async () => {
        const { advance, player, settleCue, snapshot } = await back(4, 'spotify:track:other', true);
        expect(snapshot()).toMatchObject({ phase: 'resting', rest: { trackAfter: short[0] } });
        await advance(5000);
        await settleCue();
        expect(player.state).toMatchObject({ uri: short[0].uri, isPaused: false });
    });

    it('does not rest with the timer off', async () => {
        const { player, snapshot } = await back(2, short[1].uri, true, { timerMode: 'off' });
        // The track is over, so what follows it in the list is next.
        expect(snapshot()).toMatchObject({ phase: 'playing', currentTrack: short[3], rest: null });
        expect(player.state.isPaused).toBe(false);
    });

    it('still goes back when that is asked for during the part', async () => {
        const { engine, advance, flush, report, settleCue, snapshot } = setup({ config: { timerMode: 'rest', afterRest } });
        engine.selectTrack(short[0], sourceOf(short), short.slice(1));
        await flush();
        report();
        engine.next();
        await settleCue();
        report();
        await advance(10000);
        report({ uri: short[0].uri, isPaused: false, position: 0 });
        await settleCue();
        expect(snapshot()).toMatchObject({ phase: 'playing', currentTrack: short[0] });
    });
});

describe('opening the app again after a long time', () => {
    const away = async (options: Parameters<typeof setup>[0] = {}) => {
        const ctx = setup(options);
        ctx.engine.selectTrack(a, all, [b, c]);
        await ctx.flush();
        ctx.report();
        await ctx.advance(10000);
        jest.setSystemTime(Date.now() + 600000);
        return ctx;
    };

    it.each(TIMERS)('music that was paused elsewhere does not start by itself (%s, %s)', async (timerMode, afterRest) => {
        const { engine, advance, flush, player, report, snapshot } = await away({ config: { timerMode, afterRest } });
        player.state.isPaused = true;
        player.state.position = 15000;
        const calls = player.calls.length;

        engine.sync();
        await advance(300);
        report();
        await advance(60000);
        expect(snapshot().phase).toBe('paused');
        expect(player.calls.length).toBe(calls);

        engine.togglePlayPause();
        await flush();
        expect(snapshot().phase).toBe('playing');
        expect(snapshot().currentTrack).toBe(a);
        expect(snapshot().countdown).toMatchObject({ total: 30000 });
    });

    it('nor when Spotify has gone to sleep and does not answer', async () => {
        const { engine, advance, player, snapshot } = await away();
        player.controls.getPlayerState = async () => undefined;
        engine.sync();
        await advance(60000);
        expect(snapshot().phase).toBe('paused');
        expect(player.callsOf('play')).toEqual(['play a']);
    });

    it.each(TIMERS)('Play after Spotify went to sleep goes on with the same track and a new part (%s, %s)', async (timerMode, afterRest) => {
        const { engine, advance, flush, player, snapshot } = await away({ config: { timerMode, afterRest } });
        const read = player.controls.getPlayerState;
        player.state.isPaused = true;
        player.state.position = 15000;
        // Asleep until a resume wakes it.
        player.controls.getPlayerState = async () => (player.state.isPaused ? undefined : read());
        engine.sync();
        await advance(1000);
        expect(snapshot().phase).toBe('paused');

        engine.togglePlayPause();
        await flush();
        expect(snapshot().countdown).toMatchObject({ endsAt: Date.now() + 30000, total: 30000 });
        await advance(29000);
        expect(snapshot().phase).toBe('playing');
        expect(snapshot().currentTrack).toBe(a);
    });

    it.each(TIMERS)('pause pressed while Spotify is being asked, then Play, gives a new part (%s, %s)', async (timerMode, afterRest) => {
        const { engine, advance, flush, player, snapshot } = await away({ config: { timerMode, afterRest } });
        const read = player.controls.getPlayerState;
        player.state.isPaused = true;
        player.state.position = 15000;
        player.controls.getPlayerState = async () => {
            await new Promise(resolve => setTimeout(resolve, 300));
            return player.state.isPaused ? undefined : read();
        };
        engine.sync();
        await advance(100);
        engine.togglePlayPause();
        await advance(1000);
        expect(snapshot().phase).toBe('paused');
        engine.togglePlayPause();
        await advance(1000);
        await advance(28000);
        expect(snapshot().phase).toBe('playing');
        expect(snapshot().currentTrack).toBe(a);
        await flush();
    });

    it('something else that is paused in Spotify gives a new part on Play too', async () => {
        const { engine, advance, report, settleCue, snapshot } = await away();
        report({ uri: 'spotify:track:x', isPaused: true, position: 1000 });
        expect(snapshot().phase).toBe('paused');
        engine.togglePlayPause();
        await settleCue();
        await advance(29000);
        expect(snapshot().phase).toBe('playing');
        expect(snapshot().currentTrack).toBe(a);
    });

    it('with the timer off the engine is paused too when the music stopped', async () => {
        const { engine, advance, player, snapshot } = await away({ config: { timerMode: 'off' } });
        player.state.isPaused = true;
        engine.sync();
        await advance(1000);
        expect(snapshot().phase).toBe('paused');
    });

    it('a pause that is reported before the countdown is looked at gives a new part on Play too', async () => {
        const { engine, advance, flush, report, snapshot } = await away();
        report({ isPaused: true, position: 15000 });
        expect(snapshot().phase).toBe('paused');
        engine.togglePlayPause();
        await flush();
        await advance(29000);
        expect(snapshot().phase).toBe('playing');
        expect(snapshot().currentTrack).toBe(a);
    });

    it('music that still plays gets its rest and the next track', async () => {
        const { engine, advance, settleCue, snapshot } = await away({ options: REST_FIRST });
        engine.sync();
        await advance(0);
        expect(snapshot().phase).toBe('resting');
        await advance(5000);
        await settleCue();
        expect(snapshot().currentTrack).toBe(b);
        expect(snapshot().phase).toBe('playing');
    });
});

describe('what the last review found', () => {
    it('a track picked in the list while it is being cued plays from its beginning', async () => {
        const { engine, advance, flush, player, report, reportLate, settleCue, snapshot } = setup();
        engine.selectTrack(a, all, [b, c, d]);
        await flush();
        report();
        await advance(10000);
        engine.next();
        await flush();
        report({ uri: b.uri, isPaused: false, position: 0 });
        await settleCue();
        engine.selectTrack(b, all, [c, d]);
        await flush();
        // The report of the seek of the cue that was cancelled comes late.
        reportLate({ position: 15000 });
        report({ position: 0, isPaused: false });
        await settleCue();
        expect(snapshot().currentTrack).toBe(b);
        expect(player.callsOf('play').at(-1)).toBe('play b');
    });

    it('Play shuffle under a pattern does not keep the tempo of another playlist', async () => {
        const two = sourceOf([track('t1', 150), track('t2', 110), track('t3', 130)], 'playlist-2');
        const { engine, flush, snapshot } = setup();
        engine.chooseTempo(120, all);
        engine.configure({ ...baseConfig, tempoMode: 'pattern' });
        engine.playShuffled(two, null);
        await flush();
        engine.configure(baseConfig);
        expect(snapshot().selection).toMatchObject({ sourceId: 'playlist-2', tempo: null });
        expect(snapshot().queue).toHaveLength(2);
    });
});

describe('a rest in skip mode, as the app does it: the next track is cued first', () => {
    /** b waits at its intro and the rest has just begun, as Spotify reports it. */
    const waiting = async (options: Parameters<typeof setup>[0] = {}) => {
        const ctx = setup(options);
        ctx.engine.selectTrack(a, all, [b, c, d]);
        await ctx.flush();
        ctx.report();
        await ctx.advance(30000);
        await ctx.settleCue();
        ctx.report();
        expect(ctx.snapshot().phase).toBe('resting');
        expect(ctx.snapshot().currentTrack).toBe(b);
        expect(ctx.player.state).toMatchObject({ uri: b.uri, isPaused: true, position: 15000 });
        return ctx;
    };

    it('the pattern runs from rest to rest, and each part is counted from when the music goes on', async () => {
        const ctx = await waiting({ config: { restPattern: [5000, 10000] } });
        expect(ctx.snapshot().rest).toMatchObject({ total: 5000, trackAfter: b });
        await ctx.advance(5000);
        expect(ctx.snapshot().phase).toBe('playing');
        expect(ctx.snapshot().countdown).toMatchObject({ endsAt: Date.now() + 30000, total: 30000 });
        ctx.report();
        await ctx.advance(30000);
        await ctx.settleCue();
        expect(ctx.snapshot().currentTrack).toBe(c);
        expect(ctx.snapshot().rest).toMatchObject({ total: 10000 });
    });

    it('the buttons during the rest: start now, longer, keep paused', async () => {
        const now = await waiting();
        now.engine.skipRest();
        await now.flush();
        expect(now.snapshot().phase).toBe('playing');
        expect(now.snapshot().currentTrack).toBe(b);

        const longer = await waiting();
        longer.engine.extendRest(15000);
        await longer.advance(19999);
        expect(longer.snapshot().phase).toBe('resting');
        await longer.advance(1);
        expect(longer.snapshot().phase).toBe('playing');

        const held = await waiting();
        held.engine.togglePlayPause();
        await held.advance(60000);
        expect(held.snapshot().phase).toBe('paused');
        held.engine.togglePlayPause();
        await held.flush();
        expect(held.snapshot().phase).toBe('playing');
        expect(held.snapshot().currentTrack).toBe(b);
        expect(held.player.callsOf('play')).toEqual(['play a', 'play b']);
    });

    it('play pressed on a remote during the rest: the music is paused again and stays paused', async () => {
        const { advance, player, report, settleCue, snapshot } = await waiting();
        report({ isPaused: false });
        await settleCue();
        await advance(60000);
        expect(snapshot().phase).toBe('paused');
        expect(snapshot().currentTrack).toBe(b);
        expect(player.state.isPaused).toBe(true);
        expect(player.callsOf('resume')).toEqual([]);
    });

    it('a late "playing" of the cue does not end the rest', async () => {
        const { advance, reportLate, snapshot } = await waiting();
        reportLate({ isPaused: false, position: 15000 });
        await advance(1000);
        expect(snapshot().phase).toBe('resting');
        await advance(4000);
        expect(snapshot().phase).toBe('playing');
        expect(snapshot().currentTrack).toBe(b);
    });

    it('the timer runs out in the background: the next track is cued, rests and goes on', async () => {
        const { engine, advance, flush, player, report, settleCue, snapshot } = setup();
        engine.selectTrack(a, all, [b, c, d]);
        await flush();
        report();
        jest.setSystemTime(Date.now() + 90000);
        engine.sync();
        await settleCue();
        expect(snapshot().phase).toBe('resting');
        // The rest runs out in the background too.
        jest.setSystemTime(Date.now() + 90000);
        engine.sync();
        await advance(0);
        expect(snapshot().phase).toBe('playing');
        expect(snapshot().currentTrack).toBe(b);
        expect(player.callsOf('play')).toEqual(['play a', 'play b']);
    });

    it('a resume that fails after the rest is an error, and Try again plays the track', async () => {
        const { engine, advance, player, settleCue, snapshot } = await waiting();
        const { resume } = player.controls;
        player.controls.resume = async () => { throw new Error('no'); };
        await advance(5000);
        expect(snapshot().phase).toBe('error');
        expect(snapshot().error?.track).toBe(b);
        player.controls.resume = resume;
        engine.retry();
        await settleCue();
        expect(snapshot().phase).toBe('playing');
        expect(snapshot().currentTrack).toBe(b);
    });

    it('a tempo chosen during the rest applies from the track after the one that waits', async () => {
        const slow = track('slow', 120);
        const fast = track('fast', 150);
        const { engine, advance, flush, settleCue, snapshot } = setup();
        engine.selectTrack(a, sourceOf([a, slow, fast]), [slow, fast]);
        await flush();
        await advance(30000);
        await settleCue();
        engine.setTempo(150);
        await advance(5000);
        expect(snapshot().currentTrack).toBe(slow);
        expect(snapshot().nextTrack).toBe(fast);
    });

    it('with no outro every track that plays out is followed by a rest', async () => {
        const [x, y, z] = ['x', 'y', 'z'].map(id => track(id, 120, 40000));
        const { engine, advance, flush, player, report, settleCue, snapshot } = setup({ config: { outroSkipTime: 0, autoSkipTime: 60000 } });
        player.state.duration = 40000;
        engine.selectTrack(x, sourceOf([x, y, z]), [y, z]);
        await flush();
        report();
        await advance(39000);
        await settleCue();
        expect(snapshot().phase).toBe('resting');
        expect(snapshot().currentTrack).toBe(y);
        await advance(5000);
        report();
        await advance(24000);
        await settleCue();
        expect(snapshot().phase).toBe('resting');
        expect(snapshot().currentTrack).toBe(z);
    });

    it('next on a remote before the last track, with an older track still in Spotify\'s queue: the last track starts', async () => {
        const { engine, advance, flush, player, report, settleCue, snapshot } = setup();
        engine.selectTrack(a, all, [b, c]);
        await flush();
        report();
        for (const waitingTrack of [b, c]) {
            await advance(30000);
            await settleCue();
            report();
            expect(snapshot().currentTrack).toBe(waitingTrack);
            if (waitingTrack === b) {
                await advance(5000);
                report();
            }
        }
        expect(snapshot().phase).toBe('resting');
        // The cue started b by itself, so b is still in Spotify's queue.
        expect(player.queued[0]).toBe(b.uri);
        player.queued.shift();
        report({ uri: b.uri, isPaused: false, position: 0 });
        await settleCue();
        await flush();
        expect(snapshot().currentTrack).toBe(c);
        expect(snapshot().phase).toBe('playing');
        expect(player.state).toMatchObject({ uri: c.uri, isPaused: false, position: 15000 });
    });

    it('next on a remote that leads to the track after the one that waits does not pass over it', async () => {
        const { report, settleCue, snapshot } = await waiting();
        report({ uri: c.uri, isPaused: false, position: 0 });
        await settleCue();
        expect(snapshot().currentTrack).toBe(b);
        expect(snapshot().phase).toBe('playing');
        expect(snapshot().nextTrack).toBe(c);
    });

    it('next on a remote starts the waiting track also with an intro of two seconds', async () => {
        const { engine, advance, flush, report, settleCue, snapshot } = setup({ config: { introSkipTime: 2000 } });
        engine.selectTrack(a, all, [b, c]);
        await flush();
        report();
        await advance(30000);
        await settleCue();
        report();
        report({ isPaused: false, position: 0 });
        await settleCue();
        expect(snapshot().currentTrack).toBe(b);
        expect(snapshot().phase).toBe('playing');
    });

    it('Next can be pressed before the last track, and the counter shows nothing during the rest', async () => {
        const { engine, advance, flush, settleCue, snapshot } = setup();
        engine.selectTrack(c, all, [d]);
        await flush();
        await advance(30000);
        await settleCue();
        expect(snapshot()).toMatchObject({ phase: 'resting', queue: all.tracks, canSkipNext: true });
        expect(snapshot().countdown).toMatchObject({ endsAt: null, remaining: null, total: null });
        engine.next();
        await flush();
        expect(snapshot()).toMatchObject({ phase: 'playing', currentTrack: d, canSkipNext: true, nextTrack: a });
    });

    it('a part length chosen during the rest applies to the part that follows', async () => {
        const { engine, advance, snapshot } = await waiting();
        engine.configure({ ...baseConfig, autoSkipTime: 60000 });
        await advance(5000);
        expect(snapshot().countdown).toMatchObject({ endsAt: Date.now() + 60000, total: 60000 });
    });

    describe.each([['before', true], ['after', false]] as const)('a button pressed just as the countdown ends, %s Spotify started the next track', (_name, held) => {
        const ending = async () => {
            const ctx = setup();
            ctx.engine.selectTrack(a, all, [b, c, d]);
            await ctx.flush();
            ctx.report();
            const release = held ? ctx.player.hold('playUri') : () => undefined;
            await ctx.advance(30000);
            expect(ctx.snapshot().phase).toBe('introSkip');
            const settle = async () => {
                release();
                await ctx.flush();
                await ctx.settleCue();
                await ctx.settleCue();
            };
            return { ...ctx, settle };
        };

        it('Next starts that track without the rest', async () => {
            const { engine, player, settle, snapshot } = await ending();
            engine.next();
            await settle();
            expect(snapshot().phase).toBe('playing');
            expect(snapshot().currentTrack).toBe(b);
            expect(snapshot().countdown.total).toBe(30000);
            expect(player.callsOf('play')).toEqual(['play a', 'play b']);
        });

        it('Next twice goes two tracks on', async () => {
            const { engine, settle, snapshot } = await ending();
            engine.next();
            engine.next();
            await settle();
            expect(snapshot().phase).toBe('playing');
            expect(snapshot().currentTrack).toBe(c);
        });

        it('pause keeps that track paused, and play starts it', async () => {
            const { engine, advance, flush, settle, player, snapshot } = await ending();
            engine.togglePlayPause();
            await settle();
            await advance(60000);
            expect(snapshot().phase).toBe('paused');
            expect(snapshot().currentTrack).toBe(b);
            expect(player.state.isPaused).toBe(true);
            engine.togglePlayPause();
            await flush();
            expect(snapshot().phase).toBe('playing');
            expect(snapshot().countdown).toMatchObject({ endsAt: Date.now() + 30000, total: 30000 });
        });
    });

    it('Spotify that fell asleep in a long rest and starts the track over is moved to the intro, not taken for a press', async () => {
        const { advance, flush, player, report, snapshot } = await waiting({ config: { restPattern: [60000] } });
        const { getPlayerState, resume } = player.controls;
        player.controls.getPlayerState = async () => undefined;
        player.controls.resume = async () => {
            await resume();
            player.state.position = 0;
            player.controls.getPlayerState = getPlayerState;
            report();
        };
        await advance(60000);
        report();
        await flush();
        expect(snapshot().phase).toBe('playing');
        expect(snapshot().currentTrack).toBe(b);
        expect(player.state.position).toBe(15000);
        await advance(1000);
        expect(snapshot().currentTrack).toBe(b);
    });

    it('next on a remote just after Spotify woke up at the intro is acted on', async () => {
        const { advance, flush, player, report, settleCue, snapshot } = await waiting({ config: { restPattern: [60000] } });
        const { getPlayerState, resume } = player.controls;
        player.controls.getPlayerState = async () => undefined;
        player.controls.resume = async () => {
            await resume();
            player.controls.getPlayerState = getPlayerState;
        };
        await advance(60000);
        report();
        await flush();
        expect(snapshot().phase).toBe('playing');
        await advance(3000);
        // b was still in Spotify's queue, so Spotify starts it over.
        report({ isPaused: false, position: 0 });
        await settleCue();
        expect(snapshot().currentTrack).toBe(c);
    });

    it('Next works at once when the cue before the rest failed', async () => {
        const { engine, advance, flush, player, settleCue, snapshot } = setup();
        engine.selectTrack(a, all, [b, c]);
        await flush();
        const { playUri } = player.controls;
        player.controls.playUri = async () => { throw new Error('no'); };
        const release = player.hold('pause');
        await advance(30000);
        expect(snapshot().phase).toBe('error');
        player.controls.playUri = playUri;
        engine.next();
        release();
        await flush();
        await settleCue();
        expect(snapshot().phase).toBe('playing');
        expect(snapshot().currentTrack).toBe(c);
    });
});

describe('what the screens show', () => {
    it('says after a rest whether a new track starts or the same one goes on', async () => {
        const { advance, settleCue, snapshot } = await playing({ config: { timerMode: 'rest', afterRest: 'sameTrack' } });
        await advance(30000);
        await settleCue();
        expect(snapshot().phase).toBe('resting');
        expect(snapshot().rest).toMatchObject({ startsTrack: false, trackAfter: a });

        const skipping = await playing();
        await skipping.advance(30000);
        await skipping.settleCue();
        expect(skipping.snapshot().rest).toMatchObject({ startsTrack: true, trackAfter: b });
    });

    it('names the playlist, and says whether its queue is shuffled', async () => {
        const { engine, flush, snapshot } = setup();
        expect(snapshot().selection).toMatchObject({ sourceName: null, tracks: [] });
        engine.selectTrack(a, { ...all, name: 'Spin' }, [b]);
        await flush();
        expect(snapshot().selection).toMatchObject({ sourceName: 'Spin', tracks: all.tracks, shuffled: false });
        engine.playShuffled({ ...all, name: 'Spin' }, null);
        await flush();
        expect(snapshot().selection.shuffled).toBe(true);
    });

    it('knows how far the track has come', async () => {
        const { engine, report, advance } = await playing();
        report({ position: 4000 });
        await advance(3000);
        expect(engine.getPosition()).toBe(7000);
        report({ isPaused: true, position: 7000 });
        await advance(5000);
        expect(engine.getPosition()).toBe(7000);
        expect(setup().engine.getPosition()).toBeNull();
    });

    it('goes on from the step a track was picked for, when more than one holds it', async () => {
        const both = track('both', 112);
        const low = track('low', 109);
        const high = track('high', 115);
        const source = sourceOf([both, low, high]);
        const config = { tempoMode: 'pattern', patternSteps: stepsFromTempos([108, 112]) } as const;

        const first = setup({ config: { ...config, patternSteps: stepsFromTempos([108, 112]) } });
        first.engine.selectTrack(both, source, [], null, source.tracks, 0);
        await first.flush();
        expect(first.snapshot().tempo.step).toBe(0);
        expect(first.snapshot().nextTrack).toBe(high);

        const second = setup({ config: { ...config, patternSteps: stepsFromTempos([108, 112]) } });
        second.engine.selectTrack(both, source, [], null, source.tracks, 1);
        await second.flush();
        expect(second.snapshot().tempo.step).toBe(1);
        expect(second.snapshot().nextTrack).toBe(low);
    });
});

describe('a queued track that could not be played', () => {
    const failing = async (config: object, picked = a, upcoming = [b, c]) => {
        const ctx = setup({ config });
        ctx.engine.selectTrack(picked, all, upcoming);
        await ctx.flush();
        ctx.report({ position: 4000 });
        ctx.player.fail('playUri', new Error('No'));
        ctx.engine.next();
        await ctx.flush();
        expect(ctx.snapshot().phase).toBe('error');
        return ctx;
    };

    it('is passed over in what comes next, as Next does', async () => {
        const { engine, snapshot, flush, player } = await failing({});
        expect(snapshot().error?.track).toBe(b);
        expect(snapshot().nextTrack).toBe(c);
        expect(snapshot().canSkipNext).toBe(true);
        engine.next();
        await flush();
        expect(player.callsOf('play').pop()).toBe('play c');
        expect(snapshot().nextTrack).toBe(a);
        expect(snapshot().canSkipNext).toBe(true);
    });

    it('has not come anywhere, also while the track before it plays on', async () => {
        const { engine, advance } = await failing({});
        expect(engine.getPosition()).toBeNull();
        await advance(5000);
        expect(engine.getPosition()).toBeNull();
    });

    it('shows its own step of the tempo pattern', async () => {
        const quick = track('quick', 150);
        const slow = track('slow', 110);
        const { engine, player, flush, snapshot } = setup({ config: { tempoMode: 'pattern', patternSteps: stepsFromTempos([150, 110]) } });
        engine.selectTrack(quick, sourceOf([quick, slow]), []);
        await flush();
        expect(snapshot().tempo).toMatchObject({ step: 0, current: 150, next: 110 });
        player.fail('playUri', new Error('No'));
        engine.next();
        await flush();
        expect(snapshot().tempo).toMatchObject({ step: 1, current: 110 });
        expect(snapshot().canSkipNext).toBe(true);
    });
});

describe('what comes next, for the screens', () => {
    const quick = track('quick', 150);
    const slow = track('slow', 110);
    const patternOf = (tempos: number[]) => ({ config: { tempoMode: 'pattern' as const, patternSteps: stepsFromTempos(tempos) } });

    it('is the same track again when a pattern comes back to it', async () => {
        const { engine, player, flush, snapshot } = setup(patternOf([150, 110, 110]));
        engine.selectTrack(slow, sourceOf([quick, slow]), [], null, undefined, 1);
        await flush();
        expect(snapshot().currentTrack).toBe(slow);
        expect(snapshot().nextTrack).toBe(slow);
        expect(snapshot().tempo).toMatchObject({ step: 1, nextStep: 2, next: 110 });
        engine.next();
        await flush();
        expect(player.callsOf('play').pop()).toBe('play slow');
    });

    it('is the track that is left while Previous is under way', async () => {
        const { engine, player, flush, snapshot } = setup();
        engine.selectTrack(a, all, [b, c]);
        await flush();
        engine.next();
        await flush();
        const release = player.hold('playUri');
        engine.previous();
        await flush();
        expect(snapshot().targetTrack).toBe(a);
        expect(snapshot().nextTrack).toBe(b);
        release();
        await flush();
        expect(snapshot().nextTrack).toBe(b);
    });

    it('goes with the step of a picked track that could not be played', async () => {
        const { engine, player, flush, snapshot } = setup(patternOf([150, 110]));
        engine.selectTrack(quick, sourceOf([quick, slow]), []);
        await flush();
        player.fail('playUri', new Error('No'));
        engine.selectTrack(slow, sourceOf([quick, slow]), [], null, undefined, 1);
        await flush();
        expect(snapshot().phase).toBe('error');
        expect(snapshot().tempo).toMatchObject({ step: 1, current: 110 });
    });

    it('has no step that the pattern does not have any more', async () => {
        const { engine, player, flush, snapshot } = setup(patternOf([150, 150, 110]));
        engine.selectTrack(quick, sourceOf([quick, slow]), [], null, undefined, 1);
        await flush();
        player.fail('playUri', new Error('No'));
        engine.next();
        await flush();
        expect(snapshot().tempo).toMatchObject({ step: 2, current: 110 });
        engine.configure({ ...baseConfig, tempoMode: 'pattern', patternSteps: stepsFromTempos([150, 110]) });
        expect(snapshot().tempo).toMatchObject({ stepCount: 2, step: 1, current: 110 });
        engine.configure({ ...baseConfig, tempoMode: 'pattern', patternSteps: stepsFromTempos([150]) });
        expect(snapshot().tempo).toMatchObject({ stepCount: 1, step: null, current: null });
    });

    it('has no step for a failed track when no track is in the pattern any more', async () => {
        const { engine, player, flush, snapshot } = setup(patternOf([150, 110]));
        engine.selectTrack(quick, sourceOf([quick, slow]), [], null, undefined, 0);
        await flush();
        player.fail('playUri', new Error('No'));
        engine.next();
        await flush();
        expect(snapshot().tempo.step).toBe(1);
        engine.configure({ ...baseConfig, tempoMode: 'pattern', patternSteps: stepsFromTempos([60, 70]) });
        expect(snapshot().tempo).toMatchObject({ step: null, current: null });
    });
});

describe('tracks that are known better after the music has started', () => {
    const faster = (tracks: readonly (typeof b)[]) => tracks.map(item => (item.id === 'b' ? { ...item, tempo: 170 } : item));

    it('leaves a queue that works as it is', async () => {
        const { engine, flush, snapshot } = setup();
        engine.selectTrack(a, all, [c, b]);
        await flush();
        const { queue, selection } = snapshot();
        engine.updateTracks(faster);
        expect(snapshot().queue).toEqual(queue);
        expect(snapshot().selection.revision).toBe(selection.revision);
        expect(snapshot().selection.tracks.find(({ id }) => id === 'b')?.tempo).toBe(170);
    });

    it('fills the queue when no track was at the tempo', async () => {
        const { engine, flush, snapshot } = setup();
        engine.selectTrack(a, all, [c]);
        await flush();
        engine.setTempo(168);
        expect(snapshot().selection.listed).toEqual([]);
        engine.updateTracks(faster);
        expect(snapshot().selection.listed.map(({ id }) => id)).toEqual(['b']);
        expect(snapshot().nextTrack?.id).toBe('b');
    });

    it('keeps the queue when only the track that plays is at the tempo now', async () => {
        const { engine, flush, snapshot } = setup();
        engine.selectTrack(a, all, [c]);
        await flush();
        engine.setTempo(180);
        expect(snapshot().queue).toEqual([c, ...all.tracks]);
        engine.updateTracks(tracks => tracks.map(item => (item.id === 'a' ? { ...item, tempo: 182 } : item)));
        expect(snapshot().queue).toEqual([c, ...all.tracks]);
        // Still open for one that is found later.
        engine.updateTracks(tracks => tracks.map(item => (item.id === 'b' ? { ...item, tempo: 181 } : item)));
        expect(snapshot().queue.map(({ id }) => id)).toEqual(['b', 'a', 'b']);
    });

    it('does nothing without a playlist, or when nothing is new', async () => {
        const { engine, flush, snapshot } = setup();
        engine.updateTracks(faster);
        engine.selectTrack(a, all, [c]);
        await flush();
        const before = snapshot();
        engine.updateTracks(tracks => [...tracks]);
        expect(snapshot()).toBe(before);
    });
});

describe('Auto-skip: the next track, without a rest', () => {
    const skip = { config: { timerMode: 'skip' } } as const;

    it('plays the next track from its intro as soon as a part has played', async () => {
        const { advance, player, settleCue, snapshot } = await playing(skip);
        expect(snapshot().countdown.endsWith).toBe('nextTrack');
        await advance(30000);
        expect(snapshot().phase).toBe('introSkip');
        expect(snapshot().rest).toBeNull();
        await settleCue();

        expect(snapshot()).toMatchObject({ phase: 'playing', currentTrack: b, queue: [c, ...all.tracks], rest: null });
        expect(player.calls).toEqual(['play a', 'queue b', 'play b', 'pause', 'seek 15000', 'resume']);
        expect(snapshot().countdown).toMatchObject({ endsAt: Date.now() + 30000, total: 30000, endsWith: 'nextTrack' });
        // No rest was taken from the pattern either.
        expect(snapshot().restPattern.nextIndex).toBe(0);
    });

    it('does the same at the outro of a short track', async () => {
        const short = track('short', 120, 25000);
        const { engine, advance, flush, settleCue, snapshot } = setup(skip);
        engine.selectTrack(short, sourceOf([short, b]), [b]);
        await flush();
        expect(snapshot().countdown).toMatchObject({ total: 20000, endsWith: 'nextTrack' });
        await advance(20000);
        await settleCue();
        expect(snapshot()).toMatchObject({ phase: 'playing', currentTrack: b });
    });

    it('starts over after the last track, in the same order', async () => {
        const { engine, advance, flush, player, settleCue } = setup(skip);
        engine.selectTrack(b, all, [c, d]);
        await flush();
        for (let part = 0; part < 6; part++) {
            await advance(30000);
            await settleCue();
        }
        expect(player.callsOf('play')).toEqual(['b', 'c', 'd', 'a', 'b', 'c', 'd'].map(id => `play ${id}`));
    });

    it('takes a Next pressed at that very moment for the same thing, and one more for one further', async () => {
        const { engine, advance, player, settleCue, snapshot } = await playing(skip);
        const release = player.hold('playUri');
        await advance(30000);
        engine.next();
        release();
        await settleCue();
        expect(snapshot()).toMatchObject({ phase: 'playing', currentTrack: b });
        expect(player.callsOf('play')).toEqual(['play a', 'play b']);

        const again = player.hold('playUri');
        player.state.position = 15000;
        await advance(30000);
        engine.next();
        engine.next();
        again();
        await settleCue();
        // c was the last one that was queued, so one further is the first.
        expect(snapshot()).toMatchObject({ phase: 'playing', currentTrack: a });
    });

    it('goes one further when Next is pressed twice at that moment', async () => {
        const { engine, advance, flush, player, settleCue, snapshot } = setup(skip);
        engine.selectTrack(a, all, [b, c, d]);
        await flush();
        const release = player.hold('playUri');
        await advance(30000);
        engine.next();
        engine.next();
        release();
        await settleCue();
        await settleCue();
        expect(snapshot()).toMatchObject({ phase: 'playing', currentTrack: c, queue: [d, ...all.tracks] });
    });

    it('goes back to the track that was left when Previous is pressed, at once or later', async () => {
        for (const hold of [true, false]) {
            const { engine, advance, player, settleCue, snapshot } = await playing(skip);
            const release = hold ? player.hold('playUri') : () => {};
            await advance(30000);
            if (!hold) await settleCue();
            engine.previous();
            release();
            await settleCue();
            await settleCue();
            expect(snapshot()).toMatchObject({ phase: 'playing', currentTrack: a, nextTrack: b });
        }
    });

    it('says so when the next track cannot be played, and tries it again', async () => {
        const { engine, advance, player, settleCue, snapshot } = await playing(skip);
        player.fail('playUri', new Error('Track is not available'));
        await advance(30000);
        expect(snapshot()).toMatchObject({ phase: 'error', error: { track: b } });
        player.succeed('playUri');
        engine.retry();
        await settleCue();
        expect(snapshot()).toMatchObject({ phase: 'playing', currentTrack: b });
    });

    it('follows next and previous on a headset', async () => {
        const { advance, player, report, settleCue, snapshot } = await playing(skip);
        report({ uri: a.uri, isPaused: false, position: 10000 });
        await advance(5000);
        // Next: Spotify takes ours from its queue.
        report({ uri: b.uri, isPaused: false, position: 0 });
        await settleCue();
        expect(snapshot()).toMatchObject({ phase: 'playing', currentTrack: b });
        expect(player.queued).toEqual([b.uri, c.uri]);
        report({ position: 15000 });
        await advance(20000);
        // Previous: Spotify starts the track over.
        report({ position: 0 });
        await settleCue();
        expect(snapshot()).toMatchObject({ phase: 'playing', currentTrack: a });
    });

    it('goes to one next track after a long absence, not to many', async () => {
        const { engine, player, report, settleCue, snapshot } = await playing(skip);
        report({ uri: a.uri, isPaused: false, position: 0 });
        jest.setSystemTime(Date.now() + 100000);
        player.state.position = 100000;
        engine.sync();
        await settleCue();
        expect(snapshot()).toMatchObject({ phase: 'playing', currentTrack: b });
        expect(player.callsOf('play')).toEqual(['play a', 'play b']);
    });

    it('stays with the track Spotify went on to while the app was away', async () => {
        const { engine, player, report, settleCue, snapshot } = await playing(skip);
        report({ uri: a.uri, isPaused: false, position: 0 });
        jest.setSystemTime(Date.now() + 240000);
        // Spotify has played a to its end and taken b from its queue.
        player.state.uri = b.uri;
        player.state.position = 40000;
        engine.sync();
        await settleCue();
        expect(snapshot()).toMatchObject({ phase: 'playing', currentTrack: b, queue: [c, ...all.tracks] });
        // It was not started a second time.
        expect(player.callsOf('play')).toEqual(['play a']);
        report();
        expect(snapshot()).toMatchObject({ phase: 'playing', currentTrack: b });
    });

    describe.each([
        ['timer', false, 300000],
        ['report', true, 300000],
        ['timer', false, 30000],
        ['report', true, 30000],
    ] as const)('after an absence in which Spotify played what was left in its queue (the %s comes first: %s, parts of %s ms)', (_name, reportFirst, autoSkipTime) => {
        const short = ['a1', 'b1', 'c1', 'd1'].map(id => track(id, 120, 100000));

        /** On the track at `at`, that plays to its outro; then Spotify goes on with the second one, which it still had. */
        const leftover = async (at: number) => {
            const ctx = setup({ config: { timerMode: 'skip', autoSkipTime } });
            ctx.player.state.duration = 100000;
            ctx.engine.selectTrack(short[0], sourceOf(short), short.slice(1));
            await ctx.flush();
            for (let step = 0; step < at; step++) {
                await ctx.advance(Math.min(autoSkipTime, step === 0 ? 95000 : 80000));
                await ctx.settleCue();
                ctx.report();
            }
            expect(ctx.snapshot().currentTrack).toBe(short[at]);
            jest.setSystemTime(Date.now() + 130000);
            const change = { uri: short[1].uri, isPaused: false, position: 45000 };
            if (reportFirst) ctx.report(change);
            else Object.assign(ctx.player.state, change);
            ctx.engine.sync();
            await ctx.settleCue();
            await ctx.settleCue();
            return ctx;
        };

        it('goes to our own next track, not back', async () => {
            const { snapshot } = await leftover(2);
            expect(snapshot()).toMatchObject({ phase: 'playing', currentTrack: short[3], queue: short });
        });

        it('starts over after the last one', async () => {
            const { player, snapshot } = await leftover(3);
            expect(snapshot()).toMatchObject({ phase: 'playing', currentTrack: short[0] });
            expect(player.state.isPaused).toBe(false);
        });
    });

    it('goes on after the last track, also when Spotify had one left from an earlier playlist', async () => {
        const { engine, advance, flush, player, report, settleCue, snapshot } = await playing(skip);
        const other = track('other');
        // b is in Spotify's queue now, and does not belong to what is played next.
        engine.selectTrack(other, sourceOf([other], 'playlist-2'), []);
        await flush();
        report();
        await advance(1000);
        jest.setSystemTime(Date.now() + 300000);
        report({ uri: b.uri, isPaused: false, position: 5000 });
        await settleCue();
        expect(snapshot()).toMatchObject({ phase: 'playing', currentTrack: other });
        expect(player.state.isPaused).toBe(false);
        expect(player.state.uri).toBe(other.uri);
    });

    it('takes over our own next track also when Spotify does not answer', async () => {
        const { player, report, settleCue, snapshot } = await playing(skip);
        report({ uri: a.uri, isPaused: false, position: 0 });
        jest.setSystemTime(Date.now() + 240000);
        player.controls.getPlayerState = async () => undefined;
        report({ uri: b.uri, isPaused: false, position: 40000 });
        await settleCue();
        expect(snapshot()).toMatchObject({ phase: 'playing', currentTrack: b, countdown: { total: 30000 } });
    });

    it('goes on with the list when music was picked in Spotify while the app was away after the last track', async () => {
        const { engine, flush, player, report, settleCue, snapshot } = setup(skip);
        engine.selectTrack(b, sourceOf([a, b]), []);
        await flush();
        jest.setSystemTime(Date.now() + 130000);
        report({ uri: 'spotify:track:other', isPaused: false, position: 5000 });
        await settleCue();
        expect(snapshot()).toMatchObject({ phase: 'playing', currentTrack: a });
        expect(player.state.uri).toBe(a.uri);
    });

    it('goes on when the track played out and stopped just before its time', async () => {
        const ctx = setup({ config: { timerMode: 'skip', outroSkipTime: 0, autoSkipTime: 300000 } });
        ctx.engine.selectTrack(a, all, [b, c]);
        await ctx.flush();
        ctx.report({ uri: a.uri, isPaused: false, position: 0 });
        await ctx.advance(198500);
        ctx.report({ isPaused: true, position: 0 });
        await ctx.settleCue();
        expect(ctx.snapshot()).toMatchObject({ phase: 'playing', currentTrack: b });
    });

    it('is not left when the timer is switched off while Spotify is asked after an absence', async () => {
        const { engine, player, report, settleCue, snapshot } = await playing(skip);
        report({ uri: a.uri, isPaused: false, position: 0 });
        jest.setSystemTime(Date.now() + 60000);
        engine.sync();
        const read = player.controls.getPlayerState;
        player.controls.getPlayerState = async () => {
            engine.configure({ ...baseConfig, timerMode: 'off' });
            return read();
        };
        await settleCue();
        expect(snapshot()).toMatchObject({ phase: 'playing', currentTrack: a });
    });

    it('gives a whole part when it is switched on from off', async () => {
        const { engine, advance, player, report, snapshot } = await playing({ config: { timerMode: 'off' } });
        report({ uri: a.uri, isPaused: false, position: 0 });
        await advance(29000);
        engine.configure({ ...baseConfig, timerMode: 'skip' });
        expect(snapshot().countdown).toMatchObject({ endsAt: Date.now() + 30000, total: 30000 });
        await advance(29000);
        expect(player.callsOf('play')).toEqual(['play a']);
    });

    it.each([197000, 194000])('plays the track to its end when it is switched on in the outro or just before it (%s)', async (position) => {
        const { engine, advance, player, report, settleCue, snapshot } = await playing({ config: { timerMode: 'off' } });
        report({ uri: a.uri, isPaused: false, position });
        engine.configure({ ...baseConfig, timerMode: 'skip' });
        await advance(198900 - position);
        expect(player.callsOf('play')).toEqual(['play a']);
        await advance(100);
        await settleCue();
        expect(snapshot()).toMatchObject({ phase: 'playing', currentTrack: b });
    });

    it('gives a whole part when it is switched on while Spotify is asked after an absence', async () => {
        const { engine, player, report, settleCue, snapshot } = await playing({ config: { timerMode: 'off' } });
        report({ uri: a.uri, isPaused: false, position: 0 });
        jest.setSystemTime(Date.now() + 40000);
        const read = player.controls.getPlayerState;
        player.controls.getPlayerState = async () => {
            engine.configure({ ...baseConfig, timerMode: 'skip' });
            return read();
        };
        engine.sync();
        await settleCue();
        expect(snapshot()).toMatchObject({ phase: 'playing', currentTrack: a, countdown: { total: 30000, endsWith: 'nextTrack' } });
        expect(player.callsOf('play')).toEqual(['play a']);
    });

    it('takes one step of a tempo pattern per track', async () => {
        const tracks = [track('f1', 150), track('s1', 110), track('f2', 151), track('s2', 111)];
        const { engine, advance, flush, settleCue, snapshot } = setup({ config: { timerMode: 'skip', tempoMode: 'pattern', patternSteps: stepsFromTempos([150, 110]) } });
        engine.playShuffled(sourceOf(tracks), null);
        await flush();
        const steps = [snapshot().tempo.step];
        for (let part = 0; part < 3; part++) {
            await advance(30000);
            await settleCue();
            steps.push(snapshot().tempo.step);
        }
        expect(steps).toEqual([0, 1, 0, 1]);
    });
});

describe('a tempo pattern with Auto-rest', () => {
    it.each([['nextTrack', [0, 1, 0]], ['sameTrack', [0, 0, 0]]] as const)('%s: a step moves on with the track', async (afterRest, expected) => {
        const tracks = [track('f1', 150), track('s1', 110), track('f2', 151), track('s2', 111)];
        const { engine, advance, flush, player, settleCue, snapshot } = setup({ config: { afterRest, tempoMode: 'pattern', patternSteps: stepsFromTempos([150, 110]) } });
        engine.playShuffled(sourceOf(tracks), null);
        await flush();
        const steps = [snapshot().tempo.step];
        for (let part = 0; part < 2; part++) {
            await advance(30000);
            player.state.position += 30000;
            await settleCue();
            await advance(5000);
            steps.push(snapshot().tempo.step);
            expect(snapshot().phase).toBe('playing');
        }
        expect(steps).toEqual(expected);
    });
});

describe('changing what the timer does while it runs', () => {
    const NEXT = { ...baseConfig, timerMode: 'rest', afterRest: 'nextTrack' } as const;
    const SAME = { ...baseConfig, timerMode: 'rest', afterRest: 'sameTrack' } as const;
    const SKIP = { ...baseConfig, timerMode: 'skip' } as const;
    const OFF = { ...baseConfig, timerMode: 'off' } as const;

    it.each([
        ['Auto-skip', NEXT, SKIP, { phase: 'playing', currentTrack: b, rest: null }],
        ['Auto-rest, next track', SKIP, NEXT, { phase: 'resting', currentTrack: b, rest: { startsTrack: true } }],
        ['Auto-rest, same track', SKIP, SAME, { phase: 'resting', currentTrack: a, rest: { startsTrack: false } }],
        ['the same track', NEXT, SAME, { phase: 'resting', currentTrack: a, rest: { startsTrack: false } }],
        ['the next track', SAME, NEXT, { phase: 'resting', currentTrack: b, rest: { startsTrack: true } }],
        ['off', SKIP, OFF, { phase: 'playing', currentTrack: a, rest: null }],
    ] as const)('during a part, to %s: this part ends that way, at its own time', async (_name, from, to, expected) => {
        const { engine, advance, settleCue, snapshot } = await playing({ config: from });
        await advance(10000);
        const { endsAt } = snapshot().countdown;
        engine.configure(to);
        await settleCue();
        expect(snapshot().countdown.endsAt).toBe(endsAt);
        await advance(20000);
        await settleCue();
        expect(snapshot()).toMatchObject(expected);
    });

    it.each([
        ['Auto-skip', NEXT, SKIP, b],
        ['the same track', NEXT, SAME, b],
        ['off', NEXT, OFF, b],
        ['Auto-skip', SAME, SKIP, a],
        ['the next track', SAME, NEXT, a],
    ] as const)('during a rest, to %s: this rest ends as it began, and the new way counts after it', async (_name, from, to, after) => {
        const { engine, advance, player, settleCue, snapshot } = await playing({ config: from });
        await advance(30000);
        await settleCue();
        const { rest } = snapshot();
        await advance(1000);
        engine.configure(to);
        expect(snapshot()).toMatchObject({ phase: 'resting', rest });
        player.state.position = 30000;
        await advance(5000);
        await settleCue();
        expect(snapshot()).toMatchObject({ phase: 'playing', currentTrack: after });
        expect(snapshot().countdown.endsWith).toBe({ skip: 'nextTrack', rest: to.afterRest === 'sameTrack' ? 'restThenSame' : 'restThenNext', off: 'repeat' }[to.timerMode]);
    });

    it('during the cue ahead of a rest: the rest still comes', async () => {
        const { engine, advance, player, settleCue, snapshot } = await playing({ config: NEXT });
        const release = player.hold('playUri');
        await advance(30000);
        engine.configure(SKIP);
        release();
        await settleCue();
        expect(snapshot()).toMatchObject({ phase: 'resting', currentTrack: b });
    });

});
