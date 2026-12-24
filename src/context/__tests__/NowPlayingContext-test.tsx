import React, { useContext } from 'react';
import { act, renderHook, waitFor } from '@testing-library/react-native';
import { AppState, AppStateStatus } from 'react-native';
import { NowPlayingContext, NowPlayingContextProvider, TimeLeftContext } from '../NowPlayingContext';
import { QueueContext } from '../QueueContext';
import { SettingsContext } from '../SettingsContext';
import { AppContext } from '../SpotifyContext';
import { TempoContext } from '../TempoContext';
import { defaultSettings } from '../../helpers/settings';
import { PlayerState, TempoMap } from '../../helpers/types';
import { readQueued, rememberQueued } from '../../helpers/queueMemory';
import { makePlayer, sourceOf, track } from '../../engine/testing/harness';

jest.mock('@react-native-async-storage/async-storage', () =>
    jest.requireActual('@react-native-async-storage/async-storage/jest/async-storage-mock'),
);

// The real Spotify context loads the native SDK. The provider only reads
// three things from it, so a bare context stands in.
jest.mock('@react-native-firebase/database', () => ({}));

jest.mock('../SpotifyContext', () => {
    const { createContext } = jest.requireActual('react');
    return { AppContext: createContext({}) };
});

const a = track('a');
const b = track('b');
const playlist = sourceOf([a, b]);

const noop = () => {};
const setters = {
    setIntroSkipTime: noop,
    setOutroSkipTime: noop,
    setAutoSkipTime: noop,
    setTimerMode: noop,
    setAfterRest: noop,
    setRestPattern: noop,
    setBpmRange: noop,
    setTempoMode: noop,
    setTempoPattern: noop,
    setSignalMode: () => {}, setSoftTransitions: noop,
    setDance: noop,
    setDanceBars: noop,
    setDanceHalfDouble: noop,
};

const NO_TEMPOS: TempoMap = {};

const setup = async (override: Partial<typeof defaultSettings> = {}) => {
    const player = makePlayer();
    const app: { playerState?: PlayerState; isConnected: boolean; tempos?: TempoMap } = { isConnected: true };
    const settings = { ...defaultSettings, restPattern: [20000, 20000, 60000], ...override };
    const wrapper = ({ children }: { children: React.ReactNode }) => (
        <AppContext.Provider value={{ ...app, remote: player.controls } as never}>
            <SettingsContext.Provider value={{ ...settings, ...setters }}>
                <TempoContext.Provider value={{ allTempos: app.tempos ?? NO_TEMPOS, loading: false }}>
                    <NowPlayingContextProvider>{children}</NowPlayingContextProvider>
                </TempoContext.Provider>
            </SettingsContext.Provider>
        </AppContext.Provider>
    );
    const { result, rerender } = await renderHook(
        () => ({ now: useContext(NowPlayingContext), time: useContext(TimeLeftContext), queue: useContext(QueueContext) }),
        { wrapper },
    );
    /** Spotify reports a state, or the session changes: the Spotify context re-renders. */
    const update = async (change: Partial<typeof app>) => {
        Object.assign(app, change);
        await act(async () => {
            await rerender(undefined);
        });
    };
    const start = async () => {
        await act(async () => {
            result.current.now.selectTrack(a, playlist, [b]);
        });
        await waitFor(() => expect(result.current.now.phase).toBe('playing'));
    };
    return { player, result, update, start };
};

