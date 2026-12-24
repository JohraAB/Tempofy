import React, { useContext } from 'react';
import { Platform, StyleSheet } from 'react-native';
import AsyncStorage from '@react-native-async-storage/async-storage';
import { act, fireEvent, screen, userEvent, within } from '@testing-library/react-native';
import type { RemoteKeyEvent } from '../../../modules/expo-remote-keys';
import { RemoteControl, SHOWN_MS } from '../../components/remote/RemoteControl';
import { NowPlayingContext } from '../../context/NowPlayingContext';
import { RemoteContextProvider } from '../../context/RemoteContext';
import { track } from '../../engine/testing/harness';
import { getPlaylistTracks } from '../../helpers/data';
import { captureSetup } from '../../helpers/setups';
import { Settings, defaultSettings } from '../../helpers/settings';
import { TEMPO_SETTLE_MS } from '../../helpers/useTempoStepper';
import { PlayerScreen } from '../Player';
import { SettingScreen } from '../Settings';
import { SetupsScreen } from '../Setups';
import { TeacherScreen } from '../Teacher';
import { TrackScreen } from '../Tracks';
import { ScreenOptions, navigation, renderScreen } from '../testing/harness';

// Features that were made apart, on the same screens.

jest.mock('react-native/Libraries/Utilities/useWindowDimensions', () => ({ __esModule: true, default: jest.fn() }));
jest.mock('@react-native-async-storage/async-storage', () => jest.requireActual('@react-native-async-storage/async-storage/jest/async-storage-mock'));
jest.mock('../../context/SpotifyContext', () => ({ AppContext: jest.requireActual<typeof import('react')>('react').createContext({}) }));
jest.mock('react-native-safe-area-context', () => ({
    ...jest.requireActual('react-native-safe-area-context/jest/mock').default,
    useSafeAreaFrame: () => ({ x: 0, y: 0, width: 1376, height: 988 }),
}));
jest.mock('@react-native-firebase/analytics', () => ({ getAnalytics: jest.fn(), logEvent: jest.fn() }));
jest.mock('@react-native-firebase/database', () => ({}));
jest.mock('../../helpers/data', () => ({ getPlaylistTracks: jest.fn() }));
let mockRoute: string | undefined;
jest.mock('../../navigation', () => ({ navigationRef: { isReady: () => true, navigate: jest.fn() }, useCurrentRoute: () => mockRoute }));
const mockListeners = new Set<(event: RemoteKeyEvent) => void>();
jest.mock('../../../modules/expo-remote-keys', () => ({
    RemoteKeysView: null,
    RemoteKeys: {
        setKeys: () => {},
        setLearning: () => {},
        addListener: (_: string, listener: (event: RemoteKeyEvent) => void) => {
            mockListeners.add(listener);
            return { remove: () => mockListeners.delete(listener) };
        },
    },
}));
jest.mock('../../../modules/expo-audio-activity', () => ({ isDuckingAvailable: true, duckOthers: jest.fn(), restoreOthers: jest.fn(), playSound: jest.fn() }));

const IPAD = { width: 1376, height: 1032 };
const PHONE = { width: 390, height: 844 };
/** A waltz is 84 to 90 BPM. */
const waltz = track('waltz', 87);
const slower = track('slower', 81);
const other = track('other', 128);
const source = { id: 'p1', name: 'Thursday class', tracks: [waltz, slower, other] };

let now: React.ContextType<typeof NowPlayingContext>;
const Spy = () => {
    // eslint-disable-next-line react-hooks/globals
    now = useContext(NowPlayingContext);
    return null;
};
/** As in App.tsx: the remote control last, over every screen. */
const open = (element: React.ReactNode, options?: ScreenOptions) => renderScreen(
    <RemoteContextProvider><Spy />{element}<RemoteControl /></RemoteContextProvider>, options,
);
const nav = { ...navigation, pop: jest.fn() };
const teacher = (settings?: Partial<Settings>) => open(<TeacherScreen navigation={nav} />, { window: IPAD, settings });
const player = (settings?: Partial<Settings>) => open(<PlayerScreen navigation={nav} />, { window: PHONE, settings });
const play = (tempo: number | null) => act(async () => {
    now.selectTrack(waltz, source, [slower, other], tempo, source.tracks);
    await jest.advanceTimersByTimeAsync(0);
});
const remote = (key: string) => act(async () => mockListeners.forEach((listener) => {
    listener({ key, down: true });
    listener({ key, down: false });
}));
const button = (name: string | RegExp) => screen.getByRole('button', { name });
const press = (name: string | RegExp) => userEvent.setup({ advanceTimers: jest.advanceTimersByTimeAsync }).press(button(name));

