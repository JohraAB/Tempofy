import { track } from '../../engine/testing/harness';
import {
    COMMAND_EXPIRES_MS, WatchCommand, WatchStateInput, readCommand, stamped, stillFits, watchState, watchTempoChoices,
} from '../protocol';

const NOW = 1_800_000_000_000;

const input = (change: Partial<WatchStateInput> = {}): WatchStateInput => ({
    inFront: true,
    status: 'playing',
    title: 'Night Signal',
    uri: 'spotify:track:a',
    bpm: 130,
    noContact: false,
    timerMode: 'rest',
    partLength: 60000,
    countdown: { endsAt: NOW + 42000, left: 42000, total: 60000, endsWith: 'restThenNext' },
    rest: { endsAt: null, left: null, total: null, startsTrack: false },
    canSkipNext: true,
    tempo: { chosen: 128, range: 5, choices: [{ bpm: 128, tracks: 3 }, { bpm: 131, tracks: 1 }] },
    ...change,
});
const NO_COUNTDOWN = { endsAt: null, left: null, total: null, endsWith: null };
const resting = (change: Partial<WatchStateInput['rest']> = {}) => input({
    status: 'resting',
    countdown: NO_COUNTDOWN,
    rest: { endsAt: NOW + 14000, left: 14000, total: 20000, startsTrack: true, ...change },
});

describe('what the watch shows', () => {
    it('counts down to the rest', () => {
        expect(watchState(input())).toMatchObject({
            status: 'playing', label: 'Rest in', endsAt: NOW + 42000, left: null, total: 60000, bpm: 130, title: 'Night Signal', canNext: true, canExtend: false,
        });
    });

    it('counts down to the next track with Auto-skip', () => {
        expect(watchState(input({ timerMode: 'skip', countdown: { ...input().countdown, endsWith: 'nextTrack' } })).label).toBe('Next track in');
    });

    it('has no time when the timer is off', () => {
        const countdown = { ...input().countdown, endsWith: 'repeat' as const };
        expect(watchState(input({ timerMode: 'off', countdown }))).toMatchObject({ label: 'Now playing', endsAt: null, left: null, total: null });
        expect(watchState(input({ timerMode: 'off', countdown, status: 'starting' }))).toMatchObject({ label: 'Starting', left: null });
    });

    it('has no time for music that Tempofy did not start', () => {
        expect(watchState(input({ countdown: NO_COUNTDOWN }))).toMatchObject({ label: 'Now playing', endsAt: null, left: null });
        expect(watchState(input({ status: 'paused', countdown: NO_COUNTDOWN }))).toMatchObject({ label: 'Paused', left: null });
    });

    it('stands still when paused', () => {
        const countdown = { ...input().countdown, endsAt: null };
        expect(watchState(input({ status: 'paused', countdown }))).toMatchObject({ label: 'Paused', endsAt: null, left: 42000, total: 60000 });
    });

    it('shows a whole part while a track is starting', () => {
        expect(watchState(input({ status: 'starting', countdown: NO_COUNTDOWN }))).toMatchObject({ label: 'Starting', endsAt: null, left: 60000 });
    });

    it('counts down the rest, without a Next that would do the same as Start now', () => {
        expect(watchState(resting())).toMatchObject({ label: 'Next track in', endsAt: NOW + 14000, total: 20000, canNext: false, canExtend: true });
    });

    it('keeps Next in a rest after which the same track goes on', () => {
        expect(watchState(resting({ startsTrack: false }))).toMatchObject({ label: 'Music goes on in', canNext: true });
    });

    it('takes no more time on a rest that is as long as it can be', () => {
        expect(watchState(resting({ left: 300000 })).canExtend).toBe(false);
    });

    it('says what is wrong', () => {
        expect(watchState(input({ status: 'disconnected' }))).toMatchObject({ label: 'Lost Spotify', endsAt: null, canNext: false, tempo: null });
        expect(watchState(input({ status: 'failed' }))).toMatchObject({ label: 'Not playing', endsAt: null, canNext: true });
        expect(watchState(input({ status: 'none', uri: null }))).toMatchObject({ label: 'Nothing is playing', track: '', tempo: null });
        // The music mostly plays on, so the time goes on as well.
        expect(watchState(input({ noContact: true }))).toMatchObject({ label: 'No contact with Spotify', endsAt: NOW + 42000 });
    });

    it('says when it was sent', () => {
        expect(JSON.parse(stamped(JSON.stringify(watchState(input())), NOW))).toEqual({ at: NOW, ...watchState(input()) });
    });
});

