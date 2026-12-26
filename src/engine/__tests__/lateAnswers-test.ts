import { ANSWER_GRACE_MS, DOUBT_MS, EngineConfig, PlaybackEngine } from '../engine';
import { setup, sourceOf, track } from '../testing/harness';
import { PlayingSpotify, numbers } from '../testing/spotify';

// On Android Spotify may do what it is told at once and only answer much later,
// or answer with a timeout. What it reports meanwhile tells that it is done.

const a = track('a');
const b = track('b');
const c = track('c');
const d = track('d');
const all = sourceOf([a, b, c, d]);

const timeout = () => Object.assign(new Error('Player.play: Timeout running com.spotify.play_spotify_uri'), { code: 'UNKNOWN' });
const lost = () => Object.assign(new Error('Player.play: connection to Spotify app was terminated'), { code: 'CONNECTION_LOST' });
const ANSWERS: [string, () => unknown][] = [['success', () => null], ['a timeout', timeout], ['a lost connection', lost]];

const unhandled = jest.fn();
beforeAll(() => { process.on('unhandledRejection', unhandled); });
afterAll(() => { process.off('unhandledRejection', unhandled); });
afterEach(() => { expect(unhandled).not.toHaveBeenCalled(); });

describe('what is heard when the answers come 20 s late', () => {
    const PARTS: Partial<EngineConfig> = { autoSkipTime: 20000, restPattern: [5000] };
    const start = (config: Partial<EngineConfig>, late: Record<string, number>, error: unknown, tracks = [a, b, c, d]) => {
        const spotify = new PlayingSpotify();
        Object.assign(spotify.answersLate, late);
        spotify.lateError = error;
        const engine = spotify.engine(tracks, { ...PARTS, ...config });
        engine.playInOrder(sourceOf(tracks), null);
        return { spotify, engine, phase: () => engine.getSnapshot().phase };
    };
    /** Each stretch of music: the track, where in it, and how long. */
    const stretches = (spotify: PlayingSpotify) => {
        spotify.listened();
        return spotify.heard.filter(({ from, to }) => to - from >= 1.5)
            .map(({ id, from, to }) => `${id} from ${Math.round(from)}: ${Math.round(to - from)} s`);
    };

    it.each(ANSWERS)('Auto-rest, then the next track, with %s', async (_name, error) => {
        const { spotify, engine, phase } = start({}, { play: 20000 }, error());

        await spotify.run(1500);
        // The track that was picked does not hang on "Starting".
        expect(phase()).toBe('playing');
        await spotify.run(20500);
        // The rest starts when the part is over, not 20 s after that.
        expect(phase()).toBe('resting');
        expect(spotify.paused).toBe(true);
        await spotify.run(5500);
        expect(phase()).toBe('playing');
        await spotify.run(49500);

        expect(stretches(spotify)).toEqual(['a from 0: 20 s', 'b from 15: 20 s', 'c from 15: 20 s']);
        expect(spotify.calls.filter(call => call.startsWith('play'))).toEqual(['play a', 'play b', 'play c', 'play d']);
        expect(engine.getSnapshot().error).toBeNull();
    });

    it.each(ANSWERS)('Auto-skip, with %s', async (_name, error) => {
        const { spotify } = start({ timerMode: 'skip' }, { play: 20000 }, error());

        await spotify.run(64500);

        expect(stretches(spotify)).toEqual(['a from 0: 20 s', 'b from 15: 20 s', 'c from 15: 20 s']);
    });

    it.each(ANSWERS)('a list of one track, with %s', async (_name, error) => {
        const { spotify } = start({}, { play: 20000 }, error(), [a]);

        await spotify.run(75500);

        expect(stretches(spotify)).toEqual(['a from 0: 20 s', 'a from 15: 20 s', 'a from 15: 20 s']);
        expect(spotify.calls.filter(call => call.startsWith('play'))).toHaveLength(4);
    });

    it('when every call is answered late, also what is asked', async () => {
        for (const introSkipTime of [15000, 0]) {
            const { spotify, engine } = start({ introSkipTime }, {
                play: 20000, pause: 20000, seek: 20000, resume: 20000, state: 20000, queue: 20000,
            }, timeout());

            await spotify.run(80000);

            const at = introSkipTime / 1000;
            expect(stretches(spotify)).toEqual(['a from 0: 20 s', `b from ${at}: 20 s`, `c from ${at}: 20 s`]);
            expect(engine.getSnapshot().error).toBeNull();
        }
    });

    describe('and Spotify stops reporting', () => {
        /** How long each track was heard from its beginning, before it was moved past its intro. */
        const beginnings = (spotify: PlayingSpotify) => {
            spotify.listened();
            return spotify.heard.filter(({ from }) => from === 0).slice(1).map(({ from, to }) => to - from);
        };

        // As a tester heard it: the first change was right, and at every one
        // after that the next track played for 20 s before the rest.
        it.each(ANSWERS)('the rest starts on time at every change, with %s', async (_name, error) => {
            const { spotify, engine, phase } = start({}, { play: 20000 }, error());
            await spotify.run(27000);
            expect(phase()).toBe('playing');
            spotify.losing = Infinity;

            await spotify.run(80000);

            expect(stretches(spotify).filter(text => !text.includes('from 0'))).toEqual(['b from 15: 20 s', 'c from 15: 20 s', 'd from 15: 20 s']);
            expect(Math.max(...beginnings(spotify))).toBeLessThan(2.5);
            expect(engine.getSnapshot().error).toBeNull();
        });

        it('also when it does not say what it is doing', async () => {
            const { spotify, phase } = start({}, {}, null);
            await spotify.run(27000);
            spotify.losing = Infinity;
            Object.assign(spotify.answersLate, { play: 20000, state: 20000 });

            // The part of b is over about 20 s after its start at 25.
            await spotify.run(24000);

            expect(phase()).toBe('resting');
            expect(spotify.on).toBe('c');
            expect(spotify.paused).toBe(true);
            expect(Math.max(...beginnings(spotify))).toBeLessThan(2.5);
        });
    });

    it('a track that takes long to start does not play into the rest', async () => {
        for (const works of [1500, 3000, 4500]) {
            for (const state of [0, 20000]) {
                const { spotify, phase } = start({ restPattern: [15000] }, {}, null);
                await spotify.run(15000);
                spotify.worksLate.play = works;
                Object.assign(spotify.answersLate, { play: 20000, state });

                await spotify.run(5000 + works + 4000);

                expect([works, state, phase(), spotify.on, spotify.paused]).toEqual([works, state, 'resting', 'b', true]);
                expect(spotify.at()).toBe(15000);
            }
        }
    });

    it('with the timer off', async () => {
        const { spotify, engine, phase } = start({ timerMode: 'off' }, { play: 20000 }, timeout());

        await spotify.run(1500);
        expect(phase()).toBe('playing');
        await spotify.run(100000);
        expect(phase()).toBe('playing');
        expect(spotify.calls.filter(call => call.startsWith('play'))).toEqual(['play a']);
        expect(engine.getSnapshot().error).toBeNull();
    });

    it('with the timer off, after an old track was skipped', async () => {
        const { spotify, engine, phase } = start({ timerMode: 'off' }, {}, null);
        await spotify.run(185000);
        expect(spotify.queued).toHaveLength(1);
        Object.assign(spotify.answersLate, { play: 20000, skip: 20000 });

        engine.selectTrack(d, all, []);
        await spotify.run(3000);

        expect(phase()).toBe('playing');
        expect(spotify.on).toBe('d');
        await spotify.run(40000);
        expect(phase()).toBe('playing');
        expect(spotify.listened().at(-1)).toMatch(/^d 0-/);
        expect(spotify.calls.filter(call => call.startsWith('play'))).toEqual(['play a', 'play d']);
    });

    it('undo brings back the track where it was', async () => {
        const { spotify, engine, phase } = start({}, { play: 20000 }, timeout());
        await spotify.run(10000);
        engine.selectTrack(d, all, []);
        await spotify.run(3000);

        engine.undo();
        await spotify.run(3000);

        expect(phase()).toBe('playing');
        expect(spotify.on).toBe('a');
        await spotify.run(30000);
        const back = spotify.heard.filter(({ id, from }) => id === 'a' && from > 5)[0];
        expect(Math.abs(back.to - 20)).toBeLessThan(1);
        expect(engine.getSnapshot().error).toBeNull();
    });

    it('a new choice goes ahead, and the old answer changes nothing', async () => {
        for (const [, error] of ANSWERS) {
            const { spotify, engine } = start({}, { play: 20000 }, error());
            await spotify.run(2000);
            engine.selectTrack(b, all, [c]);
            await spotify.run(100);
            engine.selectTrack(c, all, [d]);
            await spotify.run(2000);
            expect(engine.getSnapshot()).toMatchObject({ phase: 'playing', currentTrack: c });
            await spotify.run(17000);
            expect(engine.getSnapshot()).toMatchObject({ phase: 'playing', currentTrack: c });
            expect(spotify.on).toBe('c');
            expect(spotify.calls.filter(call => call.startsWith('play'))).toEqual(['play a', 'play b', 'play c']);
        }
    });

    it('a pause by hand is a pause at once, and stays one', async () => {
        const { spotify, engine, phase } = start({}, { play: 20000, pause: 20000 }, lost());
        await spotify.run(5000);
        engine.pause();
        await spotify.run(1000);
        expect(phase()).toBe('paused');
        await spotify.run(60000);
        expect(phase()).toBe('paused');
        expect(spotify.paused).toBe(true);
    });

    it('a track that cannot be played still ends in the error', async () => {
        const { spotify, engine, phase } = start({}, { play: 20000 }, null);
        await spotify.run(18000);
        spotify.failing.play = 1;
        await spotify.run(15000);
        expect(phase()).toBe('introSkip');
        await spotify.run(9000);
        expect(phase()).toBe('error');
        expect(engine.getSnapshot().error).toMatchObject({ track: b });
    });
});