const setPad = (isPad: boolean) => Object.defineProperty(Platform, 'isPad', { configurable: true, get: () => isPad });

beforeEach(async () => {
    jest.clearAllMocks();
    jest.useFakeTimers();
    jest.spyOn(console, 'log').mockImplementation(() => {});
    mockRoute = 'Teacher';
    setPad(true);
    await AsyncStorage.clear();
});
afterEach(() => {
    jest.useRealTimers();
    setPad(false);
});

describe('a dance', () => {
    const dance: Partial<Settings> = { tempoMode: 'dance', dance: 'waltz', danceBars: 28 };

    it('is what the teacher view says and changes, not a tempo that plays nothing', async () => {
        const { advance, settings } = await teacher(dance);
        await play(120);
        expect(screen.getByLabelText('Waltz, 28 to 30 bars a minute')).toBeTruthy();
        expect(screen.queryByText(/120/)).toBeNull();
        await advance(600);
        await press('1 bar a minute slower');
        await advance(TEMPO_SETTLE_MS);
        expect(settings().danceBars).toBe(27);
        expect(now.selection.tempo).toBe(120);
        expect(now.selection.listed.map(({ id }) => id)).toEqual(['waltz', 'slower']);
    });

    it('has its tracks in bars a minute in the teacher view, as in the player', async () => {
        const { advance, settle } = await teacher({ ...dance, timerMode: 'rest', autoSkipTime: 60000, restPattern: [20000] });
        await play(null);
        // 87 and 81 BPM, three beats to a bar.
        expect(screen.getByLabelText('29 bars a minute')).toBeTruthy();
        expect(screen.getByLabelText('Next track: Track slower, 27 bars a minute')).toBeTruthy();
        await advance(60000);
        await settle();
        expect(screen.getByLabelText('Next track, 27 bars a minute')).toBeTruthy();
        expect(screen.getByText('Next bars')).toBeTruthy();
        await advance(16000);
        expect(screen.getByText('27 bars')).toBeTruthy();
        expect(screen.queryByText(/BPM/)).toBeNull();
    });

    it('that no track has is said in the teacher view', async () => {
        await teacher({ ...dance, dance: 'jive', danceBars: 42 });
        await play(null);
        expect(screen.getByLabelText('No tracks for Jive, 42 to 44 bars a minute. The tracks from before play on')).toBeTruthy();
    });

    it('is changed with the remote by a bar a minute, and the large display says so', async () => {
        const { advance, settings } = await teacher(dance);
        await play(120);
        await remote('down');
        expect(screen.getByRole('button', { name: /^Slower\. 27 to 29 bars\. From the next track/ })).toBeTruthy();
        await advance(TEMPO_SETTLE_MS);
        expect(settings().danceBars).toBe(27);
        expect(now.selection.tempo).toBe(120);
        expect(now.nextTrack?.id).toBe('slower');
        // 60 BPM: nothing is that slow here.
        for (let bars = 27; bars > 20; bars--) await remote('down');
        await advance(TEMPO_SETTLE_MS);
        expect(screen.getByRole('button', { name: /^No tracks\. 20 to 22 bars\. The tracks from before play on/ })).toBeTruthy();
        expect(now.phase).toBe('playing');
    });
});

