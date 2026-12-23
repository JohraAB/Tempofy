import { AfterRest, TimerMode } from '../../helpers/types';
import { MIN_OUTRO_MS, RAISE_AFTER_PAUSE_MS, RAISE_SETTLE_MS, SEEK_SETTLE_MS } from '../engine';
import { SetupOptions, baseConfig, setup, sourceOf, track } from '../testing/harness';

// The sound goes down before a change and up after it. The fake player records
// "lower" and "raise" among the commands, so their order shows.

const a = track('a');
const b = track('b');
const c = track('c');
const all = sourceOf([a, b, c]);
const LEAD = 1000;
const PART = baseConfig.autoSkipTime;
const REST = baseConfig.restPattern[0];

const playing = async ({ config, ...options }: SetupOptions = {}) => {
    const ctx = setup({ leadMs: LEAD, config, ...options });
    ctx.engine.selectTrack(a, all, [b, c]);
    await ctx.flush();
    ctx.player.calls.length = 0;
    return {
        ...ctx,
        /** What was done since the last time this was asked, without what went into Spotify's queue. */
        done: () => ctx.player.calls.splice(0).filter(call => !call.startsWith('queue')),
    };
};
type Ctx = Awaited<ReturnType<typeof playing>>;

/** Whether the sound is down after these calls. */
const isLow = (calls: string[]) => calls.filter(call => call === 'lower' || call === 'raise').pop() === 'lower';

/** Into the last moment of the part, with the sound down. */
const fading = async (options?: SetupOptions) => {
    const ctx = await playing(options);
    await ctx.advance(PART - LEAD / 2);
    expect(ctx.done()).toEqual(['lower']);
    return ctx;
};

beforeEach(() => {
    jest.useFakeTimers();
    jest.setSystemTime(new Date('2026-12-23T10:00:00Z'));
});
afterEach(() => jest.useRealTimers());

describe('a change made by the timer', () => {
    it('Auto-rest, next track: down before the part ends, down over the cue, up in the silence, down and up around the resume', async () => {
        const { advance, done, snapshot } = await playing();

        await advance(PART - LEAD - 1);
        expect(done()).toEqual([]);
        await advance(1);
        expect(done()).toEqual(['lower']);
        // The part keeps its length.
        await advance(LEAD - 1);
        expect(done()).toEqual([]);
        expect(snapshot().phase).toBe('playing');
        await advance(1);
        await advance(SEEK_SETTLE_MS);
        expect(done()).toEqual(['lower', 'play b', 'pause', 'seek 15000']);
        expect(snapshot().phase).toBe('resting');

        await advance(RAISE_AFTER_PAUSE_MS);
        expect(done()).toEqual(['raise']);
        await advance(REST - LEAD - RAISE_AFTER_PAUSE_MS - 1);
        expect(done()).toEqual([]);
        await advance(1);
        expect(done()).toEqual(['lower']);
        await advance(LEAD - 1);
        expect(done()).toEqual([]);
        await advance(1);
        expect(done()).toEqual(['resume', 'raise']);
        expect(snapshot().phase).toBe('playing');
    });

    it('Auto-rest, same track', async () => {
        const { advance, done } = await playing({ config: { afterRest: 'sameTrack' } });

        await advance(PART);
        expect(done()).toEqual(['lower', 'pause']);
        await advance(REST - 1);
        expect(done()).toEqual(['raise', 'lower']);
        await advance(1);
        expect(done()).toEqual(['resume', 'raise']);
    });

    it('Auto-skip: down until the next track is at its intro and on', async () => {
        const { advance, done } = await playing({ config: { timerMode: 'skip' } });

        await advance(PART);
        await advance(SEEK_SETTLE_MS);
        expect(done()).toEqual(['lower', 'lower', 'play b', 'pause', 'seek 15000', 'resume', 'raise']);
    });

    it('with the next track cued after the rest', async () => {
        const { advance, done } = await playing({ options: { cueNextTrack: 'afterRest' } });

        await advance(PART + REST);
        await advance(SEEK_SETTLE_MS);
        expect(done()).toEqual([
            'lower', 'pause', 'raise', 'lower', 'lower', 'play b', 'pause', 'seek 15000', 'resume', 'raise',
        ]);
    });

    it('a rest too short to turn it up in between stays down', async () => {
        const { advance, done } = await playing({ config: { afterRest: 'sameTrack', restPattern: [LEAD] } });

        await advance(PART + LEAD);
        expect(done()).toEqual(['lower', 'pause', 'lower', 'resume', 'raise']);
    });

    it('timer off: the counter goes round and nothing is turned down', async () => {
        const { advance, done } = await playing({ config: { timerMode: 'off' } });

        await advance(PART * 3);
        expect(done()).toEqual([]);
    });
});

