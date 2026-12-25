import React, { useContext } from 'react';
import { StyleSheet } from 'react-native';
import { act, screen, userEvent } from '@testing-library/react-native';
import { stepsFromTempos, temposOf } from '../../../engine/patterns';
import type { RemoteKeyEvent } from '../../../../modules/expo-remote-keys';
import { NowPlayingContext } from '../../../context/NowPlayingContext';
import { QueueContext } from '../../../context/QueueContext';
import { RemoteContextProvider } from '../../../context/RemoteContext';
import { track } from '../../../engine/testing/harness';
import { NO_TAGS } from '../../../helpers/tags';
import { TEMPO_SETTLE_MS } from '../../../helpers/useTempoStepper';
import { ScreenOptions, navigation, renderScreen, setWindow } from '../../../screens/testing/harness';
import { RemoteScreen, SILENCE_MS } from '../../../screens/Remote';
import { HOLD_LIMIT_MS, RemoteControl, SHOWN_MS } from '../RemoteControl';

jest.mock('react-native/Libraries/Utilities/useWindowDimensions', () => ({ __esModule: true, default: jest.fn() }));
jest.mock('@react-native-async-storage/async-storage', () => jest.requireActual('@react-native-async-storage/async-storage/jest/async-storage-mock'));
jest.mock('../../../context/SpotifyContext', () => ({ AppContext: jest.requireActual<typeof import('react')>('react').createContext({}) }));
jest.mock('@react-native-firebase/analytics', () => ({ getAnalytics: jest.fn(), logEvent: jest.fn() }));
jest.mock('@react-native-firebase/database', () => ({}));

jest.mock('react-native-safe-area-context', () => jest.requireActual('react-native-safe-area-context/jest/mock').default);
let mockRoute: string | undefined;
jest.mock('../../../navigation', () => ({ useCurrentRoute: () => mockRoute }));

const mockNative = { keys: [] as string[], learning: false, listeners: new Set<(event: RemoteKeyEvent) => void>() };
jest.mock('../../../../modules/expo-remote-keys', () => ({
    RemoteKeysView: null,
    RemoteKeys: {
        setKeys: (keys: string[]) => { mockNative.keys = keys; },
        setLearning: (learning: boolean) => { mockNative.learning = learning; },
        addListener: (_: string, listener: (event: RemoteKeyEvent) => void) => {
            mockNative.listeners.add(listener);
            return { remove: () => mockNative.listeners.delete(listener) };
        },
    },
}));

/** As the native module does it: only the keys that were asked for. */
const emit = (key: string, down: boolean) => {
    if (mockNative.learning || mockNative.keys.includes(key)) mockNative.listeners.forEach(listener => listener({ key, down }));
};
const down = (key: string) => act(async () => emit(key, true));
const up = (key: string) => act(async () => emit(key, false));
const press = (key: string) => act(async () => { emit(key, true); emit(key, false); });

const tracks = [track('slow', 110), track('a', 128), track('b', 131), track('c', 134), track('fast', 150)];
const [, a, b] = tracks;
const source = { id: 'p1', name: 'Thursday spin class', tracks };

let current: React.ContextType<typeof QueueContext>['currentTrack'];
let now: React.ContextType<typeof NowPlayingContext>;
const Spy = () => {
    // eslint-disable-next-line react-hooks/globals
    now = useContext(NowPlayingContext);
    // eslint-disable-next-line react-hooks/globals
    current = useContext(QueueContext).currentTrack;
    return null;
};
const open = (options?: ScreenOptions, element: React.ReactNode = null) => renderScreen(
    <RemoteContextProvider><Spy />{element}<RemoteControl /></RemoteContextProvider>, options,
);
const play = () => act(async () => {
    now.selectTrack(a, source, [b], 128, [a, b]);
    await jest.advanceTimersByTimeAsync(0);
});

beforeEach(() => {
    jest.clearAllMocks();
    mockRoute = 'Player';
    jest.useFakeTimers();
    jest.spyOn(console, 'log').mockImplementation(() => {});
});
afterEach(() => jest.useRealTimers());

