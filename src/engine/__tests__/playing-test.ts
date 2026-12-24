import { EngineConfig, PlaybackEngine } from '../engine';
import { baseConfig, sourceOf, track } from '../testing/harness';
import { PlayingSpotify, numbers } from '../testing/spotify';

// The engine with a Spotify that plays (../testing/spotify): what is heard over
// minutes and hours, with a phone that is locked and opened again.

const MINUTE = 60000;
const five = ['a', 'b', 'c', 'd', 'e'].map(id => track(id));
const many = Array.from({ length: 30 }, (_, index) => track(`t${index}`, index % 2 ? 150 : 110));
const names = (heard: string[]) => heard.map(line => line.split(' ')[0]).join(' ');

/** Plays with the timer off, is locked for a minute and opened again: fourteen tracks wait in Spotify's queue. */
const opened = async (spotify: PlayingSpotify, engine: PlaybackEngine, tracks = many) => {
    engine.playInOrder(sourceOf(tracks), null);
    await spotify.run(50000);
    await spotify.lock(engine, MINUTE);
    await spotify.unlock(engine);
    await spotify.run(2000);
};

describe('with the timer off', () => {
    it('plays the whole list, round and round, with the phone locked', async () => {
        const spotify = new PlayingSpotify();
        const engine = spotify.engine(five, { timerMode: 'off' });
        engine.playInOrder(sourceOf(five), null);
        await spotify.run(50000);
        await spotify.lock(engine, 30 * MINUTE);
        await spotify.unlock(engine);
        await spotify.run(10 * MINUTE);
        const heard = spotify.listened();
        expect(names(heard)).toBe('a b c d e a b c d e a b c');
        expect(heard.slice(0, -1).every(line => line.endsWith(' 0-200'))).toBe(true);
        expect(engine.getSnapshot()).toMatchObject({ phase: 'playing', currentTrack: { id: 'c' } });
        expect(spotify.calls.filter(call => call.startsWith('play'))).toEqual(['play a']);
    });

    it.each([1, 2, 3, 4, 5, 6, 7, 8])('plays the right track, and all of it, after old ones were skipped (%s)', async (seed) => {
        for (const act of ['tempo', 'pick', 'shuffle']) {
            const spotify = new PlayingSpotify({ seed, reportDelay: 300 });
            const engine = spotify.engine(many, { timerMode: 'off' });
            await opened(spotify, engine);
            if (act === 'shuffle') {
                engine.playShuffled(sourceOf(many), null);
            } else {
                engine.setTempo(150);
                if (act === 'pick') {
                    engine.selectTrack(many[5], sourceOf(many), [many[7], many[9]], 150);
                }
            }
            const { targetTrack, nextTrack } = engine.getSnapshot();
            const expected = act === 'tempo' ? nextTrack : targetTrack;
            await spotify.run(5 * MINUTE);
            // The engine changes track itself, a second early, when old ones wait.
            expect(spotify.listened()[1]).toMatch(new RegExp(`^${expected?.id} 0-(199|200)$`));
            expect(engine.getSnapshot().currentTrack?.id).toBe(spotify.on);
        }
    });

    it('asks once when the report of the only track starting again is lost', async () => {
        const only = [track('only')];
        const spotify = new PlayingSpotify();
        const engine = spotify.engine(only, { timerMode: 'off' });
        engine.playInOrder(sourceOf(only), null);
        await spotify.run(190000);
        spotify.losing = 1;
        await spotify.run(5 * MINUTE);
        expect(spotify.calls.filter(call => call.startsWith('queue')).length).toBeLessThanOrEqual(3);
        expect(spotify.calls.length).toBeLessThan(10);
        expect(spotify.queued.length).toBeLessThanOrEqual(1);
    });

    it.each([-1500, -1000, -500, 100, 1000])('leaves the music alone when it is opened %s ms from a change', async (from) => {
        for (const connectedAfter of [300, 1000, 3000]) {
            const spotify = new PlayingSpotify();
            const engine = spotify.engine(five, { timerMode: 'off' });
            engine.playInOrder(sourceOf(five), null);
            await spotify.run(50000);
            await spotify.lock(engine, 10 * MINUTE - 55000 + 110 + from);
            await spotify.unlock(engine, connectedAfter);
            await spotify.run(30000);
            expect(names(spotify.listened())).toBe('a b c d');
            expect(spotify.calls.some(call => call.startsWith('seek'))).toBe(false);
            expect(engine.getSnapshot()).toMatchObject({ phase: 'playing', currentTrack: { id: 'd' } });
        }
    });

    it.each([5, 12])('is filled up again when the phone is locked a second time, with a list of %s tracks', async (count) => {
        const spotify = new PlayingSpotify();
        const engine = spotify.engine(many, { timerMode: 'off' });
        engine.playInOrder(sourceOf(many.slice(0, count)), null);
        await spotify.run(50000);
        for (let time = 0; time < 2; time++) {
            await spotify.lock(engine, 42 * MINUTE);
            expect(spotify.paused).toBe(false);
            await spotify.unlock(engine, 800);
            await spotify.run(20000);
        }
        expect(spotify.listened().slice(0, -1).every(line => line.endsWith(' 0-200'))).toBe(true);
    });

    it('leaves the music alone when the connection takes a minute to come back', async () => {
        const spotify = new PlayingSpotify();
        const engine = spotify.engine(five, { timerMode: 'off' });
        engine.playInOrder(sourceOf(five), null);
        await spotify.run(50000);
        await spotify.lock(engine, 5 * MINUTE);
        await spotify.unlock(engine, 60000);
        expect(engine.getSnapshot()).toMatchObject({ phase: 'playing', currentTrack: { id: spotify.on } });
        expect(spotify.calls.filter(call => call.startsWith('play'))).toEqual(['play a']);
        expect(spotify.calls.length).toBeLessThan(40);
    });

    describe.each([0, 6000, 60000])('and something is pressed before Spotify has said where it is (calls wait %s ms)', (waits) => {
        describe.each([100, 1500, 3000, 7000])('after %s ms', (connectedAfter) => {
            /** t3 is on, and t0 on the screen. */
            const locked = async () => {
                const spotify = new PlayingSpotify({ waits });
                const engine = spotify.engine(many, { timerMode: 'off' });
                engine.playInOrder(sourceOf(many), null);
                await spotify.run(50000);
                await spotify.lock(engine, 630000);
                expect(spotify.on).toBe('t3');
                expect(engine.getSnapshot().currentTrack?.id).toBe('t0');
                return { spotify, engine, opened: spotify.unlock(engine, connectedAfter) };
            };

            it.each([[110, 't4', 't6'], [150, 't5', 't7'], [null, 't4', 't5']])('another tempo (%s) counts from the track that is on', async (tempo, next, after) => {
                const { spotify, engine, opened: open } = await locked();
                engine.setTempo(tempo);
                await open;
                await spotify.run(20000);
                expect(spotify.listened()[3]).toMatch(/^t3 0-1\d\d$/);
                expect(engine.getSnapshot()).toMatchObject({ phase: 'playing', currentTrack: { id: 't3' }, nextTrack: { id: next } });
                await spotify.run(5 * MINUTE);
                expect(names(spotify.listened(2)).split(' ').slice(3, 6)).toEqual(['t3', next, after]);
            });

            it.each(['skip', 'rest'] as const)('a timer (%s) that is switched on gives that track a whole part', async (timerMode) => {
                const { spotify, engine, opened: open } = await locked();
                engine.configure({ ...baseConfig, timerMode });
                await open;
                await spotify.run(20000);
                expect(engine.getSnapshot()).toMatchObject({ phase: 'playing', currentTrack: { id: 't3' } });
                expect(spotify.on).toBe('t3');
                await spotify.run(20000);
                expect(names(spotify.listened(2)).split(' ').slice(3)).toEqual(['t3', 't4']);
            });

            it('Next goes on from that track', async () => {
                const { spotify, engine, opened: open } = await locked();
                engine.next();
                await open;
                await spotify.run(10000);
                // When it takes longer than Spotify is waited for, it goes by what the screen shows.
                const expected = connectedAfter > 5000 && !waits ? 't1' : 't4';
                expect(spotify.on).toBe(expected);
                expect(engine.getSnapshot()).toMatchObject({ phase: 'playing', currentTrack: { id: expected } });
            });

            it('Pause and Play are for that track', async () => {
                const { spotify, engine, opened: open } = await locked();
                engine.togglePlayPause();
                await open;
                await spotify.run(5000);
                if (!spotify.paused) {
                    // It could not be reached.
                    engine.togglePlayPause();
                    await spotify.run(2000);
                }
                expect(engine.getSnapshot()).toMatchObject({ phase: 'paused', currentTrack: { id: 't3' } });
                engine.togglePlayPause();
                await spotify.run(3000);
                expect(engine.getSnapshot()).toMatchObject({ phase: 'playing', currentTrack: { id: 't3' } });
                expect(spotify).toMatchObject({ on: 't3', paused: false });
                expect(spotify.calls.filter(call => call.startsWith('play'))).toEqual(['play t0']);
            });

            it('a track that is picked is played, and nothing old after it', async () => {
                const { spotify, engine, opened: open } = await locked();
                engine.selectTrack(many[20], sourceOf(many), many.slice(21));
                await open;
                await spotify.run(10000);
                expect(spotify.on).toBe('t20');
                await spotify.lock(engine, 8 * MINUTE);
                expect(names(spotify.listened(3)).split(' ').slice(4)).toEqual(['t20', 't21', 't22']);
            });
        });
    });

    describe('paused, and Spotify asleep when the app is opened', () => {
        const asleep = async (spotify: PlayingSpotify, list: typeof many, minutes: number) => {
            const engine = spotify.engine(many, { timerMode: 'off' });
            engine.playInOrder(sourceOf(list), null);
            await spotify.run(50000);
            engine.togglePlayPause();
            await spotify.run(2000);
            await spotify.lock(engine, minutes * MINUTE);
            spotify.unlockAsleep(engine);
            return engine;
        };

        it('Next wakes it at once', async () => {
            const spotify = new PlayingSpotify();
            const engine = await asleep(spotify, many, 5);
            await spotify.run(300);
            engine.next();
            await spotify.run(3000);
            expect(spotify).toMatchObject({ on: 't1', paused: false });
        });

        it.each([[1, 2], [3, 6], [5, 10], [8, 20]])('the pause does not count as time played (%s tracks, %s minutes)', async (count, minutes) => {
            const spotify = new PlayingSpotify();
            const engine = await asleep(spotify, many.slice(0, count), minutes);
            await spotify.run(500);
            engine.togglePlayPause();
            await spotify.run(12000);
            engine.playInOrder(sourceOf(many.slice(20), 'other'), null);
            await spotify.run(30000);
            await spotify.lock(engine, 12 * MINUTE);
            expect(names(spotify.listened(2))).toBe('t0 t20 t21 t22 t23');
        });
    });

    it.each(['pick', 'previous', 'pause', 'lock'])('Next before Spotify has answered does not come back later, when followed by: %s', async (then) => {
        const spotify = new PlayingSpotify();
        const engine = spotify.engine(many, { timerMode: 'off' });
        engine.playInOrder(sourceOf(many), null);
        await spotify.run(210000);
        await spotify.lock(engine, 5 * MINUTE);
        const open = spotify.unlock(engine, 3000);
        engine.next();
        if (then === 'pick') engine.selectTrack(many[20], sourceOf(many), many.slice(21));
        if (then === 'previous') engine.previous();
        if (then === 'pause') engine.togglePlayPause();
        if (then === 'lock') engine.leave();
        await open;
        await spotify.run(20000);
        if (spotify.paused) engine.togglePlayPause();
        await spotify.run(5000);
        const { on } = spotify;
        await spotify.lock(engine, 30000);
        await spotify.unlock(engine);
        await spotify.run(5000);
        expect(spotify.on).toBe(on);
    });

    it.each([40, 400, 900])('is not shown as paused when the timers wake up %s ms before the app is on the screen', async (timersFirst) => {
        for (const connectedAfter of [1000, 2500]) {
            const spotify = new PlayingSpotify();
            const engine = spotify.engine(many, { timerMode: 'off' });
            engine.playInOrder(sourceOf(many), null);
            await spotify.run(50000);
            await spotify.lock(engine, 10 * MINUTE);
            const phases = new Set<string>();
            const stop = engine.subscribe(() => phases.add(engine.getSnapshot().phase));
            await spotify.unlock(engine, connectedAfter, timersFirst);
            await spotify.run(2000);
            stop();
            expect(phases).not.toContain('paused');
            expect(engine.getSnapshot()).toMatchObject({ phase: 'playing', currentTrack: { id: 't3' } });
            expect(spotify.on).toBe('t3');
        }
    });

    it('is filled up again after a list that was started just before the phone was locked', async () => {
        for (const count of [1, 2, 3, 5]) {
            for (const delay of [20, 100, 200]) {
                const spotify = new PlayingSpotify();
                const engine = spotify.engine(many, { timerMode: 'off' });
                engine.playInOrder(sourceOf(many.slice(0, count)), null);
                await spotify.run(delay);
                await spotify.lock(engine, 20 * MINUTE);
                await spotify.unlock(engine);
                await spotify.run(5000);
                await spotify.lock(engine, 42 * MINUTE);
                expect({ count, delay, paused: spotify.paused }).toEqual({ count, delay, paused: false });
            }
        }
    });

    it('Next goes one track on when something else was played in Spotify', async () => {
        const spotify = new PlayingSpotify();
        const engine = spotify.engine(many, { timerMode: 'off' });
        engine.playInOrder(sourceOf(many), null);
        await spotify.run(20000);
        await spotify.lock(engine, 10000);
        spotify.playElsewhere('spotify:track:foreign');
        const open = spotify.unlock(engine, 1500);
        engine.next();
        await open;
        await spotify.run(8000);
        expect(spotify.on).toBe('t1');
        expect(engine.getSnapshot()).toMatchObject({ phase: 'playing', currentTrack: { id: 't1' } });
    });

    it('counts how many times Next was pressed before Spotify had answered', async () => {
        const spotify = new PlayingSpotify();
        const engine = spotify.engine(many, { timerMode: 'off' });
        engine.playInOrder(sourceOf(many), null);
        await spotify.run(50000);
        await spotify.lock(engine, 630000);
        expect(spotify.on).toBe('t3');
        const open = spotify.unlock(engine, 2000);
        engine.next();
        engine.next();
        await open;
        await spotify.run(5000);
        expect(engine.getSnapshot()).toMatchObject({ phase: 'playing', currentTrack: { id: 't5' } });
        expect(spotify.on).toBe('t5');
    });

    it.each([300, 5000])('a short look at the app does not lose what came before (runs on for %s ms)', async (runsOn) => {
        const spotify = new PlayingSpotify();
        const engine = spotify.engine(many, { timerMode: 'off' });
        engine.playInOrder(sourceOf(many), null);
        await spotify.run(50000);
        await spotify.lock(engine, 7 * MINUTE);
        const look = spotify.unlock(engine, 1500);
        engine.leave();
        await look;
        // It has left already.
        await spotify.lock({ leave: () => undefined } as PlaybackEngine, 7 * MINUTE, runsOn);
        const { on } = spotify;
        const open = spotify.unlock(engine, 3000);
        engine.configure({ ...baseConfig, timerMode: 'skip' });
        await open;
        await spotify.run(5000);
        expect(engine.getSnapshot()).toMatchObject({ phase: 'playing', currentTrack: { id: on } });
        expect(spotify.on).toBe(on);
    });

    it.each(['nextTrack', 'sameTrack'] as const)('a rest that was running when the timer was switched off ends, also after a look at another app (%s)', async (afterRest) => {
        const spotify = new PlayingSpotify();
        const config = { ...baseConfig, timerMode: 'rest' as const, afterRest, restPattern: [20000] };
        const engine = spotify.engine(many, config);
        engine.playInOrder(sourceOf(many), null);
        for (let step = 0; step < 200 && engine.getSnapshot().phase !== 'resting'; step++) {
            await spotify.run(500);
        }
        engine.configure({ ...config, timerMode: 'off' });
        await spotify.lock(engine, 3000, 300);
        await spotify.unlock(engine);
        await spotify.run(30000);
        expect(engine.getSnapshot().phase).toBe('playing');
        expect(spotify.paused).toBe(false);
    });

    it.each([1, 3, 5, 8, 12, 14, 20])('is filled up again after music that was started from the lock screen (%s tracks)', async (count) => {
        for (const minutes of [20, 40]) {
            const spotify = new PlayingSpotify();
            const engine = spotify.engine(many, { timerMode: 'off' });
            engine.playInOrder(sourceOf(many.slice(0, count)), null);
            await spotify.run(20000);
            engine.togglePlayPause();
            await spotify.run(2000);
            await spotify.lock(engine, 2000);
            spotify.toggle();
            await spotify.run(minutes * MINUTE);
            await spotify.unlock(engine);
            await spotify.run(5000);
            expect(engine.getSnapshot()).toMatchObject({ phase: 'playing', currentTrack: { id: spotify.on } });
            await spotify.lock(engine, 42 * MINUTE);
            expect(spotify.paused).toBe(false);
        }
    });

    it.each([[3, 1], [5, 2], [8, 3], [12, 5]])('is filled up again after Next on the lock screen (%s tracks, %s times)', async (count, times) => {
        for (const minutes of [5, 12, 20, 25]) {
            const spotify = new PlayingSpotify();
            const engine = spotify.engine(many, { timerMode: 'off' });
            engine.playInOrder(sourceOf(many.slice(0, count)), null);
            await spotify.run(20000);
            await spotify.lock(engine, 10000);
            for (let time = 0; time < times; time++) {
                spotify.skip();
                await spotify.run(5000);
            }
            await spotify.run(minutes * MINUTE);
            await spotify.unlock(engine);
            await spotify.run(5000);
            expect(engine.getSnapshot()).toMatchObject({ phase: 'playing', currentTrack: { id: spotify.on } });
            await spotify.lock(engine, 42 * MINUTE);
            expect({ minutes, paused: spotify.paused }).toEqual({ minutes, paused: false });
        }
    });

    it('is filled up again after a connection that took long to come back, or a Pause before it did', async () => {
        for (const count of [1, 2, 5, 12]) {
            for (const act of ['nothing', 'pause', 'next', 'tempo']) {
                const list = Array.from({ length: count }, (_, index) => track(`s${index}`, 120, 180000));
                const spotify = new PlayingSpotify();
                const engine = spotify.engine(list, { timerMode: 'off' });
                engine.playInOrder(sourceOf(list), null);
                await spotify.run(20000);
                await spotify.lock(engine, 40 * MINUTE);
                const open = spotify.unlock(engine, act === 'nothing' ? 7000 : 1500);
                if (act === 'pause') engine.togglePlayPause();
                if (act === 'next') engine.next();
                if (act === 'tempo') engine.setTempo(118);
                await open;
                await spotify.run(4000);
                if (spotify.paused) engine.togglePlayPause();
                await spotify.run(4000);
                await spotify.lock(engine, 42 * MINUTE);
                expect({ count, act, paused: spotify.paused }).toEqual({ count, act, paused: false });
            }
        }
    });

    it.each([500, 3000, 8000])('follows Next on the lock screen when the connection takes %s ms and calls wait for it', async (connectedAfter) => {
        const spotify = new PlayingSpotify({ waits: 6000 });
        const engine = spotify.engine(many, { timerMode: 'off' });
        engine.playInOrder(sourceOf(many), null);
        await spotify.run(8000);
        await spotify.lock(engine, 3000);
        spotify.skip();
        await spotify.run(20000);
        await spotify.unlock(engine, connectedAfter);
        await spotify.run(3000);
        expect(spotify.on).toBe('t1');
        expect(engine.getSnapshot()).toMatchObject({ phase: 'playing', currentTrack: { id: 't1' } });
    });

    it('does not come to tracks at the old tempo later, with the phone locked', async () => {
        const list = Array.from({ length: 20 }, (_, index) => track(`t${index}`, index < 3 || index % 2 ? 110 : 150));
        const spotify = new PlayingSpotify();
        const engine = spotify.engine(list, { timerMode: 'off' });
        await opened(spotify, engine, list);
        engine.setTempo(110);
        await spotify.run(2 * MINUTE);
        expect(spotify.on).toBe('t1');
        await spotify.lock(engine, 20 * MINUTE);
        expect(names(spotify.listened(2))).toBe('t0 t1 t2 t3 t5 t7 t9 t11');
    });

    it.each([0, 5000, 12000])('starts the next track whole after another tempo, with a crossfade of %s ms', async (crossfade) => {
        const spotify = new PlayingSpotify({ crossfade });
        const engine = spotify.engine(many, { timerMode: 'off' });
        await opened(spotify, engine);
        engine.setTempo(110);
        await spotify.run(4 * MINUTE);
        expect(spotify.listened(2).map(line => line.split('-')[0])).toEqual(['t0 0', 't2 0']);
    });

    it.each([2, 4, 6, 8, 12])('comes to the right track in a list of %s, where the same tracks wait more than once', async (count) => {
        for (let seed = 1; seed <= 40; seed++) {
            const random = numbers(seed);
            const tracks = Array.from({ length: count }, (_, index) => track(`t${index}`, random() < 0.5 ? 110 : 130));
            const spotify = new PlayingSpotify({ seed, reportDelay: 500 });
            const engine = spotify.engine(tracks, { timerMode: 'off' });
            await opened(spotify, engine, tracks);
            engine.setTempo(random() < 0.5 ? 110 : 130);
            const next = engine.getSnapshot().nextTrack?.id;
            await spotify.run(3 * MINUTE);
            expect({ seed, heard: spotify.listened(4).map(line => line.split('-')[0]) }).toEqual({ seed, heard: ['t0 0', `${next} 0`] });
        }
    });

    it('follows Spotify when it fades from track to track', async () => {
        const spotify = new PlayingSpotify({ crossfade: 12000 });
        const engine = spotify.engine(five, { timerMode: 'off' });
        engine.playInOrder(sourceOf(five), null);
        await spotify.run(12 * MINUTE);
        expect(spotify.listened().slice(0, 3)).toEqual(['a 0-188', 'b 0-188', 'c 0-188']);
        expect(engine.getSnapshot().currentTrack?.id).toBe(spotify.on);
    });

    it('fills the queue also when Spotify does not take the first one at once', async () => {
        const spotify = new PlayingSpotify();
        const engine = spotify.engine(five, { timerMode: 'off' });
        engine.playInOrder(sourceOf(five), null);
        await spotify.run(50000);
        spotify.failing.queue = 2;
        await spotify.lock(engine, 20 * MINUTE);
        expect(names(spotify.listened())).toBe('a b c d e a b');
    });

    it('tries again to fill the queue the next time the phone is locked', async () => {
        const spotify = new PlayingSpotify();
        const engine = spotify.engine(five, { timerMode: 'off' });
        engine.playInOrder(sourceOf(five), null);
        await spotify.run(20000);
        spotify.failing.queue = 3;
        await spotify.lock(engine, 20000);
        expect(spotify.queued).toEqual([]);
        await spotify.unlock(engine);
        await spotify.lock(engine, 10000);
        expect(spotify.queued).toHaveLength(14);
    });

    it('comes to the right track also when a skip fails, and leaves no old one behind', async () => {
        const spotify = new PlayingSpotify();
        const engine = spotify.engine(many, { timerMode: 'off' });
        await opened(spotify, engine);
        spotify.failing.skip = 1;
        engine.selectTrack(many[20], sourceOf(many), many.slice(21));
        await spotify.run(10000);
        expect(spotify.on).toBe('t20');
        await spotify.lock(engine, 9 * MINUTE);
        expect(names(spotify.listened())).toBe('t0 t20 t21 t22');
    });

    it('starts what was picked also when it cannot skip at all', async () => {
        const spotify = new PlayingSpotify();
        const engine = spotify.engine(many, { timerMode: 'off' });
        await opened(spotify, engine);
        spotify.failing.skip = 1000;
        engine.selectTrack(many[20], sourceOf(many), many.slice(21));
        await spotify.run(10000);
        expect(spotify.on).toBe('t20');
        expect(engine.getSnapshot()).toMatchObject({ phase: 'playing', currentTrack: { id: 't20' } });
        expect(spotify.calls.filter(call => call === 'skip')).toHaveLength(3);
    });

    it('does not wake Spotify for each old track when it cannot be reached', async () => {
        const calls: string[] = [];
        const refuse = (name: string) => async () => {
            calls.push(name);
            throw Object.assign(new Error('Not connected'), { code: 'NOT_CONNECTED' });
        };
        const spotify = new PlayingSpotify();
        const player = { ...spotify.controls, skipToNext: refuse('skip'), playUri: refuse('play'), pause: refuse('pause'), getPlayerState: async () => undefined };
        const told = jest.fn();
        const engine = spotify.engine(five, { timerMode: 'off' }, { player, onQueued: told });
        engine.restoreQueued(many.map(({ uri }) => uri));
        expect(told).not.toHaveBeenCalled();
        engine.playInOrder(sourceOf(five), null);
        await spotify.run(5000);
        expect(calls).toEqual(['skip', 'play', 'pause']);
        expect(engine.getSnapshot().phase).toBe('error');
    });

    it('is paused when Pause was pressed while it skipped past old tracks', async () => {
        const spotify = new PlayingSpotify();
        const engine = spotify.engine(many, { timerMode: 'off' });
        await opened(spotify, engine);
        engine.selectTrack(many[20], sourceOf(many), many.slice(21));
        await spotify.run(700);
        engine.togglePlayPause();
        await spotify.run(8000);
        expect(engine.getSnapshot()).toMatchObject({ phase: 'paused', currentTrack: { id: 't20' } });
        expect(spotify).toMatchObject({ on: 't20', paused: true });
        engine.togglePlayPause();
        await spotify.run(5000);
        expect(engine.getSnapshot().phase).toBe('playing');
        expect(spotify.paused).toBe(false);
    });

    it('queues what follows when the phone is locked right after that Pause', async () => {
        const spotify = new PlayingSpotify();
        const engine = spotify.engine(many, { timerMode: 'off' });
        await opened(spotify, engine);
        engine.selectTrack(many[20], sourceOf(many), many.slice(21));
        await spotify.run(700);
        engine.togglePlayPause();
        await spotify.lock(engine, 5000);
        expect(spotify).toMatchObject({ on: 't20', paused: true });
        expect(spotify.queued.slice(0, 2)).toEqual([many[21].uri, many[22].uri]);
    });

    it.each([1, 2, 3, 4, 5, 6])('skips to a picked track that waits in the queue, and goes on from there (%s)', async (seed) => {
        const spotify = new PlayingSpotify({ seed, reportDelay: 1000 });
        const engine = spotify.engine(many, { timerMode: 'off' });
        await opened(spotify, engine);
        // Near the end of the track, or in the middle of it.
        await spotify.run(seed % 2 ? 73000 : 1000);
        engine.selectTrack(many[4], sourceOf(many), many.slice(5));
        await spotify.run(8 * MINUTE);
        expect(names(spotify.listened(2))).toBe('t0 t4 t5 t6');
        expect(engine.getSnapshot().currentTrack?.id).toBe('t6');
        // Never by the engine itself.
        expect(spotify.calls.filter(call => call.startsWith('play'))).toEqual(['play t0']);
        expect(spotify.calls.filter(call => call === 'skip')).toHaveLength(4);
    });

    it('is not misled by old reports that come late, right after it was opened near the end of a track', async () => {
        for (let seed = 1; seed <= 40; seed++) {
            for (const act of ['pick', 'tempo and pick']) {
                const spotify = new PlayingSpotify({ seed, reportDelay: 1500 });
                const engine = spotify.engine(many, { timerMode: 'off' });
                engine.playInOrder(sourceOf(many), null);
                await spotify.run(50000);
                await spotify.lock(engine, 133000);
                await spotify.unlock(engine, 100);
                if (act !== 'pick') {
                    engine.setTempo(110);
                }
                engine.selectTrack(many[4], sourceOf(many), many.slice(5), act === 'pick' ? null : 110);
                await spotify.run(20000);
                expect({ seed, act, on: spotify.on, engine: engine.getSnapshot().currentTrack?.id }).toEqual({ seed, act, on: 't4', engine: 't4' });
                expect(names(spotify.listened(2.5))).toBe('t0 t4');
            }
        }
    });

    describe('and a list of one track', () => {
        const only = [track('only')];

        it('skips past all of them for another playlist', async () => {
            const spotify = new PlayingSpotify();
            const engine = spotify.engine([...only, ...five], { timerMode: 'off' });
            await opened(spotify, engine, only);
            engine.playInOrder(sourceOf(five, 'playlist-2'), null);
            await spotify.run(10000);
            expect(spotify.on).toBe('a');
            expect(spotify.queued).toEqual([]);
            expect(engine.getSnapshot()).toMatchObject({ phase: 'playing', currentTrack: { id: 'a' } });
        });

        it('takes Next on a headset for what Spotify has done already', async () => {
            const spotify = new PlayingSpotify();
            const engine = spotify.engine(only, { timerMode: 'off' });
            await opened(spotify, engine, only);
            const before = spotify.calls.length;
            spotify.skip();
            await spotify.run(5000);
            expect(engine.getSnapshot()).toMatchObject({ phase: 'playing', currentTrack: { id: 'only' } });
            expect(spotify.calls.slice(before)).toEqual(['seek 15000']);
        });
    });

    it('Previous goes back at once, without skipping past what waits', async () => {
        const spotify = new PlayingSpotify();
        const engine = spotify.engine(five, { timerMode: 'off' });
        engine.playInOrder(sourceOf(five), null);
        await spotify.run(210000);
        await spotify.lock(engine, 10000);
        await spotify.unlock(engine);
        const before = spotify.calls.length;
        engine.previous();
        await spotify.run(5000);
        expect(spotify.on).toBe('a');
        expect(spotify.calls.slice(before)).not.toContain('skip');
    });

    describe('after the app was closed with the phone locked', () => {
        const old = Array.from({ length: 20 }, (_, index) => track(`o${index}`));

        it.each([4, 30, 90])('plays another playlist without what was left of the last one (%s minutes later)', async (minutes) => {
            let left: readonly string[] = [];
            const spotify = new PlayingSpotify();
            const first = spotify.engine(old, { timerMode: 'off' }, { onQueued: (uris) => { left = uris; } });
            first.playInOrder(sourceOf(old), null);
            await spotify.run(50000);
            await spotify.lock(first, minutes * MINUTE);
            spotify.close();
            expect(left).toHaveLength(14);

            const engine = spotify.engine(five, { timerMode: 'off' });
            // The session starts with a reset, before or after this is known.
            engine.restoreQueued(left);
            engine.reset();
            await spotify.run(1000);
            const before = spotify.heard.length;
            engine.playInOrder(sourceOf(five), null);
            await spotify.run(MINUTE);
            await spotify.lock(engine, 10 * MINUTE);
            spotify.listened();
            const heard = spotify.heard.slice(before).filter(({ id, from, to }) => id.startsWith('o') && to - from > 1);
            // Only the one that was on when Play was pressed.
            expect(heard.length).toBeLessThanOrEqual(1);
            expect(spotify.on).toBe('d');
            expect(spotify.calls.filter(call => call === 'skip').length).toBeLessThanOrEqual(14);
        });
    });
});

