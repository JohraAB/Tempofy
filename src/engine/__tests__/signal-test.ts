import { baseConfig, setup, sourceOf, track } from '../testing/harness';

const all = sourceOf(['a', 'b', 'c', 'd'].map(id => track(id)));

const playing = async (options: Parameters<typeof setup>[0] = {}) => {
    const ctx = setup(options);
    ctx.engine.playInOrder(all, null);
    await ctx.flush();
    const start = Date.now();
    /** The signals so far, in ms after the start. */
    return { ...ctx, signals: () => ctx.player.signals.map(at => at - start) };
};

beforeEach(() => {
    jest.useFakeTimers();
    jest.setSystemTime(new Date('2026-12-24T10:00:00Z'));
});
afterEach(() => jest.useRealTimers());

it.each([['nextTrack', 'atRestStart'], ['nextTrack', 'afterRest'], ['sameTrack', 'atRestStart']] as const)(
    'comes once, 5 s before a rest starts and 5 s before it ends (%s, %s)',
    async (afterRest, cueNextTrack) => {
        const { advance, signals, snapshot } = await playing({ config: { afterRest, restPattern: [20000] }, options: { cueNextTrack }, leadMs: 1200 });
        await advance(24999);
        expect(signals()).toEqual([]);
        await advance(1);
        expect(signals()).toEqual([25000]);
        await advance(6000);
        expect(snapshot().phase).toBe('resting');
        const restEnds = snapshot().rest!.endsAt;
        await advance(20000);
        expect(snapshot().phase).toBe('playing');
        expect(signals()).toHaveLength(2);
        expect(signals()[1]).toBe(restEnds - 5000 - (Date.now() - 51000));
    },
);

it('comes once before each track with Auto-skip', async () => {
    const { advance, signals } = await playing({ config: { timerMode: 'skip' } });
    await advance(62000);
    expect(signals()).toHaveLength(2);
    expect(signals()[0]).toBe(25000);
});

it('does not come with the timer off, not at the end of a track either', async () => {
    const { advance, signals } = await playing({ config: { timerMode: 'off' } });
    await advance(200000);
    expect(signals()).toEqual([]);
});

it('comes at once when a new time leaves exactly five seconds, and not again for the same change', async () => {
    const { advance, engine, signals } = await playing();
    await advance(20000);
    engine.configure({ ...baseConfig, autoSkipTime: 15000 });
    expect(signals()).toEqual([20000]);
    engine.configure({ ...baseConfig, autoSkipTime: 10000 });
    await advance(4900);
    expect(signals()).toEqual([20000]);
});

it('comes again when the change is put off after the signal', async () => {
    const { advance, engine, signals } = await playing({ config: { restPattern: [20000] } });
    await advance(26000);
    engine.configure({ ...baseConfig, restPattern: [20000], autoSkipTime: 40000 });
    await advance(9000);
    expect(signals()).toEqual([25000, 35000]);
    // The rest from 40 s on, made longer in its last seconds.
    await advance(5100 + 17000);
    expect(signals()).toHaveLength(3);
    engine.extendRest(15000);
    await advance(14000);
    expect(signals()).toHaveLength(4);
});

it('does not come twice around a pause, and not while the music is paused', async () => {
    const { advance, engine, signals } = await playing();
    await advance(24000);
    engine.pause();
    await advance(10000);
    expect(signals()).toEqual([]);
    engine.resume();
    await advance(1500);
    expect(signals()).toEqual([35000]);
    engine.pause();
    await advance(3000);
    engine.resume();
    await advance(2000);
    expect(signals()).toEqual([35000]);
});

it('comes for a rest of five seconds too', async () => {
    const { advance, signals } = await playing({ config: { restPattern: [5000] } });
    await advance(33000);
    expect(signals()).toHaveLength(2);
});

it('is left out when it would come too late to be of use, and while the app is not on the screen', async () => {
    const late = await playing();
    await late.advance(20000);
    late.engine.leave();
    await late.advance(8000);
    expect(late.signals()).toEqual([]);
    // Back with two seconds left.
    late.engine.sync();
    await late.advance(1000);
    expect(late.signals()).toEqual([]);
});