describe('faster and slower', () => {
    it('shows the new tempo at once, then the next track, and goes away by itself', async () => {
        const { advance } = await open();
        await play();
        await press('pageDown');
        expect(screen.getByText('Faster')).toBeTruthy();
        expect(screen.getByText('130')).toBeTruthy();
        expect(screen.getByText('to 135 BPM')).toBeTruthy();
        expect(screen.getByText('From the next track')).toBeTruthy();
        // Not known before the tempo is taken.
        expect(screen.queryByText(/^Next: /)).toBeNull();
        await advance(TEMPO_SETTLE_MS);
        expect(now.selection.tempo).toBe(130);
        expect(now.phase).toBe('playing');
        expect(screen.getByText('Next: 131 BPM')).toBeTruthy();
        expect(screen.getByText('Track b')).toBeTruthy();
        await advance(SHOWN_MS);
        expect(screen.queryByText('Faster')).toBeNull();
    });

    it('counts quick presses as one change, and leaves the track that plays alone', async () => {
        const { advance, player } = await open();
        await play();
        const calls = player.calls.length;
        await act(async () => { for (let i = 0; i < 3; i++) { emit('previous', true); emit('previous', false); } });
        expect(screen.getByText('Slower')).toBeTruthy();
        expect(screen.getByText('122')).toBeTruthy();
        expect(now.selection.tempo).toBe(128);
        await advance(TEMPO_SETTLE_MS);
        expect(now.selection.tempo).toBe(122);
        expect(screen.getByText('No tracks')).toBeTruthy();
        expect(player.calls.slice(calls).filter(call => !/queue/i.test(String(call)))).toEqual([]);
    });

    it('goes on while a button is held, until it is let go or was held too long', async () => {
        const { advance } = await open();
        await play();
        await down('up');
        await advance(700);
        await up('up');
        const at = now.tempo.current ?? 0;
        await advance(TEMPO_SETTLE_MS);
        expect(now.selection.tempo).toBeGreaterThan(at);
        const reached = now.selection.tempo;
        await advance(2000);
        expect(now.selection.tempo).toBe(reached);

        // The remote went out of reach: nobody says that it was let go.
        await down('down');
        await advance(HOLD_LIMIT_MS + 1000);
        const stopped = now.selection.tempo;
        await advance(2000);
        expect(now.selection.tempo).toBe(stopped);
    });

    it('says so at the fastest and the slowest track', async () => {
        const { advance } = await open();
        await play();
        await act(async () => now.setSelectedTempo(150));
        await press('up');
        expect(screen.getByText('No faster tracks')).toBeTruthy();
        expect(screen.getByText('150')).toBeTruthy();
        await act(async () => now.setSelectedTempo(110));
        await press('down');
        expect(screen.getByText('No slower tracks')).toBeTruthy();
        await advance(TEMPO_SETTLE_MS);
        expect(now.selection.tempo).toBe(110);
    });

    it('says that no track has the tempo, and the music goes on', async () => {
        const { advance } = await open();
        await play();
        await act(async () => now.setSelectedTempo(140));
        await press('up');
        await advance(TEMPO_SETTLE_MS);
        expect(screen.getByText('No tracks')).toBeTruthy();
        expect(screen.getByText('to 147 BPM')).toBeTruthy();
        expect(screen.getByText('The tracks from before play on')).toBeTruthy();
        expect(now.nextTrack).toBeDefined();
        expect(now.phase).toBe('playing');
    });

    it('is for after the track that waits, during a rest', async () => {
        const { advance, settle } = await open();
        await play();
        await advance(60000);
        await settle();
        expect(now.phase).toBe('resting');
        await press('up');
        expect(screen.getByText('After the next track')).toBeTruthy();
    });

    it('does nothing but say so before a playlist was played', async () => {
        await open();
        await press('up');
        expect(screen.getByText('No playlist yet')).toBeTruthy();
        expect(now.selection.tempo).toBeNull();
    });

    it('moves a whole tempo pattern, and stops where the playlist does', async () => {
        const { advance, settings } = await open({ settings: { tempoMode: 'pattern', patternSteps: stepsFromTempos([140, 125]) } });
        await play();
        await act(async () => { emit('up', true); emit('up', false); emit('up', true); emit('up', false); });
        expect(screen.getByText('150')).toBeTruthy();
        expect(screen.getByText('135')).toBeTruthy();
        expect(temposOf(settings().patternSteps)).toEqual([140, 125]);
        await advance(TEMPO_SETTLE_MS);
        expect(temposOf(settings().patternSteps)).toEqual([150, 135]);
        await press('up');
        expect(screen.getByText('No faster tracks')).toBeTruthy();
        await advance(TEMPO_SETTLE_MS);
        expect(temposOf(settings().patternSteps)).toEqual([150, 135]);
    });

    it('has Next right after a press go to a track of the moved pattern', async () => {
        const all = [110, 115, 125, 130, 140, 145, 155].map(tempo => track(`p${tempo}`, tempo));
        const { advance, settings } = await open({ settings: { tempoMode: 'pattern', patternSteps: stepsFromTempos([110, 125, 140]), bpmRange: 4 } });
        await act(async () => {
            now.selectTrack(all[0], { id: 'p2', name: 'Pattern', tracks: all }, [], null, all, 0);
            await jest.advanceTimersByTimeAsync(0);
        });
        await advance(2000);
        await press('up');
        await act(async () => {
            now.skipToNext();
            await jest.advanceTimersByTimeAsync(0);
        });
        await advance(1000);
        expect(temposOf(settings().patternSteps)).toEqual([115, 130, 145]);
        expect(current?.uri).toBe(all[3].uri);
    });

    it('moves the steps with a tempo, and leaves one with only a tag as it is', async () => {
        const steps = [{ count: 2, tempo: 125, tag: null }, { count: 1, tempo: null, tag: 'blues' }];
        const { advance, settings } = await open({ settings: { tempoMode: 'pattern', patternSteps: steps } });
        await play();
        await press('up');
        expect(screen.getByText('130')).toBeTruthy();
        await advance(TEMPO_SETTLE_MS);
        expect(settings().patternSteps).toEqual([{ ...steps[0], tempo: 130 }, steps[1]]);
    });

    it('says the tags, what stays as it is, and the tag of the next track', async () => {
        const tags = { ...NO_TAGS, tags: [{ id: 'e', name: 'Easy' }, { id: 'b', name: 'Blues' }], tracks: { a: ['e'], b: ['e'], c: ['e'], slow: ['b'] } };
        const steps = [{ count: 2, tempo: 125, tag: 'e' }, { count: 1, tempo: null, tag: 'b' }];
        const { advance } = await open({ tags, settings: { tempoMode: 'pattern', patternSteps: steps } });
        await play();
        await press('up');
        expect(screen.getByText('130')).toBeTruthy();
        expect(screen.getByText('Easy')).toBeTruthy();
        expect(screen.getByText('Blues as before')).toBeTruthy();
        expect(screen.getByLabelText(/^Faster\. 130 BPM Easy\. Blues as before\. From the next track/)).toBeTruthy();
        await advance(TEMPO_SETTLE_MS);
        expect(screen.getByText(/^Next: 13\d BPM, Easy$/)).toBeTruthy();
    });

    it('goes up to 240 with a pattern for Lindy Hop', async () => {
        const quick = [130, 170, 200, 245].map(tempo => track(`q${tempo}`, tempo));
        const { advance, settings } = await open({ settings: { tempoMode: 'pattern', patternSteps: stepsFromTempos([130, 170, 235]) } });
        await act(async () => {
            now.playInOrder({ id: 'p3', name: 'Lindy', tracks: quick }, null);
            await jest.advanceTimersByTimeAsync(0);
        });
        await press('up');
        await advance(TEMPO_SETTLE_MS);
        expect(temposOf(settings().patternSteps)).toEqual([135, 175, 240]);
        await press('up');
        expect(screen.getByText('No faster tracks')).toBeTruthy();
    });

    it('says so when no step has a tempo', async () => {
        const steps = [{ count: 2, tempo: null, tag: null }];
        const { advance, settings } = await open({ settings: { tempoMode: 'pattern', patternSteps: steps } });
        await play();
        await press('up');
        expect(screen.getByText('No tempo in this pattern')).toBeTruthy();
        await advance(TEMPO_SETTLE_MS);
        expect(settings().patternSteps).toBe(steps);
    });

    it('leaves the pattern to its editor while that is open', async () => {
        mockRoute = 'TempoPattern';
        const { advance, settings } = await open({ settings: { tempoMode: 'pattern', patternSteps: stepsFromTempos([140, 125]) } });
        await play();
        await press('up');
        expect(screen.getByText('Pattern is open')).toBeTruthy();
        await advance(TEMPO_SETTLE_MS);
        expect(temposOf(settings().patternSteps)).toEqual([140, 125]);
    });

    it('names no tempo at the fastest track when none is chosen', async () => {
        const { advance } = await open();
        await act(async () => {
            now.selectTrack(tracks[4], source, tracks, null, tracks);
            await jest.advanceTimersByTimeAsync(0);
        });
        await press('up');
        expect(screen.getByText('No faster tracks')).toBeTruthy();
        expect(screen.getByText('No tempo is chosen. Press slower to choose one.')).toBeTruthy();
        expect(screen.queryByText(/BPM/)).toBeNull();
        await press('down');
        await advance(TEMPO_SETTLE_MS);
        expect(now.selection.tempo).toBe(148);
    });

    it('goes away with a tap', async () => {
        await open();
        await play();
        await press('up');
        await userEvent.setup({ advanceTimers: jest.advanceTimersByTimeAsync }).press(screen.getByRole('button', { name: /^Faster/ }));
        expect(screen.queryByText('Faster')).toBeNull();
    });
});