describe('whatever is pressed while answers are late, the engine and Spotify agree in the end', () => {
    const PRESSES: ((engine: PlaybackEngine) => void)[] = [
        engine => engine.next(),
        engine => engine.previous(),
        engine => engine.togglePlayPause(),
        engine => engine.skipRest(),
        engine => engine.extendRest(5000),
        engine => engine.undo(),
        engine => engine.selectTrack(c, all, [d]),
        engine => engine.playShuffled(all, null),
    ];
    const SEEDS = Number(process.env.SEEDS ?? 60);

    it.each([
        ['rest', 'nextTrack'], ['rest', 'sameTrack'], ['skip', 'nextTrack'],
    ] as const)('timer %s, then %s', async (timerMode, afterRest) => {
        for (let seed = 1; seed <= SEEDS; seed++) {
            const random = numbers(seed);
            const spotify = new PlayingSpotify({ seed });
            const engine = spotify.engine([a, b, c, d], { timerMode, afterRest, autoSkipTime: 20000 });
            engine.playInOrder(all, null);
            const log: string[] = [];
            for (let step = 0; step < 15; step++) {
                const kinds = ['play', 'pause', 'resume', 'seek', 'queue'].filter(() => random() < 0.4);
                Object.keys(spotify.answersLate).forEach((kind) => { spotify.answersLate[kind] = 0; });
                kinds.forEach((kind) => { spotify.answersLate[kind] = 20000; });
                spotify.lateError = [null, timeout(), lost()][Math.floor(random() * 3)];
                const press = Math.floor(random() * PRESSES.length);
                PRESSES[press](engine);
                await spotify.run(random() < 0.6 ? random() * 1500 : random() * 25000);
                log.push(`${press} late ${kinds.join('+')}`);
            }
            // Until nothing is just being changed.
            let left = 0;
            for (let wait = 0; wait < 20 && left < 1000; wait++) {
                await spotify.run(2000);
                const { phase, countdown, rest } = engine.getSnapshot();
                const endsAt = phase === 'resting' ? rest?.endsAt : countdown.endsAt;
                left = phase === 'introSkip' || phase === 'starting' ? 0 : endsAt ? endsAt - spotify.now : Infinity;
            }
            // A rest begins just before its pause has arrived.
            await spotify.run(500);
            const { phase, currentTrack } = engine.getSnapshot();
            const state = `seed ${seed}: ${phase} ${currentTrack?.id}, Spotify ${spotify.paused ? 'paused' : 'plays'} ${spotify.on}`;
            const agrees = phase === 'playing' ? !spotify.paused && spotify.on === currentTrack?.id
                : (phase === 'resting' || phase === 'paused') && spotify.paused;
            if (!agrees) {
                throw new Error(`${state}\n${log.join('\n')}\n${spotify.calls.slice(-14).join(', ')}`);
            }
        }
    });
});