describe('after another tempo that all tracks are at', () => {
    const modes: [string, Partial<EngineConfig>, number][] = [
        ['off', { timerMode: 'off' }, 200000],
        ['skip', { timerMode: 'skip' }, 31000],
        ['rest', { timerMode: 'rest' }, 36000],
    ];

    it.each(modes)('the list goes on in its order and round, from every track (timer %s)', async (_mode, config, each) => {
        for (let first = 0; first < five.length; first++) {
            const spotify = new PlayingSpotify();
            const engine = spotify.engine(five, config);
            engine.selectTrack(five[first], sourceOf(five), five.slice(first + 1));
            await spotify.run(5000);
            engine.setTempo(118);
            await spotify.run(9 * each);
            const heard = names(spotify.listened()).split(' ').filter((id, index, all) => id !== all[index - 1]).slice(0, 8);
            expect(heard).toEqual(Array.from({ length: 8 }, (_, index) => five[(first + index) % 5].id));
        }
    });
});

describe('whatever is pressed, on the phone or elsewhere', () => {
    const acts = ['wait', 'wait', 'wait', 'lock', 'lock', 'next', 'previous', 'pick', 'tempo', 'shuffle', 'order', 'pause', 'headset next', 'headset pause'];

    it.each(['off', 'skip', 'rest'] as const)('the engine and Spotify are on the same track (timer %s)', async (timerMode) => {
        for (let seed = 1; seed <= 40; seed++) {
            const random = numbers(seed);
            const pick = <T, >(from: readonly T[]) => from[Math.floor(random() * from.length)];
            const spotify = new PlayingSpotify({ seed });
            const tracks = Array.from({ length: pick([1, 2, 3, 6, 25]) }, (_, index) => track(`t${index}`, pick([110, 120, 130]), pick([90000, 200000])));
            const source = sourceOf(tracks);
            const engine = spotify.engine(tracks, { timerMode });
            engine.playInOrder(source, null);
            const done: string[] = [];
            for (let step = 0; step < 15; step++) {
                const act = pick(acts);
                done.push(act);
                const { tempo } = engine.getSnapshot().selection;
                switch (act) {
                    case 'wait': await spotify.run(pick([1000, 15000, 170000, 400000])); break;
                    case 'lock':
                        await spotify.lock(engine, pick([10000, 200000, 900000]));
                        if (random() < 0.3) spotify.skip();
                        await spotify.unlock(engine, pick([100, 500, 3000]));
                        break;
                    case 'next': engine.next(); break;
                    case 'previous': engine.previous(); break;
                    case 'pick': {
                        const at = Math.floor(random() * tracks.length);
                        engine.selectTrack(tracks[at], source, tracks.slice(at + 1));
                        break;
                    }
                    case 'tempo': engine.setTempo(pick([null, 110, 120, 130])); break;
                    case 'shuffle': engine.playShuffled(source, tempo); break;
                    case 'order': engine.playInOrder(source, tempo); break;
                    case 'pause': engine.togglePlayPause(); break;
                    case 'headset next': spotify.skip(); break;
                    default: spotify.toggle();
                }
                await spotify.run(pick([700, 2000, 20000]));
                if (random() < 0.4) {
                    await spotify.run(16000);
                    const { phase, currentTrack } = engine.getSnapshot();
                    const isChanging = !spotify.paused && (spotify.at() < 9000 || spotify.at() > spotify.length() - 16000);
                    // Music that stopped while the phone was locked can be on the next track. Play is then for ours.
                    const isSilent = spotify.paused && phase === 'paused';
                    if (!isChanging && !isSilent && (phase === 'playing' || phase === 'paused')) {
                        expect({ seed, done, on: currentTrack?.id, paused: phase === 'paused' })
                            .toEqual({ seed, done, on: spotify.on, paused: spotify.paused });
                    }
                }
            }
            expect(spotify.calls.length).toBeLessThan(1500);
        }
    });
});
