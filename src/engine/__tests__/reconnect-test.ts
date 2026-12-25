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

describe('in a pattern with tags', () => {
    const slow = track('s', 90);
    const warm = track('w', 120);
    const warm2 = track('x', 120);
    const list = { id: 'p', name: 'List', tracks: [slow, warm, warm2] };
    const inPattern = () => setup({ config: {
        timerMode: 'off',
        tempoMode: 'pattern',
        patternSteps: [{ tempo: 90, tag: null, count: 1 }, { tempo: null, tag: 'warm', count: 2 }],
        trackTags: { w: ['warm'], x: ['warm'] },
    } });
    const place = ({ engine }: ReturnType<typeof setup>) => {
        const { index, turn, turns } = engine.getSnapshot().tempo.place ?? {};
        return { uri: engine.getSnapshot().currentTrack?.uri, index, turn, turns };
    };

    it('tries the track again at its own place', async () => {
        const context = inPattern();
        const { engine, player, advance } = context;
        engine.playInOrder(list, null);
        await advance(5000);
        const promised = engine.getSnapshot().nextTrack?.uri;
        const lost = Object.assign(new Error('gone'), { code: 'CONNECTION_FAILED' });
        player.fail('playUri', lost);
        player.fail('skipToNext', lost);
        engine.next();
        await advance(20000);
        expect(engine.getSnapshot().error?.connection).toBe(true);
        player.succeed('playUri');
        player.succeed('skipToNext');
        engine.retry();
        await advance(5000);
        expect(engine.getSnapshot().phase).toBe('playing');
        expect(place(context)).toEqual({ uri: promised, index: 1, turn: 1, turns: 2 });
    });

    it('stays paused at its place when Spotify is woken', async () => {
        const context = inPattern();
        const { engine, player, advance, report } = context;
        engine.playInOrder(list, null);
        await advance(5000);
        engine.next();
        await advance(5000);
        engine.pause();
        await advance(100);
        const before = place(context);
        const next = engine.getSnapshot().nextTrack?.uri;
        expect(before).toMatchObject({ index: 1, turn: 1, turns: 2 });
        engine.reconnect(() => new Promise((resolve) => {
            setTimeout(() => {
                report({ isPaused: false });
                resolve('woken');
            }, 2000);
        }));
        await advance(3000);
        expect(engine.getSnapshot().phase).toBe('paused');
        expect(player.state.isPaused).toBe(true);
        expect(place(context)).toEqual(before);
        expect(engine.getSnapshot().nextTrack?.uri).toBe(next);
    });
});