describe('without it', () => {
    it.each<[string, SetupOptions]>([
        ['switched off', { leadMs: LEAD, config: { softTransitions: false } }],
        ['on a phone that cannot', { leadMs: undefined, config: { softTransitions: true } }],
    ])('%s: the same commands at the same times', async (_name, options) => {
        const ctx = await playing(options);
        await ctx.advance(PART);
        await ctx.advance(SEEK_SETTLE_MS);
        expect(ctx.done()).toEqual(['play b', 'pause', 'seek 15000']);
        await ctx.advance(REST - 1);
        expect(ctx.done()).toEqual([]);
        await ctx.advance(1);
        expect(ctx.done()).toEqual(['resume']);
    });
});

describe('something happens while the sound is down for the end of a part', () => {
    it('pause: at once, and the sound is back', async () => {
        const { engine, flush, advance, done, snapshot } = await fading();

        engine.togglePlayPause();
        await flush();
        expect(done()).toEqual(['pause', 'raise']);
        await advance(60000);
        expect(done()).toEqual([]);

        // Play: the same half second is left, so it goes down right away.
        engine.togglePlayPause();
        await flush();
        expect(done()).toEqual(['resume', 'lower', 'lower']);
        await advance(LEAD / 2 - 1);
        expect(snapshot().phase).toBe('playing');
        await advance(1);
        expect(snapshot().phase).not.toBe('playing');
    });

    it('Next', async () => {
        const { engine, settleCue, done } = await fading();

        engine.next();
        await settleCue();
        expect(done()).toEqual(['lower', 'play b', 'pause', 'seek 15000', 'resume', 'raise']);
    });

    it('another track is picked', async () => {
        const { engine, flush, done } = await fading();

        engine.selectTrack(c, all, [a]);
        await flush();
        expect(done()).toEqual(['play c', 'raise']);
    });

    it('another tempo: the part still ends when it did', async () => {
        const { engine, advance, done, snapshot } = await fading();

        engine.setTempo(120);
        await advance(LEAD / 2 - 1);
        expect(done()).toEqual([]);
        expect(snapshot().phase).toBe('playing');
        await advance(1);
        expect(snapshot().phase).toBe('introSkip');
    });

    it('paused in Spotify', async () => {
        const { report, done } = await fading();

        report({ isPaused: true, position: 20000 });
        expect(done()).toEqual(['raise']);
    });

    it('the app leaves the screen, and nothing is turned down while it is away', async () => {
        const { engine, advance, settleCue, done } = await fading();

        engine.leave();
        expect(done()).toEqual(['raise']);
        await advance(LEAD);
        await settleCue();
        await advance(REST + PART + REST);
        expect(done()).not.toContain('lower');

        engine.sync();
        await advance(PART + REST);
        expect(done()).toContain('lower');
    });

    it('the timer is switched off', async () => {
        const { engine, done } = await fading();

        engine.configure({ ...baseConfig, softTransitions: true, timerMode: 'off' });
        expect(done()).toEqual(['raise']);
    });

    it('soft transitions are switched off, and on again', async () => {
        const { engine, done } = await fading();

        engine.configure({ ...baseConfig, softTransitions: false });
        expect(done()).toEqual(['raise']);
        engine.configure({ ...baseConfig, softTransitions: true });
        expect(done()).toEqual(['lower']);
    });

    it('the user signs out', async () => {
        const { engine, advance, done } = await fading();

        engine.reset();
        expect(done()).toEqual(['raise']);
        await advance(PART);
        expect(done()).toEqual([]);
    });

    it('Spotify cannot be reached for the next track', async () => {
        jest.spyOn(console, 'log').mockImplementation(() => {});
        const { player, advance, done, snapshot } = await fading();

        player.fail('playUri', new Error('gone'));
        await advance(LEAD);
        expect(snapshot().phase).toBe('error');
        // Up only when what was playing before has been paused.
        expect(done()).toEqual(['lower', 'play b', 'pause', 'raise']);
    });

    it('the pause for the rest fails', async () => {
        const { player, advance, done } = await fading({ config: { afterRest: 'sameTrack' } });

        player.fail('pause', new Error('gone'));
        await advance(LEAD / 2 + RAISE_AFTER_PAUSE_MS);
        expect(done()).toEqual(['pause', 'raise']);
    });

    it('the track is changed on a headset', async () => {
        const { report, flush, done } = await fading();

        report({ uri: b.uri, isPaused: false, position: 0 });
        await flush();
        expect(isLow(done())).toBe(false);
    });
});

