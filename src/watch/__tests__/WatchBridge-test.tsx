import React, { useContext } from 'react';
import { AppState, AppStateStatus } from 'react-native';
import { act } from '@testing-library/react-native';
import { stepsFromTempos } from '../../engine/patterns';
import * as link from '../../../modules/watch-link';
import { NowPlayingContext } from '../../context/NowPlayingContext';
import { track } from '../../engine/testing/harness';
import { NO_TAGS } from '../../helpers/tags';
import { ScreenOptions, renderScreen } from '../../screens/testing/harness';
import { WatchBridge } from '../WatchBridge';
import { WatchCommand, WatchState } from '../protocol';

jest.mock('react-native/Libraries/Utilities/useWindowDimensions', () => ({ __esModule: true, default: jest.fn() }));
jest.mock('@react-native-async-storage/async-storage', () => jest.requireActual('@react-native-async-storage/async-storage/jest/async-storage-mock'));
jest.mock('../../context/SpotifyContext', () => ({ AppContext: jest.requireActual<typeof import('react')>('react').createContext({}) }));
jest.mock('@react-native-firebase/database', () => ({}));

let mockAvailable = true;
let mockSend: ((command: string) => string) | null = null;
const mockPublish = jest.fn<void, [string]>();
jest.mock('../../../modules/watch-link', () => ({
    get isWatchLinkAvailable() { return mockAvailable; },
    publishToWatch: (state: string) => mockPublish(state),
    listenToWatch: (onCommand: (command: string) => string) => {
        mockSend = onCommand;
        return () => { mockSend = null; };
    },
}));

const a = track('a', 128);
const b = track('b', 130);
const fast = track('fast', 150);
const source = { id: 'p1', name: 'Thursday spin class', tracks: [a, b, fast] };

let now: React.ContextType<typeof NowPlayingContext>;
const Spy = () => {
    // eslint-disable-next-line react-hooks/globals
    now = useContext(NowPlayingContext);
    return null;
};

/** Track a plays at 128, and b is next. */
const start = async (options?: ScreenOptions) => {
    const view = await renderScreen(<><Spy /><WatchBridge /></>, options);
    await act(async () => {
        now.selectTrack(a, source, [b], 128, [a, b]);
        await jest.advanceTimersByTimeAsync(0);
    });
    await view.settle();
    return view;
};

/** What the watch shows now. */
const shown = (): WatchState & { at: number } => JSON.parse(mockPublish.mock.calls[mockPublish.mock.calls.length - 1][0]);

/** A button on the watch is pressed, on what it shows now. */
const press = async (name: WatchCommand['name'], change: Partial<WatchCommand> = {}) => {
    let answer: string | undefined;
    await act(async () => {
        const { status, track: uri } = shown();
        answer = mockSend?.(JSON.stringify({ name, at: Date.now(), status, track: uri, ...change }));
        await jest.advanceTimersByTimeAsync(0);
    });
    return answer;
};

const appState = async (state: AppStateStatus) => {
    AppState.currentState = state;
    const calls = (AppState.addEventListener as jest.Mock).mock.calls;
    await act(async () => calls.filter(([event]) => event === 'change').forEach(([, listener]) => listener(state)));
};

beforeEach(() => {
    jest.clearAllMocks();
    jest.useFakeTimers();
    mockAvailable = true;
    AppState.currentState = 'active';
    jest.spyOn(AppState, 'addEventListener').mockReturnValue({ remove: jest.fn() } as never);
    jest.spyOn(console, 'log').mockImplementation(() => {});
});
afterEach(() => {
    jest.useRealTimers();
    jest.restoreAllMocks();
});

it('is not there without the native module, as on Android', async () => {
    mockAvailable = false;
    await start();
    expect(mockPublish).not.toHaveBeenCalled();
    expect(mockSend).toBeNull();
});

it('starts with nothing playing', async () => {
    await renderScreen(<WatchBridge />);
    expect(shown()).toMatchObject({ version: 1, inFront: true, status: 'none', label: 'Nothing is playing' });
});

it('sends the track and when the rest starts, and nothing for a second that passes', async () => {
    const view = await start();
    expect(shown()).toMatchObject({ status: 'playing', title: a.name, track: a.uri, bpm: 128, label: 'Rest in', total: 60000 });
    expect(shown().endsAt).toBeGreaterThan(Date.now() + 55000);
    const sent = mockPublish.mock.calls.length;
    await view.advance(10000);
    expect(mockPublish).toHaveBeenCalledTimes(sent);
});

it('pauses and plays', async () => {
    const view = await start();
    expect(await press('pause')).toBe('done');
    await view.advance(100);
    expect(view.player.callsOf('pause')).toHaveLength(1);
    expect(shown()).toMatchObject({ status: 'paused', label: 'Paused', endsAt: null });
    expect(shown().left).toBeGreaterThan(0);
    await view.advance(1000);
    expect(await press('play')).toBe('done');
    await view.advance(100);
    expect(shown().status).toBe('playing');
});