describe('which report counts as the start of the track', () => {
    beforeEach(() => {
        jest.useFakeTimers();
        jest.setSystemTime(new Date('2026-12-25T10:00:00Z'));
    });
    afterEach(() => jest.useRealTimers());

    /** Track a is on, `ms` into it, and Spotify has said so. */
    const playing = async (ms = 12000) => {
        const ctx = setup();
        ctx.engine.selectTrack(a, all, [b, c, d]);
        await ctx.flush();
        ctx.report();
        await ctx.advance(ms);
        ctx.report({ position: ms });
        return ctx;
    };
    const GRACE = ANSWER_GRACE_MS + 50;

    it('one of the track, playing: the engine goes on without the answer, and the part counts from when the music started', async () => {
        const { engine, player, advance, report, snapshot } = await playing();
        const answer = player.answerLate('playUri');
        engine.selectTrack(c, all, [d]);
        await advance(2000);
        expect(snapshot().phase).toBe('starting');
        const startedAt = Date.now() - 100;

        report({ position: 100 });
        await advance(GRACE);

        expect(snapshot()).toMatchObject({ phase: 'playing', currentTrack: c });
        expect(snapshot().countdown.endsAt).toBe(startedAt + 30000);

        await advance(10000);
        const calls = [...player.calls];
        answer(timeout());
        await advance(1000);
        expect(snapshot()).toMatchObject({ phase: 'playing', currentTrack: c, error: null });
        expect(player.calls).toEqual(calls);
    });

    it('waits a moment for the answer first, so that nothing changes when it comes quickly', async () => {
        const { engine, player, advance, flush, report, snapshot } = await playing();
        const answer = player.answerLate('playUri');
        engine.next();
        await flush();
        report();
        await advance(ANSWER_GRACE_MS - 1);
        expect(player.calls.at(-1)).toBe('play b');
        answer();
        await flush();
        expect(player.calls.at(-1)).toBe('pause');
        expect(snapshot().phase).toBe('introSkip');
    });

    it('an error that follows right after the report is still an error', async () => {
        const { engine, player, advance, flush, report, snapshot } = await playing();
        const answer = player.answerLate('playUri');
        engine.next();
        await flush();
        report();
        await advance(ANSWER_GRACE_MS - 1);
        answer(new Error('Premium required'));
        await flush();
        expect(snapshot().phase).toBe('error');
    });

    it('not one that is paused, or of another track', async () => {
        const { engine, player, advance, flush, report, reportLate, snapshot } = await playing();
        const answer = player.answerLate('playUri');
        engine.next();
        await flush();
        reportLate({ uri: a.uri, position: 12000 });
        reportLate({ uri: d.uri, position: 0 });
        reportLate({ isPaused: true });
        await advance(5000);
        expect(snapshot().phase).toBe('introSkip');
        expect(player.calls.at(-1)).toBe('play b');

        // Loaded at last.
        report({ position: 0 });
        await advance(GRACE);
        expect(player.calls).toContain('pause');
        answer();
    });

    it('not one from before the same track was played again', async () => {
        const { engine, player, advance, flush, report, reportLate, snapshot } = await playing();
        const answer = player.answerLate('playUri');
        engine.selectTrack(a, all, [b]);
        await flush();
        reportLate({ position: 12000 });
        await advance(5000);
        expect(snapshot().phase).toBe('starting');

        report({ position: 0 });
        await advance(GRACE);
        expect(snapshot().phase).toBe('playing');
        answer();
    });

    it('the same track again right after its start: in doubt the answer decides, but not for long', async () => {
        const { engine, player, advance, flush, reportLate, snapshot } = await playing(1000);
        const answer = player.answerLate('playUri');
        engine.selectTrack(a, all, [b]);
        await flush();
        reportLate({ position: 1000 });
        await advance(DOUBT_MS - 1);
        expect(snapshot().phase).toBe('starting');
        await advance(1);
        expect(snapshot().phase).toBe('playing');
        answer(timeout());
        await flush();
        expect(snapshot()).toMatchObject({ phase: 'playing', error: null });
    });

    it('a track that was paused near its start and is played from the beginning', async () => {
        const { engine, player, advance, flush, report, snapshot } = await playing(1000);
        engine.pause();
        await flush();
        report();
        player.answerLate('playUri');
        engine.selectTrack(a, all, [b]);
        await flush();
        report();
        await advance(GRACE);
        expect(snapshot().phase).toBe('playing');
    });

    it('not the late report of an earlier start of it, after Next and Previous in a row', async () => {
        const { engine, player, advance, flush, settleCue, report, reportLate } = await playing();
        engine.next();
        await flush();
        await settleCue();
        // Not reported yet: b. Then on to c, and back to b.
        engine.next();
        await flush();
        await settleCue();
        const answer = player.answerLate('playUri');
        engine.previous();
        await flush();
        expect(player.calls.at(-1)).toBe('play b');

        reportLate({ uri: b.uri, position: 0 });
        await advance(1000);
        expect(player.calls.at(-1)).toBe('play b');

        reportLate({ uri: c.uri, position: 0 });
        report({ position: 0 });
        await advance(GRACE);
        expect(player.calls.at(-1)).not.toBe('play b');
        answer();
    });

    it('a report during the wait for the cancelled play lets the new command go ahead', async () => {
        const { engine, player, advance, flush, report } = await playing();
        player.answerLate('playUri');
        engine.next();
        await flush();
        engine.selectTrack(d, all, []);
        await advance(1000);
        expect(player.calls.at(-1)).toBe('play b');
        report();
        await advance(GRACE);
        expect(player.calls.at(-1)).toBe('play d');
    });

    it('tells the player that a play is not wanted once it was seen to be done, or was cancelled', async () => {
        for (const isSeen of [true, false]) {
            const { engine, player, advance, flush, report } = await playing();
            const answer = player.answerLate('playUri');
            let isWanted: (() => boolean) | undefined;
            const { playUri } = player.controls;
            player.controls.playUri = (uri, wanted) => {
                isWanted = wanted;
                return playUri(uri, wanted);
            };
            engine.next();
            await flush();
            expect(isWanted?.()).toBe(true);
            if (isSeen) {
                report();
                await advance(GRACE);
            } else {
                engine.reset();
            }
            expect(isWanted?.()).toBe(false);
            answer();
        }
    });
});
