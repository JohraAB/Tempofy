import React, { useContext } from 'react';
import { act, renderHook, waitFor } from '@testing-library/react-native';
import { NowPlayingContext, NowPlayingContextProvider } from '../NowPlayingContext';
import { QueueContext } from '../QueueContext';
import { SettingsContext } from '../SettingsContext';
import { AppContext } from '../SpotifyContext';
import { defaultSettings } from '../../helpers/settings';
import { PlayerState } from '../../helpers/types';
import { makePlayer, sourceOf, track } from '../../engine/testing/harness';

jest.mock('@react-native-async-storage/async-storage', () =>
    jest.requireActual('@react-native-async-storage/async-storage/jest/async-storage-mock'),
);

// The real Spotify context loads the native SDK. The provider only reads
// three things from it, so a bare context stands in.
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
    setAutoSkipMode: noop,
    setRestPattern: noop,
    setBpmRange: noop,
    setTempoMode: noop,
    setTempoPattern: noop,
};

const setup = async (override: Partial<typeof defaultSettings> = {}) => {
    const player = makePlayer();
    const app: { playerState?: PlayerState; isConnected: boolean } = { isConnected: true };
    const settings = { ...defaultSettings, restPattern: [20000, 20000, 60000], ...override };
    const wrapper = ({ children }: { children: React.ReactNode }) => (
        <AppContext.Provider value={{ ...app, remote: player.controls } as never}>
            <SettingsContext.Provider value={{ ...settings, ...setters }}>
                <NowPlayingContextProvider>{children}</NowPlayingContextProvider>
            </SettingsContext.Provider>
        </AppContext.Provider>
    );
    const { result, rerender } = await renderHook(
        () => ({ now: useContext(NowPlayingContext), queue: useContext(QueueContext) }),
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
        expect(result.current.now.timeLeft).toBeNull();
        expect(result.current.now.isAutoPausing).toBe(false);
        expect(result.current.queue).toEqual({ queue: [], canSkipNext: false, canSkipPrevious: false, currentTrack: undefined });
    });

    it('plays a picked track through the engine and shows the queue and the countdown', async () => {
        const { player, result, start } = await mounted();

        await start();

        expect(player.calls[0]).toBe('play a');
        expect(result.current.queue.currentTrack).toBe(a);
        expect(result.current.queue.queue).toEqual([b]);
        expect(result.current.queue.canSkipNext).toBe(true);
        expect(result.current.now.nextTrack).toBe(b);
        expect(result.current.now.timeLeft).toBe(30000);
        expect(result.current.now.countdownTotal).toBe(30000);
        expect(result.current.now.countdownEndsWith).toBe('nextTrack');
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

        expect(result.current.now.selectedTempo).toBe(150);
        expect(result.current.queue.queue).toEqual([fast]);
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
        expect(result.current.now.restTimeLeft).toBe(5000);

        await act(async () => {
            result.current.now.extendRest(15000);
        });
        await waitFor(() => expect(result.current.now.pauseTotal).toBe(20000));
        expect(result.current.now.restTimeLeft).toBe(20000);
        expect(result.current.now.restPattern.lengths).toEqual([5000]);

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

    it('resets the engine when the session ends', async () => {
        const { result, start, update } = await mounted();
        await start();

        await update({ isConnected: false });

        expect(result.current.now.phase).toBe('idle');
        expect(result.current.queue.currentTrack).toBeUndefined();
        expect(result.current.queue.queue).toEqual([]);
        expect(result.current.now.timeLeft).toBeNull();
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