it('goes to the next track', async () => {
    const view = await start();
    expect(await press('next')).toBe('done');
    await view.settle();
    expect(shown()).toMatchObject({ track: b.uri, status: 'playing' });
});

it('makes a rest longer, and ends it', async () => {
    const view = await start();
    await view.advance(60000);
    await view.settle();
    expect(shown()).toMatchObject({ status: 'resting', label: 'Next track in', track: b.uri, total: 20000 });
    const { endsAt } = shown();
    expect(await press('moreRest')).toBe('done');
    expect(shown().endsAt).toBe((endsAt ?? 0) + 15000);
    await view.advance(1000);
    expect(await press('startNow')).toBe('done');
    await view.advance(100);
    expect(shown()).toMatchObject({ status: 'playing', track: b.uri });
});

it('does not stop a rest with a Pause that was pressed just before it', async () => {
    const view = await start();
    const before = shown();
    await view.advance(60000);
    await view.settle();
    await view.advance(1000);
    expect(await press('pause', { status: before.status, track: before.track })).toBe('late');
    expect(shown().status).toBe('resting');
});

it('chooses one of the tempos that has tracks', async () => {
    const view = await start();
    expect(shown().tempo).toMatchObject({ chosen: 128 });
    expect(shown().tempo?.choices.map(({ bpm }) => bpm)).toContain(150);
    expect(await press('tempo', { bpm: 150 })).toBe('done');
    await view.advance(100);
    expect(shown()).toMatchObject({ track: a.uri, tempo: { chosen: 150 } });
    expect(now.nextTrack?.uri).toBe(fast.uri);
    expect(await press('tempo', { bpm: 90 })).toBe('late');
});

it('says the step, its tag and which track of it, and what comes next in a rest', async () => {
    const tags = { ...NO_TAGS, tags: [{ id: 'e', name: 'Easy' }, { id: 'l', name: 'Slow blues for later' }, { id: 'j', name: 'Jazz', parent: 'l' }], tracks: { a: ['e'], b: ['e'], fast: ['j'] } };
    const steps = [{ count: 2, tempo: 128, tag: 'e' }, { count: 1, tempo: null, tag: 'j' }];
    const view = await renderScreen(<><Spy /><WatchBridge /></>, { tags, settings: { tempoMode: 'pattern', patternSteps: steps } });
    await act(async () => {
        now.playInOrder(source, null);
        await jest.advanceTimersByTimeAsync(0);
    });
    await view.settle();
    expect(shown()).toMatchObject({ title: 'Track a', step: 'Step 1 of 2 · Easy', turn: '1 of 2', tempo: null });
    await view.advance(60000);
    await view.settle();
    expect(shown()).toMatchObject({ status: 'resting', title: 'Track b', step: 'Step 1 of 2 · Easy', turn: '2 of 2' });
    await view.advance(22000);
    expect(shown()).toMatchObject({ status: 'playing', title: 'Track b' });
    await view.advance(60000);
    await view.settle();
    expect(shown()).toMatchObject({ title: 'Track fast', step: 'Step 2 of 2 · Slow blues…/Jazz', turn: null });
});

it('says the tempo of a step without a tag, and no step with one tempo', async () => {
    await start({ settings: { tempoMode: 'pattern', patternSteps: stepsFromTempos([128, 150]) } });
    expect(shown()).toMatchObject({ step: 'Step 1 of 2 · 128 BPM', turn: null });
    jest.clearAllMocks();
    await start();
    expect(shown()).toMatchObject({ step: null, turn: null });
});

it('offers no tempo under a pattern', async () => {
    await start({ settings: { tempoMode: 'pattern', patternSteps: stepsFromTempos([128, 150]) } });
    expect(shown().tempo).toBeNull();
});

it('says so when Tempofy leaves the screen, and does nothing then', async () => {
    const view = await start();
    await appState('inactive');
    expect(shown().inFront).toBe(true);
    await appState('background');
    expect(shown().inFront).toBe(false);
    expect(await press('pause')).toBe('away');
    expect(view.player.callsOf('pause')).toHaveLength(0);
    await appState('active');
    expect(shown().inFront).toBe(true);
});

it('reconnects to Spotify', async () => {
    const view = await start();
    view.player.fail('playUri', Object.assign(new Error('gone'), { code: 'CONNECTION_FAILED' }));
    await view.setApp({ remoteConnected: false });
    await press('next');
    await view.settle();
    expect(shown()).toMatchObject({ status: 'disconnected', label: 'Lost Spotify' });
    view.player.succeed('playUri');
    expect(await press('retry')).toBe('done');
    await view.settle();
    expect(shown().status).toBe('playing');
});

it('answers what it does not know', async () => {
    await start();
    let answer: string | undefined;
    await act(async () => { answer = mockSend?.('{"name":"explode"}'); });
    expect(answer).toBe('unknown');
    expect(link.isWatchLinkAvailable).toBe(true);
});