describe('NowPlayingContext', () => {
    let signOut: (() => Promise<void>) | undefined;

    afterEach(async () => {
        // Stops the engine's timers.
        await signOut?.();
        signOut = undefined;
        jest.restoreAllMocks();
    });

    const mounted = async (override: Partial<typeof defaultSettings> = {}) => {
        const ctx = await setup(override);
        signOut = () => ctx.update({ isConnected: false });
        return ctx;
    };

    it('is idle with nothing to show before anything is played', async () => {
        const { result } = await mounted();

        expect(result.current.now.phase).toBe('idle');
        expect(result.current.time.timeLeft).toBeNull();
        expect(result.current.now.isAutoPausing).toBe(false);
        expect(result.current.queue).toEqual({ queue: [], canSkipNext: false, canSkipPrevious: false, currentTrack: undefined });
    });

    it('plays a picked track through the engine and shows the queue and the countdown', async () => {
        const { player, result, start } = await mounted();

        await start();

        expect(player.calls[0]).toBe('play a');
        expect(result.current.queue.currentTrack).toBe(a);
        expect(result.current.queue.queue).toEqual([b, a, b]);
        expect(result.current.queue.canSkipNext).toBe(true);
        expect(result.current.now.nextTrack).toBe(b);
        expect(result.current.time.timeLeft).toBe(30000);
        expect(result.current.now.countdownTotal).toBe(30000);
        expect(result.current.now.countdownEndsWith).toBe('restThenNext');
    });

    it('remembers what waits in Spotify\'s queue, and skips past it the next time the app is started', async () => {
        const first = await mounted({ timerMode: 'off' });
        const listen = jest.mocked(AppState.addEventListener);
        await first.start();
        await act(async () => {
            listen.mock.calls.filter(([type]) => type === 'change').forEach(([, listener]) => listener('background'));
        });
        await waitFor(async () => expect((await readQueued()).length).toBeGreaterThan(5));
        await first.update({ isConnected: false });

        rememberQueued(['spotify:track:x', 'spotify:track:y']);
        const second = await mounted({ timerMode: 'off' });
        second.player.queued.push('spotify:track:x', 'spotify:track:y');
        await act(async () => {
            await new Promise(resolve => setTimeout(resolve, 5));
        });
        await second.start();
        expect(second.player.calls).toEqual(['skip', 'skip', 'play a']);
        await waitFor(async () => expect(await readQueued()).toEqual([]));
    });

    it('gives Spotify the tracks to go on with when the app leaves the screen with the timer off', async () => {
        // React Native's own Jest setup makes this a mock.
        const listen = jest.mocked(AppState.addEventListener);
        listen.mockClear();
        const { player, start } = await mounted({ timerMode: 'off' });
        const change = (state: AppStateStatus) => act(async () => {
            listen.mock.calls.filter(([type]) => type === 'change').forEach(([, listener]) => listener(state));
        });
        await start();
        // Control Center or a call that comes in.
        await change('inactive');
        expect(player.callsOf('queue')).toEqual([]);
        await change('background');
        await waitFor(() => expect(player.callsOf('queue').length).toBeGreaterThan(5));
        const { length } = player.callsOf('queue');
        await change('active');
        await change('background');
        expect(player.callsOf('queue')).toHaveLength(length);
    });

    it('hands the settings to the engine', async () => {
        const { result } = await mounted();

        expect(result.current.now.restPattern).toEqual({ lengths: [20000, 20000, 60000], nextIndex: 0, nextLength: 20000 });
        expect(result.current.now.tempo.mode).toBe('single');
    });

    it('hands what Spotify reports to the engine', async () => {
        const { player, result, start, update } = await mounted();
        await start();

        player.state.isPaused = true;
        await update({ playerState: player.playerState() });

        expect(result.current.now.phase).toBe('paused');
    });

    it('changes the tempo from anywhere and rebuilds the queue', async () => {
        const fast = track('fast', 150);
        const { result } = await mounted();
        await act(async () => {
            result.current.now.selectTrack(a, sourceOf([a, b, fast]), [b]);
        });
        await waitFor(() => expect(result.current.now.phase).toBe('playing'));

        await act(async () => {
            result.current.now.setSelectedTempo(150);
        });

        expect(result.current.queue.queue).toEqual([fast, fast]);
        expect(result.current.now.selection).toMatchObject({ sourceId: 'playlist-1', tempo: 150, listed: [fast] });
    });

    it('passes on what the playlist was narrowed to when a track is picked', async () => {
        const fast = track('fast', 150);
        const { result } = await mounted();

        await act(async () => {
            result.current.now.selectTrack(fast, sourceOf([a, b, fast]), [], 150, [fast]);
        });
        await waitFor(() => expect(result.current.now.phase).toBe('playing'));

        expect(result.current.now.selection).toMatchObject({ sourceId: 'playlist-1', tempo: 150, listed: [fast] });
    });

    it('tells about the rest, and makes it longer or ends it when asked', async () => {
        // A play period of a few milliseconds, so the rest comes at once.
        const { result } = await mounted({ autoSkipTime: 20, restPattern: [5000] });
        await act(async () => {
            result.current.now.selectTrack(a, playlist, [b]);
        });
        await waitFor(() => expect(result.current.now.isAutoPausing).toBe(true));

        expect(result.current.now.trackAfterRest).toBe(b);
        expect(result.current.now.pauseTotal).toBe(5000);
        expect(result.current.time.restTimeLeft).toBe(5000);

        await act(async () => {
            result.current.now.extendRest(15000);
        });
        await waitFor(() => expect(result.current.now.pauseTotal).toBe(20000));
        expect(result.current.time.restTimeLeft).toBe(20000);
        expect(result.current.now.restPattern.lengths).toEqual([5000]);

        // A tap right after the rest started is dropped.
        await act(async () => {
            result.current.now.skipRest();
        });
        expect(result.current.now.isAutoPausing).toBe(true);
        await act(() => new Promise(resolve => setTimeout(resolve, 750)));
        await act(async () => {
            result.current.now.skipRest();
        });
        await waitFor(() => expect(result.current.queue.currentTrack).toBe(b));
        expect(result.current.now.trackAfterRest).toBeUndefined();
    });

    it('says when Spotify could not be reached', async () => {
        jest.spyOn(console, 'log').mockImplementation(() => undefined);
        const { player, result } = await mounted();
        player.fail('playUri', Object.assign(new Error('Connection attempt failed.'), { code: 'CONNECTION_FAILED' }));

        await act(async () => {
            result.current.now.selectTrack(a, playlist, [b]);
        });
        await waitFor(() => expect(result.current.now.phase).toBe('error'));

        expect(result.current.now.connectionLost).toBe(true);
    });

    it('passes on saved tempos that come after the music has started', async () => {
        const { result, update } = await mounted();
        const unknown = [track('x', null), track('y', null), track('z', null)];
        await act(async () => {
            result.current.now.selectTrack(unknown[0], sourceOf(unknown), [unknown[1]]);
        });
        await waitFor(() => expect(result.current.now.phase).toBe('playing'));
        await act(async () => {
            result.current.now.setSelectedTempo(120);
        });
        // No track is at 120, so what was queued stays.
        expect(result.current.now.selection.listed).toEqual([]);
        expect(result.current.queue.queue).toEqual([unknown[1], ...unknown]);

        await update({ tempos: { x: { tempo: 80 }, y: { tempo: 90 }, z: { tempo: 121 } } as never });

        expect(result.current.now.selection.tracks.map(({ tempo }) => tempo)).toEqual([80, 90, 121]);
        expect(result.current.queue.queue.map(({ id }) => id)).toEqual(['z', 'z']);
    });

    it('resets the engine when the session ends', async () => {
        const { result, start, update } = await mounted();
        await start();

        await update({ isConnected: false });

        expect(result.current.now.phase).toBe('idle');
        expect(result.current.queue.currentTrack).toBeUndefined();
        expect(result.current.queue.queue).toEqual([]);
        expect(result.current.time.timeLeft).toBeNull();
    });

    it("says so when a track could not be played, and tries again when asked", async () => {
        // The engine logs the failure.
        jest.spyOn(console, 'log').mockImplementation(() => undefined);
        const { player, result } = await mounted();
        player.fail('playUri', new Error('Track is not available'));

        await act(async () => {
            result.current.now.selectTrack(a, playlist, [b]);
        });
        await waitFor(() => expect(result.current.now.phase).toBe('error'));

        expect(result.current.now.error).toEqual({ track: a, message: 'Track is not available', connection: false });
        expect(result.current.now.connectionLost).toBe(false);

        player.succeed('playUri');
        await act(async () => {
            result.current.now.retry();
        });
        await waitFor(() => expect(result.current.now.phase).toBe('playing'));

        expect(result.current.now.error).toBeNull();
        expect(result.current.queue.currentTrack).toBe(a);
    });

    it('keeps what Spotify last said while the connection is down, and drops it at sign-out', async () => {
        const { result, update } = await setup();
        const playerState = { isPaused: false, playbackPosition: 0, track: { uri: 'spotify:track:x', name: 'x', duration: 1, artist: { name: 'y' } } };
        await update({ playerState });
        await update({ playerState: undefined });
        expect(result.current.now.spotifyState).toEqual(playerState);
        await update({ isConnected: false });
        await update({ isConnected: true });
        expect(result.current.now.spotifyState).toBeUndefined();
    });
});
