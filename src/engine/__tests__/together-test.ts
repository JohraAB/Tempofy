import { EngineConfig, PlaybackEngine } from '../engine';
import { baseConfig, setup, sourceOf, track } from '../testing/harness';
import { PlayingSpotify, numbers } from '../testing/spotify';

// Features that were made apart, together: a phone that was locked, soft
// transitions, new times, Undo, the signal, saved setups, dances and a pattern
// that is moved with a remote.

const MINUTE = 60000;
const many = Array.from({ length: 30 }, (_, index) => track(`t${index}`, 100 + index * 2));

const recorded = (spotify: PlayingSpotify, config: Partial<EngineConfig>) => {
    const log = { fades: [] as number[], signals: [] as number[], isDown: false };
    const engine = spotify.engine(many, { softTransitions: true, ...config }, {
        fader: {
            leadMs: 1000,
            lower: () => { log.fades.push(spotify.now); log.isDown = true; },
            raise: () => { log.isDown = false; },
        },
    });
    engine.setSignal(() => log.signals.push(spotify.now));
    return { engine, log };
};

/** Back after a long lock with the timer off: t3 is on, t0 on the screen, and Spotify has not answered yet. */
const unlocked = async (connectedAfter: number) => {
    const spotify = new PlayingSpotify();
    const { engine, log } = recorded(spotify, { timerMode: 'off' });
    engine.playInOrder(sourceOf(many), null);
    await spotify.run(50000);
    await spotify.lock(engine, 630000);
    expect(spotify.on).toBe('t3');
    expect(engine.getSnapshot().currentTrack?.id).toBe('t0');
    return { spotify, engine, log, since: spotify.now, open: spotify.unlock(engine, connectedAfter) };
};

describe('back from a locked phone, before Spotify has said what is on', () => {
    it.each([500, 3000, 7000])('a tap on a track offers no Undo to a track that ended long ago (after %s ms)', async (connectedAfter) => {
        const { spotify, engine, open } = await unlocked(connectedAfter);
        engine.selectTrack(many[20], sourceOf(many), many.slice(21));
        expect(engine.getSnapshot().undo).toBeNull();
        engine.undo();
        await open;
        await spotify.run(5000);
        expect(spotify).toMatchObject({ on: 't20', paused: false });
        expect(engine.getSnapshot()).toMatchObject({ phase: 'playing', currentTrack: { id: 't20' } });
    });

    it('once it is known, Undo goes back to the track that was really on', async () => {
        const { spotify, engine, open } = await unlocked(500);
        await open;
        await spotify.run(2000);
        const at = spotify.at();
        engine.selectTrack(many[20], sourceOf(many), many.slice(21));
        expect(engine.getSnapshot().undo?.track.id).toBe('t3');
        await spotify.run(3000);
        engine.undo();
        await spotify.run(5000);
        expect(spotify).toMatchObject({ on: 't3', paused: false });
        expect(Math.abs(spotify.at() - at)).toBeLessThan(6000);
    });

    it.each([500, 3000, 7000])('a timer with a new play time gives no fade and no signal until the part of the track that is on ends (after %s ms)', async (connectedAfter) => {
        const { spotify, engine, log, open } = await unlocked(connectedAfter);
        engine.configure({ ...baseConfig, softTransitions: true, timerMode: 'off', autoSkipTime: 20000 });
        engine.configure({ ...baseConfig, softTransitions: true, timerMode: 'rest', autoSkipTime: 20000 });
        engine.configure({ ...baseConfig, softTransitions: true, timerMode: 'rest', autoSkipTime: 15000 });
        await open;
        const known = spotify.now;
        await spotify.run(5000);
        expect(engine.getSnapshot()).toMatchObject({ phase: 'playing', currentTrack: { id: 't3' } });
        expect(spotify).toMatchObject({ on: 't3', paused: false });
        await spotify.run(12000);
        expect(log.signals[0]).toBeGreaterThan(known);
        expect(log.fades[0]).toBeGreaterThan(log.signals[0]);
        await spotify.run(10000);
        expect(log.isDown).toBe(false);
        expect(engine.getSnapshot().currentTrack?.id).toBe('t4');
    });
});

