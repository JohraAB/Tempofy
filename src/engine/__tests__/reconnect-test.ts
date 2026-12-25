import { setup, track } from '../testing/harness';

// The user asks for the connection back while no track is waiting to be tried
// again. Waking Spotify starts its music.

const a = track('a');
const b = track('b');
const source = { id: 'p', name: 'List', tracks: [a, b] };

beforeEach(() => {
    jest.useFakeTimers();
    jest.spyOn(console, 'log').mockImplementation(() => {});
});
afterEach(() => {
    jest.useRealTimers();
    jest.restoreAllMocks();
});

const inRest = async () => {
    const context = setup({ config: { timerMode: 'rest', afterRest: 'sameTrack', restPattern: [20000], autoSkipTime: 30000 } });
    context.engine.selectTrack(a, source, [b]);
    await context.advance(31000);
    expect(context.engine.getSnapshot().phase).toBe('resting');
    /** Spotify is opened, which takes `ms`, and plays. */
    const wake = (ms: number) => () => new Promise<'woken'>((resolve) => {
        setTimeout(() => {
            context.report({ isPaused: false });
            resolve('woken');
        }, ms);
    });
    return { ...context, wake };
};

it('goes on with the rest, in silence, and ends it on time', async () => {
    const { engine, player, advance, wake } = await inRest();
    const endsAt = engine.getSnapshot().rest?.endsAt;
    engine.reconnect(wake(3000));
    await advance(3500);
    expect(engine.getSnapshot().phase).toBe('resting');
    expect(engine.getSnapshot().rest?.endsAt).toBe(endsAt);
    expect(player.state.isPaused).toBe(true);
    await advance(17000);
    expect(engine.getSnapshot().phase).toBe('playing');
    expect(player.state.isPaused).toBe(false);
});

it('goes on with the music when the rest ended meanwhile', async () => {
    const { engine, player, advance, wake } = await inRest();
    engine.reconnect(wake(25000));
    await advance(26000);
    expect(engine.getSnapshot().phase).toBe('playing');
    expect(player.state.isPaused).toBe(false);
});

it('goes on with the rest when Spotify cannot be reached', async () => {
    const { engine, player, advance } = await inRest();
    const pauses = player.callsOf('pause').length;
    engine.reconnect(async () => 'failed');
    await advance(1000);
    expect(engine.getSnapshot().phase).toBe('resting');
    expect(player.callsOf('pause')).toHaveLength(pauses);
});

it('leaves the music on when it was on', async () => {
    const { engine, player, advance } = setup();
    engine.selectTrack(a, source, [b]);
    await advance(5000);
    const pauses = player.callsOf('pause').length;
    await engine.reconnect(async () => 'woken');
    await advance(100);
    expect(engine.getSnapshot().phase).toBe('playing');
    expect(player.callsOf('pause')).toHaveLength(pauses);
});

it('lets a press on play win', async () => {
    const { engine, player, advance, report } = setup();
    engine.selectTrack(a, source, [b]);
    await advance(5000);
    engine.pause();
    await advance(100);
    engine.reconnect(() => new Promise((resolve) => {
        setTimeout(() => {
            report({ isPaused: false });
            resolve('woken');
        }, 2000);
    }));
    await advance(500);
    engine.resume();
    await advance(3000);
    expect(engine.getSnapshot().phase).toBe('playing');
    expect(player.state.isPaused).toBe(false);
});