describe('the large display of the remote', () => {
    it.each([['teacher view', teacher], ['player', player]] as const)('covers the %s, and a double tap on it presses nothing under it', async (_name, show) => {
        const { advance } = await show();
        await play(null);
        await remote('up');
        const display = button(/^Faster\./);
        expect(StyleSheet.flatten(display.props.style)).toMatchObject({ position: 'absolute', top: 0, bottom: 0, left: 0, right: 0 });
        await act(async () => { fireEvent.press(display); });
        // The second tap lands on this, and not on Pause or Next.
        expect(screen.queryByRole('button', { name: /^Faster\./ })).toBeNull();
        expect(StyleSheet.flatten(screen.getByTestId('remote-gone').props.style)).toMatchObject({ position: 'absolute', top: 0, bottom: 0 });
        await advance(600);
        expect(screen.queryByTestId('remote-gone')).toBeNull();
        expect(now.phase).toBe('playing');
    });

    it('goes away by itself over a rest, with the buttons of the rest under it', async () => {
        const { advance, settle } = await teacher({ timerMode: 'rest', autoSkipTime: 60000, restPattern: [20000] });
        await play(null);
        await advance(60000);
        await settle();
        expect(now.phase).toBe('resting');
        await remote('up');
        expect(button(/^Faster\. .*After the next track/)).toBeTruthy();
        await advance(SHOWN_MS);
        await advance(600);
        expect(button('Stay paused')).toBeTruthy();
        expect(button('Rest 15 seconds longer')).toBeTruthy();
        expect(screen.queryByTestId('remote-gone')).toBeNull();
    });
});

describe('a saved setup with a tempo outside the playlist', () => {
    const base = { ...defaultSettings, autoSkipTime: 60000 };
    const setups = [{ id: '1', name: 'Fast class', ...captureSetup({ ...base, bpmRange: 5 }, 200) }];

    it.each([['phone', PHONE], ['iPad', IPAD]] as const)('is said on every screen, and one press brings it back into the playlist (%s)', async (_name, window) => {
        jest.mocked(getPlaylistTracks).mockResolvedValue(source.tracks);
        await AsyncStorage.setItem('setups', JSON.stringify({ setups, lastUsed: {} }));
        mockRoute = 'Tracks';
        const parent = { id: source.id, name: source.name };
        const { advance } = await open(<>
            <TrackScreen route={{ params: { parent } }} navigation={nav} />
            <SetupsScreen route={{ params: { parent, tracks: source.tracks } }} navigation={nav} />
            <PlayerScreen navigation={nav} />
            {window === IPAD && <TeacherScreen navigation={nav} />}
        </>, { window });
        await play(null);
        await advance(600);
        await press(/^Fast class/);
        await advance(600);
        expect(now.selection.tempo).toBe(200);
        expect(now.phase).toBe('playing');
        expect(screen.getByText('No tracks between 200 and 205 BPM')).toBeTruthy();
        expect(screen.getByText(/The closest tempo in this playlist is 128 BPM\./)).toBeTruthy();
        expect(screen.getByText('No tracks at this tempo. The tracks from before play on.')).toBeTruthy();
        if (window === IPAD) expect(screen.getByLabelText('No tracks at 200 to 205 BPM. The tracks from before play on')).toBeTruthy();
        await remote('up');
        expect(button(/^No tracks\. 200 to 205 BPM\. The tracks from before play on/)).toBeTruthy();
        await remote('down');
        await advance(TEMPO_SETTLE_MS);
        expect(now.selection.tempo).toBe(128);
        expect(now.selection.listed.map(({ id }) => id)).toEqual(['other']);
    });
});

it('Undo after a press on the remote brings back the track with the tempo it was played at', async () => {
    const { advance } = await player();
    await play(85);
    await advance(3000);
    await act(async () => { now.playInOrder({ ...source, id: 'p2', name: 'Another' }, null); await jest.advanceTimersByTimeAsync(1000); });
    await remote('up');
    await advance(TEMPO_SETTLE_MS);
    expect(now.replaced?.track.id).toBe('waltz');
    await act(async () => { now.undoPlay(); await jest.advanceTimersByTimeAsync(3000); });
    expect(now).toMatchObject({ phase: 'playing', selection: { sourceId: 'p1', tempo: 85 } });
});

it('Settings has each row once, in this order', async () => {
    mockRoute = 'Settings';
    await open(<SettingScreen navigation={nav} />, { window: PHONE });
    const all = screen.toJSON();
    const texts: string[] = [];
    const walk = (node: unknown): void => {
        if (typeof node === 'string') texts.push(node);
        else if (Array.isArray(node)) node.forEach(walk);
        else if (node) walk((node as { children?: unknown }).children);
    };
    walk(all);
    const rows = ['Skip intro', 'Skip outro', 'Tempo range', 'Rest pattern', 'Soft transitions', 'Remote control', 'Signal before a change', 'Spotify', 'About', 'Version'];
    expect(texts.filter(text => rows.includes(text))).toEqual(rows);
    expect(within(screen.getByLabelText('Signal before a change')).getAllByRole('radio').length).toBeGreaterThan(1);
});