describe('something happens while the sound is down for the end of a rest', () => {
    const nearEnd = async () => {
        const ctx = await playing();
        await ctx.advance(PART);
        await ctx.settleCue();
        await ctx.advance(REST - LEAD / 2);
        expect(isLow(ctx.done())).toBe(true);
        return ctx;
    };

    it('"Start now"', async () => {
        const { engine, flush, done } = await nearEnd();

        engine.skipRest();
        await flush();
        expect(done()).toEqual(['resume', 'raise']);
    });

    it('"+15 s": up again, and down before the new end', async () => {
        const { engine, advance, done } = await nearEnd();

        engine.extendRest(15000);
        await advance(RAISE_AFTER_PAUSE_MS);
        expect(done()).toEqual(['raise']);
        await advance(15000 + LEAD / 2 - LEAD - RAISE_AFTER_PAUSE_MS - 1);
        expect(done()).toEqual([]);
        await advance(1);
        expect(done()).toEqual(['lower']);
        await advance(LEAD);
        expect(done()).toEqual(['resume', 'raise']);
    });

    it('"Stay paused"', async () => {
        const { engine, flush, advance, done } = await nearEnd();

        engine.togglePlayPause();
        await flush();
        expect(done()).toEqual(['raise']);
        await advance(60000);
        expect(done()).toEqual([]);
    });

    it('"Start now" early in a rest does not turn it down first', async () => {
        const { engine, advance, settleCue, flush, done } = await playing();
        await advance(PART);
        await settleCue();
        await advance(REST / 2);
        done();

        engine.skipRest();
        await flush();
        expect(done()).toEqual(['resume']);
    });

    it('the resume is refused while the sound is down: up, and tried once more', async () => {
        const { player, advance, done, snapshot } = await nearEnd();

        player.fail('resume', new Error('no audio session'));
        await advance(LEAD / 2);
        expect(done()).toEqual(['resume', 'raise']);
        player.succeed('resume');
        await advance(RAISE_SETTLE_MS);
        expect(done()).toEqual(['resume']);
        expect(snapshot().phase).toBe('playing');
    });

    it('and gives up when it is refused again', async () => {
        const { player, advance, done, snapshot } = await nearEnd();

        player.fail('resume', new Error('no'));
        await advance(LEAD / 2 + RAISE_SETTLE_MS);
        expect(done()).toEqual(['resume', 'raise', 'resume']);
        expect(snapshot().phase).toBe('error');
    });

    it.each([
        ['connection', { code: 'CONNECTION_FAILED', namespace: 'AppRemote' }],
        ['network', { code: 'NETWORK_ERROR' }],
    ])('a lost %s is not tried again: that would wake Spotify twice', async (_name, details) => {
        const { player, advance, done, snapshot } = await nearEnd();

        player.fail('resume', Object.assign(new Error('gone'), details));
        await advance(LEAD / 2 + RAISE_SETTLE_MS);
        expect(done()).toEqual(['resume', 'raise']);
        expect(snapshot().error?.connection).toBe(true);
    });

    it('and does not take another track that plays by then for its own', async () => {
        const { player, advance, snapshot } = await nearEnd();

        player.fail('resume', new Error('no'));
        await advance(LEAD / 2);
        player.state.uri = 'spotify:track:foreign';
        player.state.isPaused = false;
        await advance(RAISE_SETTLE_MS);
        expect(snapshot().phase).toBe('error');
    });

    it('soft transitions are switched off: up, and the music starts on time', async () => {
        const { engine, advance, done } = await nearEnd();

        engine.configure({ ...baseConfig, softTransitions: false });
        expect(done()).toEqual(['raise']);
        await advance(LEAD / 2);
        expect(done()).toEqual(['resume']);
    });

    it('signing out at the very moment it was to go down', async () => {
        const { engine, advance, settleCue, flush, done } = await playing();
        await advance(PART);
        await settleCue();
        await advance(REST - LEAD - 1);
        done();

        jest.setSystemTime(Date.now() + 1);
        engine.sync();
        engine.reset();
        await flush();
        expect(isLow(done())).toBe(false);
    });
});