it('hears nothing when nobody is signed in, and never takes Play/Pause by itself', async () => {
    const { setApp } = await open();
    expect(mockNative.keys).toContain('pageUp');
    expect(mockNative.keys).not.toContain('playPause');
    await setApp({ isConnected: false });
    expect(mockNative.keys).toEqual([]);
    expect(mockNative.listeners.size).toBe(0);
});

it.each([[390, 844], [320, 568], [844, 390], [1366, 1024], [1024, 1366]])('fits the number in a window of %i by %i', async (width, height) => {
    await open();
    await play();
    await act(async () => setWindow({ width, height }));
    await press('up');
    const { fontSize } = StyleSheet.flatten(screen.getByText('130').props.style);
    expect(fontSize * 0.65 * 3).toBeLessThanOrEqual(width);
    expect(fontSize).toBeGreaterThan(Math.min(width, height) * 0.3);
});

describe('the settings of the remote', () => {
    const openSettings = () => open(undefined, <RemoteScreen navigation={navigation} />);
    const tap = (name: string | RegExp) => userEvent.setup({ advanceTimers: jest.advanceTimersByTimeAsync }).press(screen.getByRole('button', { name }));

    it('shows what a button does, without doing it', async () => {
        const { advance } = await openSettings();
        await play();
        await press('pageDown');
        expect(screen.getByText('Page Down')).toBeTruthy();
        expect(screen.getByText('Tempofy got it. It means Faster.')).toBeTruthy();
        await press('b');
        expect(screen.getByText(/It does nothing yet/)).toBeTruthy();
        await advance(TEMPO_SETTLE_MS);
        expect(now.selection.tempo).toBe(128);
    });

    it('gives a button an action, and the button then does it', async () => {
        const view = await openSettings();
        await tap(/^Next track/);
        expect(screen.getByText('Press the button for Next track')).toBeTruthy();
        await press('b');
        expect(screen.getByText('Tempofy got it. It means Next track.')).toBeTruthy();
        expect(screen.getByRole('button', { name: 'Next track, B' })).toBeTruthy();
        // The settings are closed and the app starts again: the button works.
        await view.unmount();
        const { advance } = await open();
        await play();
        await advance(1000);
        await press('b');
        await advance(1000);
        expect(current?.uri).toBe(b.uri);
    });

    it('says so when nothing comes, and again while a button is chosen', async () => {
        const { advance } = await openSettings();
        await advance(SILENCE_MS);
        expect(screen.getByText('Nothing came')).toBeTruthy();
        await tap(/^Faster/);
        expect(screen.getByText('Press the button for Faster')).toBeTruthy();
        await tap('Cancel');
        expect(screen.queryByText('Press the button for Faster')).toBeNull();
    });

    it('goes back to the first buttons, and changes the step', async () => {
        const { advance } = await openSettings();
        await tap(/^Faster/);
        await press('a');
        expect(screen.getByRole('button', { name: 'Faster, A' })).toBeTruthy();
        await tap('Reset the buttons');
        expect(screen.getByRole('button', { name: 'Faster, Up, Right, Page Down' })).toBeTruthy();
        await userEvent.setup({ advanceTimers: jest.advanceTimersByTimeAsync }).press(screen.getByRole('radio', { name: '10 BPM' }));
        await advance(0);
        expect(screen.getByRole('radio', { name: '10 BPM' }).props.accessibilityState.selected).toBe(true);
    });
});