it('no fade and no signal comes while it catches up, and the sound never stays down, whatever is pressed', async () => {
    const changes: Partial<EngineConfig>[] = [
        { timerMode: 'off' }, { timerMode: 'skip' }, { timerMode: 'rest' }, { timerMode: 'rest', autoSkipTime: 20000 }, { autoSkipTime: 15000 },
        { timerMode: 'skip', autoSkipTime: 90000 }, { restPattern: [5000] }, { restPattern: [10000, 40000] }, { afterRest: 'sameTrack' },
        { softTransitions: false }, { softTransitions: true }, { windows: [{ min: 110, max: 130 }] }, { windows: null },
        { tempoMode: 'pattern' }, { tempoMode: 'single' }, { tempoPattern: [150, 110] }, { tempoPattern: [140, 100] },
    ];
    const faults: string[] = [];
    let caughtUp = 0;
    for (let seed = 1; seed <= 200; seed++) {
        const random = numbers(seed);
        const pick = <T>(items: readonly T[]): T => items[Math.floor(random() * items.length)];
        const spotify = new PlayingSpotify({ seed, waits: pick([0, 0, 6000]) });
        let config: EngineConfig = { ...baseConfig, softTransitions: true, timerMode: 'off', autoSkipTime: 60000, restPattern: [20000] };
        const created: { engine?: PlaybackEngine } = {};
        const isCatchingUp = () => (created.engine as unknown as { absence: { isBack: boolean } | null } | undefined)?.absence?.isBack ?? false;
        let downSince: number | null = null;
        const engine = spotify.engine(many, config, {
            fader: {
                leadMs: 1000,
                lower: () => {
                    downSince ??= spotify.now;
                    if (isCatchingUp()) faults.push(`${seed}: fade`);
                },
                raise: () => { downSince = null; },
            },
        });
        created.engine = engine;
        engine.setSignal(() => {
            if (isCatchingUp()) faults.push(`${seed}: signal`);
        });
        const presses = [
            () => {
                config = { ...config, ...pick(changes) };
                engine.configure(config, random() < 0.2 ? { tempo: pick([null, 110, 300]), source: sourceOf(many) } : undefined);
            },
            () => engine.setTempo(pick([null, 120, 300])),
            () => engine.next(),
            () => engine.previous(),
            () => engine.undo(),
            () => engine.togglePlayPause(),
            () => engine.skipRest(),
            () => engine.playInOrder(sourceOf(many), pick([null, 120])),
            () => engine.selectTrack(many[8], sourceOf(many), many.slice(9)),
        ];
        engine.playInOrder(sourceOf(many), null);
        for (let round = 0; round < 15; round++) {
            if (random() < 0.3) {
                await spotify.lock(engine, pick([2000, 30000, 12 * MINUTE]), pick([0, 5000]));
                if (downSince !== null) faults.push(`${seed}: down while locked`);
                const open = spotify.unlock(engine, pick([100, 1500, 3000]));
                if (isCatchingUp()) caughtUp++;
                if (random() < 0.7) pick(presses)();
                await open;
            } else {
                pick(presses)();
            }
            await spotify.run(pick([50, 400, 3000, 14500, 40000]));
        }
        engine.configure({ ...config, timerMode: 'off' });
        await spotify.run(40000);
        if (downSince !== null) faults.push(`${seed}: down at the end`);
    }
    expect(faults).toEqual([]);
    expect(caughtUp).toBeGreaterThan(100);
});

describe('Undo', () => {
    beforeEach(() => {
        jest.useFakeTimers();
        jest.setSystemTime(new Date('2026-12-24T10:00:00Z'));
    });
    afterEach(() => jest.useRealTimers());

    /** Something was playing, and t8 was tapped. */
    const tapped = async (config: Partial<EngineConfig> = {}) => {
        const ctx = setup({ config });
        ctx.engine.playInOrder(sourceOf(many), null);
        await ctx.flush();
        await ctx.advance(12000);
        ctx.engine.selectTrack(many[8], sourceOf(many), many.slice(9));
        await ctx.advance(1000);
        expect(ctx.snapshot().undo).not.toBeNull();
        return ctx;
    };

    it.each<[string, (engine: PlaybackEngine) => void]>([
        ['a setup with a tempo', engine => engine.configure(baseConfig, { tempo: 110, source: sourceOf(many) })],
        ['a setup with a tempo that no track has', engine => engine.configure(baseConfig, { tempo: 300, source: sourceOf(many) })],
        ['a dance', engine => engine.configure({ ...baseConfig, windows: [{ min: 110, max: 116 }] })],
        ['a setup with a dance', engine => engine.configure({ ...baseConfig, windows: [{ min: 110, max: 116 }] }, { tempo: null, source: sourceOf(many) })],
    ])('ends when %s is chosen: the queue from before is not brought back', async (_name, choose) => {
        const { engine, snapshot, advance, player } = await tapped();
        choose(engine);
        expect(snapshot().undo).toBeNull();
        const queue = snapshot().queue.map(({ id }) => id);
        player.calls.length = 0;
        engine.undo();
        await advance(1000);
        expect(player.calls.filter(call => /^(play|seek|pause)/.test(call))).toEqual([]);
        expect(snapshot().queue.map(({ id }) => id)).toEqual(queue);
    });

    it('ends when the remote moves the tempo pattern', async () => {
        const { engine, snapshot } = await tapped({ tempoMode: 'pattern', tempoPattern: [150, 110] });
        engine.configure({ ...baseConfig, tempoMode: 'pattern', tempoPattern: [145, 105] });
        expect(snapshot().undo).toBeNull();
    });

    it('stays when the same settings come once more, as after each choice', async () => {
        const windows = [{ min: 100, max: 116 }];
        const { engine, snapshot } = await tapped({ windows });
        engine.configure({ ...baseConfig, windows: windows.map(window => ({ ...window })) });
        expect(snapshot().undo?.track.id).toBe('t0');
    });
});