describe('buttons away from a change', () => {
    it('pause and play do not touch the sound', async () => {
        const { engine, flush, done } = await playing();

        engine.togglePlayPause();
        await flush();
        engine.togglePlayPause();
        await flush();
        expect(done()).toEqual(['pause', 'resume']);
    });

    it('Next does not wait, but the beginning of the track is covered', async () => {
        const { engine, settleCue, done } = await playing();

        engine.next();
        await settleCue();
        expect(done()).toEqual(['lower', 'play b', 'pause', 'seek 15000', 'resume', 'raise']);
    });
});

describe('the setting is changed while the next track is cued', () => {
    it.each([[false, ['raise']], [true, []]])('to %s', async (softTransitions, commands) => {
        const { engine, flush, advance, done } = await playing({ config: { softTransitions: !softTransitions } });

        engine.next();
        await flush();
        done();
        engine.configure({ ...baseConfig, softTransitions });
        expect(done()).toEqual(commands);
        await advance(SEEK_SETTLE_MS + RAISE_SETTLE_MS);
        expect(done().filter(call => call === 'lower' || call === 'raise')).toEqual([]);
    });
});

describe('whatever is pressed, in any order, the sound comes back', () => {
    const TIMERS: [TimerMode, AfterRest][] = [['skip', 'nextTrack'], ['rest', 'nextTrack'], ['rest', 'sameTrack'], ['off', 'nextTrack']];

    /** The same numbers every time for a seed. */
    const numbers = (seed: number) => () => {
        seed = (seed * 1103515245 + 12345) % 2147483648;
        return seed / 2147483648;
    };

    /** Calls that Spotify does not answer until later. */
    const HELD = ['playUri', 'pause', 'resume', 'seek'] as const;
    let releases: (() => void)[] = [];

    const ACTIONS: ((ctx: Ctx) => void)[] = [
        ({ engine }) => engine.next(),
        ({ engine }) => engine.previous(),
        ({ engine }) => engine.togglePlayPause(),
        ({ engine }) => engine.skipRest(),
        ({ engine }) => engine.holdRest(),
        ({ engine }) => engine.extendRest(15000),
        ({ engine }) => engine.setTempo(120),
        ({ engine }) => engine.retry(),
        ({ engine }) => engine.selectTrack(c, all, [a, b]),
        ({ engine }) => engine.leave(),
        ({ engine }) => engine.sync(),
        ({ player }) => { releases.push(player.hold(HELD[releases.length % HELD.length])); },
        () => { releases.splice(0).forEach(release => release()); },
        ({ report }) => report({ isPaused: true }),
        ({ report }) => report({ isPaused: false }),
        ({ report }) => report({ uri: c.uri, isPaused: false, position: 0 }),
        ({ player }) => player.fail('playUri', new Error('gone')),
        ({ player }) => player.fail('resume', new Error('gone')),
        ({ player }) => player.fail('pause', new Error('gone')),
        ({ player }) => { player.succeed('playUri'); player.succeed('resume'); player.succeed('pause'); },
    ];

    it.each(TIMERS)('timer %s, then %s', async (timerMode, afterRest) => {
        for (let seed = 1; seed <= 150; seed++) {
            const random = numbers(seed);
            releases = [];
            const ctx = await playing({ config: { timerMode, afterRest } });
            const played: string[] = [];
            for (let step = 0; step < 12; step++) {
                ACTIONS[Math.floor(random() * ACTIONS.length)](ctx);
                // Mostly soon after each other, sometimes to just around a change.
                const wait = random();
                await ctx.advance(wait < 0.5 ? random() * 100 : wait < 0.8 ? random() * 2000 : PART - random() * 2000);
                played.push(...ctx.done());

                const { phase, countdown, rest } = ctx.snapshot();
                const endsAt = phase === 'resting' ? rest?.endsAt : countdown.endsAt;
                const left = endsAt == null ? Infinity : endsAt - Date.now();
                const isSteady = phase === 'paused' || phase === 'error' || phase === 'idle' || (phase === 'playing' && left > LEAD);
                if (isSteady && isLow(played)) {
                    throw new Error(`seed ${seed}, step ${step}: ${phase} with ${left} ms left and the sound down\n${played.join(', ')}`);
                }
            }
            ctx.engine.reset();
            await ctx.advance(MIN_OUTRO_MS);
            played.push(...ctx.done());
            expect(isLow(played)).toBe(false);
            jest.clearAllTimers();
        }
    });
});
