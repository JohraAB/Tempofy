import { AutoSkipMode } from '../../helpers/types';
import { CALL_ABANDON_MS, TRACK_CHANGE_GUARD_MS } from '../engine';
import { baseConfig, setup, sourceOf, track } from '../testing/harness';

const a = track('a');
const b = track('b');
const c = track('c');
const d = track('d');
const all = sourceOf([a, b, c, d]);

/** An engine that has started track a, with b and c queued. */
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
        expect(snapshot().countdown).toEqual({ endsAt: null, remaining: null, total: null, endsWith: null });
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

        expect(snapshot().countdown).toEqual({ endsAt: Date.now() + 30000, remaining: null, total: 30000, endsWith: 'nextTrack' });
    });

    it('ends the countdown at the outro when the track is shorter than a part', async () => {
        const short = track('short', 120, 20000);
        const { engine, flush, snapshot } = setup();

        engine.selectTrack(short, sourceOf([short, b]), [b]);
        await flush();

        // 20 s long, the last 5 s are never played.
        expect(snapshot().countdown.total).toBe(15000);
        expect(snapshot().countdown.endsWith).toBe('outro');
    });

    it('"Play shuffle" plays the first of the matching tracks and queues the rest', async () => {
        const slow = track('slow', 100);
        const { engine, player, flush, snapshot } = setup();

        engine.playShuffled(sourceOf([slow, a, b]), 120);
        await flush();

        expect(player.calls[0]).toBe('play a');
        expect(snapshot().queue).toEqual([b]);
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
        const { advance, snapshot } = await playing();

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
        const { engine, flush, snapshot } = await playing();

        // Two minutes pass with no timer firing, as when the app is suspended.
        jest.setSystemTime(Date.now() + 120000);
        expect(snapshot().phase).toBe('playing');

        engine.sync();
        await flush();

        expect(snapshot().phase).toBe('resting');
    });

    it('stands still while paused and goes on from where it was', async () => {
        const { advance, report, snapshot } = await playing();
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
        const { advance, player, snapshot } = await playing({ config: { autoSkipMode: AutoSkipMode.Off } });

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
        const { advance, player, settleCue, snapshot } = await playing();
        const phases: string[] = [];

        await advance(30000);
        phases.push(snapshot().phase);
        expect(snapshot().rest).toEqual({ endsAt: Date.now() + 5000, total: 5000, index: 0, then: 'nextTrack' });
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
        expect(snapshot().queue).toEqual([c]);
        expect(snapshot().canSkipPrevious).toBe(true);
        expect(snapshot().countdown).toMatchObject({ endsAt: Date.now() + 30000, total: 30000 });
        // Default: the current track is paused, the rest is silent, and only
        // then is the next track cued past its intro.
        expect(player.calls).toEqual(['play a', 'queue b', 'pause', 'play b', 'pause', 'seek 15000', 'resume']);
    });

    it('plays the track that is first in the queue when the rest ends, not when it began', async () => {
        const fast = track('fast', 150);
        const { engine, advance, settleCue, snapshot } = await playing();

        await advance(30000);
        engine.chooseTempo(150, sourceOf([a, b, c, fast]));
        await advance(5000);
        await settleCue();

        expect(snapshot().currentTrack).toBe(fast);
    });

    it('pauses and stops counting when nothing is left to play', async () => {
        const { engine, advance, flush, player, snapshot } = setup();
        engine.selectTrack(a, all, []);
        await flush();

        await advance(30000);

        expect(snapshot().phase).toBe('paused');
        expect(snapshot().rest).toBeNull();
        expect(snapshot().countdown).toMatchObject({ endsAt: null, remaining: null });
        expect(player.calls).toEqual(['play a', 'pause']);

        await advance(120000);
        expect(player.calls).toEqual(['play a', 'pause']);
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

describe('open decision: where the next track is cued around a rest', () => {
    it("'afterRest' (default, as on master): rest first, then cue", async () => {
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

    it("'atRestStart': cue first, rest with the next track waiting at its intro, then resume", async () => {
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
    const restMode = { config: { autoSkipMode: AutoSkipMode.Pause } };

    it('goes playing → resting → playing on the same track', async () => {
        const { advance, player, snapshot } = await playing(restMode);

        expect(snapshot().countdown.endsWith).toBe('rest');
        await advance(30000);

        expect(snapshot().phase).toBe('resting');
        expect(snapshot().rest).toMatchObject({ total: 5000, then: 'resume' });

        player.state.position = 30000;
        await advance(5000);

        expect(snapshot().phase).toBe('playing');
        expect(snapshot().currentTrack).toBe(a);
        expect(player.calls).toEqual(['play a', 'queue b', 'pause', 'resume']);
        expect(snapshot().countdown).toMatchObject({ endsAt: Date.now() + 30000, total: 30000, endsWith: 'rest' });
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
        const medium = track('medium', 120, 50000);
        const { engine, advance, flush, player, settleCue, snapshot } = setup(restMode);
        engine.selectTrack(medium, sourceOf([medium, b]), [b]);
        await flush();

        await advance(30000);
        player.state.position = 30000;
        player.state.duration = 50000;
        await advance(5000);

        // 50 s long with 5 s of outro: 15 s are left to play.
        expect(snapshot().countdown).toMatchObject({ total: 15000, endsWith: 'outro' });

        await advance(15000);
        expect(snapshot().rest).toMatchObject({ then: 'nextTrack' });
        await advance(5000);
        await settleCue();

        expect(snapshot().currentTrack).toBe(b);
        expect(snapshot().phase).toBe('playing');
    });
});

describe('the rest pattern', () => {
    it('takes the rests in order and starts over after the last', async () => {
        const { advance, snapshot } = await playing({
            config: { autoSkipMode: AutoSkipMode.Pause, restPattern: [5000, 10000, 20000] },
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
            config: { autoSkipMode: AutoSkipMode.Pause, restPattern: [20000, 20000, 60000] },
        });

        expect(snapshot().restPattern).toEqual({ lengths: [20000, 20000, 60000], nextIndex: 0, nextLength: 20000 });

        await advance(30000 + 20000);
        expect(snapshot().restPattern).toMatchObject({ nextIndex: 1, nextLength: 20000 });

        await advance(30000 + 20000);
        // Two rests done, the long one is next: "Long rest starts in …".
        expect(snapshot().restPattern).toMatchObject({ nextIndex: 2, nextLength: 60000 });
        expect(snapshot().countdown.endsWith).toBe('rest');

        await advance(30000);
        expect(snapshot().rest).toMatchObject({ index: 2, total: 60000 });
        expect(snapshot().restPattern).toMatchObject({ nextIndex: 0, nextLength: 20000 });
    });

    it('runs through skip mode the same way', async () => {
        const { advance, settleCue, snapshot } = await playing({ config: { restPattern: [5000, 10000] } });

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
        const { advance, snapshot } = await playing({ config: { autoSkipMode: AutoSkipMode.Pause, restPattern: [10000] } });

        for (let round = 0; round < 3; round++) {
            await advance(30000);
            expect(snapshot().rest).toMatchObject({ total: 10000, index: 0 });
            await advance(10000);
        }
    });

    it('starts from the first rest again when the pattern is changed or playback is started anew', async () => {
        const { engine, advance, flush, snapshot } = await playing({
            config: { autoSkipMode: AutoSkipMode.Pause, restPattern: [5000, 10000, 20000] },
        });
        await advance(35000);
        expect(snapshot().restPattern.nextIndex).toBe(1);

        engine.configure({ ...baseConfig, autoSkipMode: AutoSkipMode.Pause, restPattern: [15000, 30000] });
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
        const { engine, advance, player, settleCue, snapshot } = await playing();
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
        expect(snapshot().queue).toEqual([c]);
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
        expect(snapshot().queue).toEqual([d]);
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
        expect(player.callsOf('play')).toEqual(['play a', 'play b', 'play b']);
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
        expect(snapshot().queue).toEqual([]);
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

    it('Next with an empty queue does nothing', async () => {
        const { engine, flush, player, snapshot } = setup();
        engine.selectTrack(a, all, []);
        await flush();

        engine.next();
        await flush();

        expect(snapshot().phase).toBe('playing');
        expect(player.calls).toEqual(['play a']);
    });

    it('Previous goes back through the history, and Next returns to the same track', async () => {
        const { engine, player, settleCue, snapshot } = await playing();
        engine.next();
        await settleCue();

        engine.previous();
        await settleCue();

        expect(snapshot().currentTrack).toBe(a);
        expect(snapshot().queue).toEqual([b, c]);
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
        const { engine, advance, player, settleCue, snapshot } = await playing();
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
        const { engine, advance, flush, player, snapshot } = await playing({ config: { autoSkipMode: AutoSkipMode.Pause } });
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

        const rest = await playing({ config: { autoSkipMode: AutoSkipMode.Pause } });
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
        expect(snapshot().error).toEqual({ track: b, message: 'Track is not available' });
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
        expect(snapshot().queue).toEqual([c]);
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
        expect(snapshot().error).toEqual({ track: a, message: 'Spotify is not reachable' });

        player.succeed('playUri');
        engine.togglePlayPause();
        await flush();

        expect(snapshot().phase).toBe('playing');
        expect(snapshot().currentTrack).toBe(a);
        expect(snapshot().queue).toEqual([b]);
    });

    it('a failure after the rest is an error too, not a silent stop', async () => {
        const { advance, player, snapshot } = await playing();
        await advance(30000);
        player.fail('playUri', new Error('Track is not available'));

        await advance(5000);

        expect(snapshot().phase).toBe('error');
        expect(snapshot().error?.track).toBe(b);
        expect(snapshot().rest).toBeNull();
    });

    it('a resume that fails after a rest can be retried', async () => {
        const { engine, advance, flush, player, snapshot } = await playing({ config: { autoSkipMode: AutoSkipMode.Pause } });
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

    it('Next moves on from the error', async () => {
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
        expect(snapshot().queue).toEqual([c]);
        expect(snapshot().canSkipPrevious).toBe(true);
        // Spotify is already playing it: only the intro is skipped.
        expect(player.calls.slice(2)).toEqual(['seek 15000', 'queue c']);
        expect(snapshot().countdown.endsAt).toBe(Date.now() + 30000);
    });

    it('a skip on a remote during a rest ends the rest and follows it', async () => {
        const { advance, player, report, snapshot } = await playing();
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

    it('lets go when Spotify plays something else and the queue is empty', async () => {
        const { engine, advance, flush, report, snapshot } = setup();
        engine.selectTrack(a, all, []);
        await flush();
        report({ uri: a.uri });

        report({ uri: 'spotify:track:other', isPaused: false, position: 0 });
        await advance(0);

        expect(snapshot().phase).toBe('idle');
        expect(snapshot().currentTrack).toBeUndefined();
    });

    it('play pressed on a remote during a rest: the music is paused again and stays paused', async () => {
        const { advance, player, report, settleCue, snapshot } = await playing();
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
        const { engine, report, settleCue, snapshot } = await playing();
        engine.next();
        await settleCue();
        report({ uri: b.uri, isPaused: false, position: 40000 });

        report({ position: 0 });
        await settleCue();

        expect(snapshot().currentTrack).toBe(a);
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
        expect(snapshot().countdown).toEqual({ endsAt: null, remaining: null, total: null, endsWith: null });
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

        expect(snapshot().queue).toEqual([fast1]);
        expect(snapshot().selection.revision).toBeGreaterThan(revision);
    });

    it('a new range leaves the queue alone when no tempo is chosen', async () => {
        const { engine, snapshot } = await started();

        engine.configure({ ...baseConfig, bpmRange: 1 });

        expect(snapshot().queue).toEqual([slow2, mid, fast1, fast2]);
    });

    it('a rebuilt queue never holds the track that is playing', async () => {
        const { engine, snapshot } = await started();

        engine.setTempo(100);

        expect(snapshot().selection.listed).toEqual([slow1, slow2]);
        expect(snapshot().queue).toEqual([slow2]);
    });

    it('a tempo no track has keeps the queue, so the music does not stop', async () => {
        const { engine, snapshot } = await started();

        engine.setTempo(300);

        expect(snapshot().selection.listed).toEqual([]);
        expect(snapshot().queue).toEqual([slow2, mid, fast1, fast2]);
    });

    it('choosing a tempo on a playlist makes that playlist the source', async () => {
        const other = sourceOf([track('x', 150), track('y', 151)], 'playlist-2');
        const { engine, snapshot } = await started();

        engine.chooseTempo(150, other);

        expect(snapshot().selection.sourceId).toBe('playlist-2');
        expect(snapshot().queue).toEqual(other.tracks);
    });

    it('a rebuilt queue is shuffled', async () => {
        // This random source reverses a list of two.
        const { engine, snapshot } = await started({ random: () => 0 });

        engine.setTempo(150);

        expect(snapshot().queue).toEqual([fast2, fast1]);
    });

    it('starts counting again when a queue that had run out is filled', async () => {
        const { engine, advance, flush, report, snapshot } = setup();
        engine.selectTrack(slow1, playlist, []);
        await flush();
        report({ uri: slow1.uri });
        await advance(30000);
        expect(snapshot().phase).toBe('paused');
        report({ isPaused: true });

        report({ isPaused: false });
        expect(snapshot().phase).toBe('playing');
        expect(snapshot().countdown.endsAt).toBeNull();

        engine.setTempo(150);

        expect(snapshot().countdown.endsAt).not.toBeNull();
    });
});

describe('the tempo pattern', () => {
    const f1 = track('f1', 150);
    const f2 = track('f2', 152);
    const s1 = track('s1', 110);
    const s2 = track('s2', 112);
    const other = track('other', 130);
    const playlist = sourceOf([s1, s2, other, f1, f2]);
    const patternMode = { tempoMode: 'pattern' as const, tempoPattern: [150, 110] };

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
        const ctx = setup({ config: { tempoMode: 'pattern', tempoPattern: [150, 200, 110] } });
        ctx.engine.playShuffled(playlist, null);
        await ctx.flush();

        expect(ctx.snapshot().tempo).toMatchObject({ stepCount: 3, step: 0, nextStep: 2, next: 110 });
        expect(await playThrough(ctx, 4)).toEqual(['f1', 's1', 'f2', 's2']);
    });

    it('plays a three-step pattern with a repeated tempo: fast, slow, fast', async () => {
        const f3 = track('f3', 154);
        const ctx = setup({ config: { tempoMode: 'pattern', tempoPattern: [150, 110, 150] } });
        ctx.engine.playShuffled(sourceOf([s1, s2, f1, f2, f3]), null);
        await ctx.flush();
        const played = await playThrough(ctx, 6);

        expect(played.map(id => id?.[0])).toEqual(['f', 's', 'f', 'f', 's', 'f']);
    });

    it('has nothing to play when no step matches any track', async () => {
        const ctx = setup({ config: { tempoMode: 'pattern', tempoPattern: [200, 210] } });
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

        it('restartExhaustedTempoStep off: a used-up step is passed over and the queue ends', async () => {
            const ctx = setup({ config: patternMode, options: { restartExhaustedTempoStep: false } });
            ctx.engine.playShuffled(sourceOf([s1, f1, f2]), null);
            await ctx.flush();

            // The slow step has one track; after it only the fast step is left.
            expect(await playThrough(ctx, 9)).toEqual(['f1', 's1', 'f2']);
            expect(ctx.snapshot().canSkipNext).toBe(false);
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
        // Every track of the playlist but the one that is playing.
        expect(ctx.snapshot().queue).toEqual([s1, s2, other, f2]);
    });

    it('a changed pattern or range rebuilds the queue', async () => {
        const ctx = setup({ config: patternMode });
        ctx.engine.playShuffled(playlist, null);
        await ctx.flush();

        ctx.engine.configure({ ...baseConfig, tempoMode: 'pattern', tempoPattern: [150, 130] });
        expect(ctx.snapshot().queue).toEqual([other, f2]);

        ctx.engine.configure({ ...baseConfig, tempoMode: 'pattern', tempoPattern: [150, 130], bpmRange: 1 });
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
