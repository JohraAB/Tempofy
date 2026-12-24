import { UNDO_MS } from '../engine';
import { baseConfig, setup, sourceOf, track } from '../testing/harness';

const a = track('a');
const b = track('b');
const c = track('c');
const d = track('d');
const all = sourceOf([a, b, c, d]);
const other = sourceOf([track('x'), track('y')], 'playlist-2');

/** Track a, `ms` into it, with b, c and d after it. */
const playing = async (ms: number, options: Parameters<typeof setup>[0] = {}) => {
    const ctx = setup(options);
    ctx.engine.playInOrder(all, null);
    await ctx.flush();
    await ctx.advance(ms);
    ctx.report({ position: ms });
    return ctx;
};
type Ctx = Awaited<ReturnType<typeof playing>>;
const undo = async (ctx: Ctx) => {
    ctx.engine.undo();
    await ctx.flush();
    await ctx.settleCue();
};
const queue = (ctx: Ctx) => ctx.snapshot().queue.map(({ id }) => id);
const left = (ctx: Ctx) => {
    const { endsAt, remaining } = ctx.snapshot().countdown;
    return endsAt === null ? remaining : endsAt - Date.now();
};

beforeEach(() => {
    jest.useFakeTimers();
    jest.setSystemTime(new Date('2026-12-24T10:00:00Z'));
});
afterEach(() => jest.useRealTimers());

const WAYS: [string, (ctx: Ctx) => void][] = [
    ['Play', ctx => ctx.engine.playInOrder(other, null)],
    ['Shuffle', ctx => ctx.engine.playShuffled(other, null)],
    ['a tap on a track', ctx => ctx.engine.selectTrack(other.tracks[1], other, [])],
];

it.each(WAYS)('brings back what %s replaced: the track where it was, its queue and what was left of the part', async (_name, replace) => {
    const ctx = await playing(12000);
    const before = { queue: queue(ctx), left: left(ctx) };
    replace(ctx);
    await ctx.advance(4000);
    expect(ctx.snapshot().undo).toEqual({ track: a, position: 12000, resting: false });
    ctx.player.calls.length = 0;

    await undo(ctx);

    expect(ctx.player.calls.slice(0, 3)).toEqual(['play a', 'pause', 'seek 12000']);
    expect(ctx.player.state).toMatchObject({ uri: a.uri, isPaused: false });
    expect(ctx.snapshot()).toMatchObject({ phase: 'playing', undo: null });
    expect(ctx.snapshot().currentTrack?.id).toBe('a');
    expect(queue(ctx)).toEqual(before.queue);
    expect(left(ctx)).toBe(before.left);
    // The timer goes on from there.
    await ctx.advance(before.left! + 100);
    expect(ctx.snapshot().phase).toBe('resting');
});

it('has nothing to undo when nothing was on, and nothing after the time for it', async () => {
    const ctx = setup();
    ctx.engine.playInOrder(all, null);
    await ctx.flush();
    expect(ctx.snapshot().undo).toBeNull();
    ctx.engine.selectTrack(c, all, [d]);
    await ctx.advance(UNDO_MS - 1);
    expect(ctx.snapshot().undo).not.toBeNull();
    await ctx.advance(1);
    expect(ctx.snapshot().undo).toBeNull();
    ctx.player.calls.length = 0;
    await undo(ctx);
    expect(ctx.player.calls).toEqual([]);
});

it('keeps a track that was paused paused, with the same time left', async () => {
    const ctx = await playing(12000);
    ctx.engine.togglePlayPause();
    await ctx.advance(1000);
    const before = left(ctx);
    ctx.engine.playShuffled(other, null);
    await ctx.advance(3000);

    await undo(ctx);
    await ctx.advance(3000);

    expect(ctx.snapshot().phase).toBe('paused');
    expect(ctx.player.state.isPaused).toBe(true);
    expect(left(ctx)).toBe(before);
});

it('goes on with a rest, silent, for as long as was left of it', async () => {
    const ctx = await playing(0, { config: { restPattern: [20000] } });
    await ctx.advance(30000);
    await ctx.settleCue();
    expect(ctx.snapshot().phase).toBe('resting');
    await ctx.advance(5000);
    const restLeft = ctx.snapshot().rest!.endsAt - Date.now();
    ctx.engine.playInOrder(other, null);
    await ctx.advance(3000);
    expect(ctx.snapshot().undo).toMatchObject({ resting: true });

    await undo(ctx);

    expect(ctx.snapshot().phase).toBe('resting');
    expect(ctx.player.state).toMatchObject({ uri: b.uri, isPaused: true, position: 15000 });
    expect(Math.abs(ctx.snapshot().rest!.endsAt - Date.now() - restLeft)).toBeLessThan(1000);
    await ctx.advance(restLeft + 3000);
    expect(ctx.snapshot().phase).toBe('playing');
    expect(ctx.snapshot().currentTrack?.id).toBe('b');
});

it('brings back what was on before the first of two wrong taps', async () => {
    const ctx = await playing(12000);
    ctx.engine.selectTrack(c, all, [d]);
    await ctx.advance(2000);
    ctx.engine.selectTrack(d, all, []);
    await ctx.advance(UNDO_MS - 100);

    await undo(ctx);

    expect(ctx.snapshot().currentTrack?.id).toBe('a');
});

it('can be pressed while the wrong track is still being started', async () => {
    const ctx = await playing(12000);
    const release = ctx.player.hold('playUri');
    ctx.engine.selectTrack(c, all, [d]);
    await ctx.flush();
    ctx.engine.undo();
    release();
    await ctx.advance(3000);
    expect(ctx.player.state.uri).toBe(a.uri);
    expect(ctx.snapshot()).toMatchObject({ phase: 'playing' });
    expect(ctx.snapshot().currentTrack?.id).toBe('a');
});

it('is over when the timer, the tempos or the class is changed', async () => {
    for (const change of [{ autoSkipTime: 45000 }, { restPattern: [9000] }, { timerMode: 'off' as const }, { bpmRange: 9 }]) {
        const ctx = await playing(12000);
        ctx.engine.selectTrack(c, all, [d]);
        await ctx.flush();
        ctx.engine.configure({ ...baseConfig, ...change });
        expect(ctx.snapshot().undo).toBeNull();
    }
    const ctx = await playing(12000);
    ctx.engine.selectTrack(other.tracks[0], other, []);
    await ctx.flush();
    ctx.engine.updateTracks(tracks => tracks.map(item => (item.id === 'b' ? { ...item, tempo: 99 } : item)));
    expect(ctx.snapshot().undo).toBeNull();
});

it('says so when the track cannot be brought back, and Try again brings it back where it was', async () => {
    const ctx = await playing(12000);
    ctx.engine.selectTrack(c, all, [d]);
    await ctx.advance(2000);
    ctx.player.fail('playUri', new Error('gone'));
    ctx.engine.undo();
    await ctx.advance(2000);
    expect(ctx.snapshot()).toMatchObject({ phase: 'error', error: { track: { id: 'a' } } });
    ctx.player.succeed('playUri');
    ctx.player.calls.length = 0;
    ctx.engine.retry();
    await ctx.advance(2000);
    expect(ctx.player.calls).toContain('seek 12000');
    expect(ctx.snapshot().currentTrack?.id).toBe('a');
});