it('offers only the tempos that some track matches', () => {
    const tracks = [track('a', 128), track('b', 130), track('c', 150)];
    expect(watchTempoChoices(tracks, 2, { min: 126, max: 150 })).toEqual([
        { bpm: 126, tracks: 1 }, { bpm: 127, tracks: 1 }, { bpm: 128, tracks: 2 }, { bpm: 129, tracks: 1 }, { bpm: 130, tracks: 1 },
        { bpm: 148, tracks: 1 }, { bpm: 149, tracks: 1 }, { bpm: 150, tracks: 1 },
    ]);
});

describe('reading a command', () => {
    const command = { name: 'pause', at: NOW, status: 'playing', track: 'x' };

    it('takes a whole one', () => {
        expect(readCommand(JSON.stringify(command))).toEqual({ ...command, bpm: undefined });
        expect(readCommand(JSON.stringify({ ...command, name: 'tempo', bpm: 128 }))?.bpm).toBe(128);
    });

    it.each([
        'not json', 'null', '3', '[]', '{}',
        JSON.stringify({ ...command, name: 'explode' }),
        JSON.stringify({ ...command, status: 'odd' }),
        JSON.stringify({ ...command, at: 'now' }),
        JSON.stringify({ ...command, track: undefined }),
        JSON.stringify({ ...command, name: 'tempo' }),
        JSON.stringify({ ...command, name: 'tempo', bpm: 128.5 }),
    ])('refuses %s', (json) => {
        expect(readCommand(json)).toBeNull();
    });
});

describe('a command that comes late', () => {
    const playing = watchState(input());
    const press = (change: Partial<WatchCommand> = {}): WatchCommand => ({ name: 'pause', at: NOW, status: 'playing', track: 'spotify:track:a', ...change });

    it('fits what the watch showed', () => {
        expect(stillFits(press(), playing, NOW + 300)).toBe(true);
        expect(stillFits(press({ name: 'next' }), playing, NOW + 300)).toBe(true);
        expect(stillFits(press({ name: 'startNow', status: 'resting' }), watchState(resting()), NOW)).toBe(true);
        expect(stillFits(press({ name: 'moreRest', status: 'resting' }), watchState(resting()), NOW)).toBe(true);
        expect(stillFits(press({ name: 'retry', status: 'disconnected' }), watchState(input({ status: 'disconnected' })), NOW)).toBe(true);
    });

    it('is dropped after a while', () => {
        expect(stillFits(press(), playing, NOW + COMMAND_EXPIRES_MS + 1)).toBe(false);
        // The two clocks are nearly the same, but not quite.
        expect(stillFits(press(), playing, NOW - 200)).toBe(true);
    });

    it('is dropped when the rest has begun or ended meanwhile', () => {
        expect(stillFits(press(), watchState(resting()), NOW)).toBe(false);
        expect(stillFits(press({ name: 'startNow', status: 'resting' }), playing, NOW)).toBe(false);
        expect(stillFits(press({ name: 'moreRest', status: 'resting' }), playing, NOW)).toBe(false);
        expect(stillFits(press({ name: 'next' }), watchState(resting({ startsTrack: false })), NOW)).toBe(false);
    });

    it('does not skip a track that has only just come', () => {
        expect(stillFits(press({ name: 'next', track: 'spotify:track:before' }), playing, NOW)).toBe(false);
        // From "Starting" to "playing" it is still the track that was seen.
        expect(stillFits(press({ name: 'next', status: 'starting' }), playing, NOW)).toBe(true);
    });

    it('takes a tempo whatever plays, but only one that is offered', () => {
        expect(stillFits(press({ name: 'tempo', bpm: 131, track: 'spotify:track:before' }), playing, NOW)).toBe(true);
        expect(stillFits(press({ name: 'tempo', bpm: 140 }), playing, NOW)).toBe(false);
        expect(stillFits(press({ name: 'tempo', bpm: 131 }), watchState(input({ tempo: null })), NOW)).toBe(false);
    });
});
