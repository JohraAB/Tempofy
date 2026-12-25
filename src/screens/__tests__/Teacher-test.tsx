import React, { useContext } from 'react';
import { Dimensions, Platform, StyleSheet } from 'react-native';
import AsyncStorage from '@react-native-async-storage/async-storage';
import { act, fireEvent, screen, userEvent, within } from '@testing-library/react-native';
import { stepsFromTempos } from '../../engine/patterns';
import { NowPlayingBar } from '../../components/NowPlayingBar';
import { NowPlayingContext } from '../../context/NowPlayingContext';
import { track } from '../../engine/testing/harness';
import { colors } from '../../theme';
import { NO_TAGS } from '../../helpers/tags';
import { ScreenOptions, navigation, renderScreen } from '../testing/harness';
import { PlayerScreen } from '../Player';
import { TeacherScreen } from '../Teacher';

jest.mock('react-native/Libraries/Utilities/useWindowDimensions', () => ({ __esModule: true, default: jest.fn() }));
jest.mock('@react-native-async-storage/async-storage', () => jest.requireActual('@react-native-async-storage/async-storage/jest/async-storage-mock'));
jest.mock('../../context/SpotifyContext', () => ({ AppContext: jest.requireActual<typeof import('react')>('react').createContext({}) }));
jest.mock('react-native-safe-area-context', () => ({
    ...jest.requireActual('react-native-safe-area-context/jest/mock').default,
    useSafeAreaFrame: () => ({ x: 0, y: 0, width: 1376, height: 988 }),
}));
jest.mock('@react-native-firebase/analytics', () => ({ getAnalytics: jest.fn(), logEvent: jest.fn() }));
jest.mock('@react-native-firebase/database', () => ({}));

let mockRoute: string | undefined;
jest.mock('../../navigation', () => ({
    navigationRef: { isReady: () => true, navigate: jest.fn() },
    useCurrentRoute: () => mockRoute,
}));

const a = track('a', 128);
const b = track('b', 130);
const fast = track('fast', 150);
const source = { id: 'p1', name: 'Thursday spin class', tracks: [a, b, fast] };

const LANDSCAPE = { width: 1376, height: 1032 };
const PORTRAIT = { width: 1032, height: 1376 };
const NARROW = { width: 507, height: 1032 };
const PHONE = { width: 956, height: 440 };

let now: React.ContextType<typeof NowPlayingContext>;
const Spy = () => {
    // eslint-disable-next-line react-hooks/globals
    now = useContext(NowPlayingContext);
    return null;
};

const pop = jest.fn();
const nav = { ...navigation, pop };
const open = (element: React.ReactNode, window: object = LANDSCAPE, options?: ScreenOptions) => renderScreen(<><Spy />{element}</>, { window, ...options });
const teacher = (options?: ScreenOptions, window?: object) => open(<TeacherScreen navigation={nav} />, window, options);

/** Track a plays at 128, and b is next. */
const play = (tempo: number | null = 128) => act(async () => {
    now.selectTrack(a, source, [b], tempo, [a, b]);
    await jest.advanceTimersByTimeAsync(0);
});
const button = (name: string | RegExp) => screen.getByRole('button', { name });
const press = (name: string | RegExp) => userEvent.setup({ advanceTimers: jest.advanceTimersByTimeAsync }).press(button(name));
const panel = () => screen.getByTestId('teacher-panel');
const says = (text: string | RegExp) => expect(within(panel()).getByText(text)).toBeTruthy();
const ground = () => StyleSheet.flatten(panel().props.style).backgroundColor;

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

describe('the way to the teacher view', () => {
    it.each([['landscape', LANDSCAPE], ['portrait', PORTRAIT]])('is a button in the player on an iPad in %s', async (_, window) => {
        await open(<PlayerScreen navigation={nav} />, window);
        await press('Teacher view');
        expect(navigation.push).toHaveBeenCalledWith('Teacher');
    });

    it('is not there beside another app, or on a phone', async () => {
        await open(<PlayerScreen navigation={nav} />, NARROW);
        expect(screen.queryByText('Teacher view')).toBeNull();
        setPad(false);
        await open(<PlayerScreen navigation={nav} />, PHONE);
        expect(screen.queryByText('Teacher view')).toBeNull();
        // Not even on a phone with a window this large.
        await open(<PlayerScreen navigation={nav} />, LANDSCAPE);
        expect(screen.queryByText('Teacher view')).toBeNull();
    });

    it('leads back to the player', async () => {
        await teacher();
        await press('All controls');
        expect(navigation.goBack).toHaveBeenCalled();
    });

    it('is the normal player while the window is too narrow, and closes both', async () => {
        await teacher(undefined, NARROW);
        expect(screen.queryByTestId('teacher-view')).toBeNull();
        expect(screen.queryByText('Teacher view')).toBeNull();
        await press('Back');
        expect(pop).toHaveBeenCalledWith(2);
        expect(navigation.goBack).not.toHaveBeenCalled();
    });

    it('has its way out beside the buttons of a window that does not fill the screen', async () => {
        const screenSize = jest.spyOn(Dimensions, 'get').mockReturnValue({ ...LANDSCAPE, scale: 2, fontScale: 1 });
        const start = () => StyleSheet.flatten(button('All controls').props.style).marginLeft;
        const full = await teacher();
        expect(start()).toBe(0);
        await full.unmount();
        await teacher(undefined, { width: 900, height: 900 });
        expect(start()).toBeGreaterThan(0);
        screenSize.mockRestore();
    });

    it('has no mini-player under it', async () => {
        const { toJSON } = await open(<NowPlayingBar />);
        await play();
        expect(toJSON()).toBeNull();
    });
});

describe('the teacher view', () => {
    it('leads to the playlists when nothing is playing', async () => {
        await teacher();
        expect(screen.getByText('Nothing is playing')).toBeTruthy();
        await press('Choose music');
        expect(navigation.navigate).toHaveBeenCalledWith('Playlist');
    });

    it('shows the tempo, the time left, what comes then, and both tracks', async () => {
        const { advance } = await teacher();
        await play();
        await advance(18000);
        expect(screen.getByLabelText('128 BPM')).toBeTruthy();
        says('Playing');
        says('0:42');
        says('then 20 s rest');
        expect(screen.getByLabelText('Playing. Rest starts in 0:42')).toBeTruthy();
        expect(ground()).toBe(colors.raised);
        expect(screen.getByText('Track a')).toBeTruthy();
        expect(screen.getByLabelText('Next track: Track b, 130 BPM')).toBeTruthy();
    });

    it('counts the last seconds, on another ground', async () => {
        const { advance } = await teacher();
        await play();
        await advance(55000);
        says('Rest in');
        says('5');
        says('20 s rest');
        expect(ground()).toBe(colors.text);
    });

    it('shows a rest with the tempo of the track that waits, and counts to the music', async () => {
        const { advance, settle } = await teacher();
        await play();
        await advance(60000);
        await settle();
        says('Rest');
        says('then next track');
        expect(ground()).toBe(colors.info);
        expect(screen.getByLabelText('Next track, 130 BPM')).toBeTruthy();
        // Named once: it is the one that waits.
        expect(screen.getByText('Track b')).toBeTruthy();
        expect(screen.queryByText('Next track')).toBeNull();
        while ((now.pauseEndsAt ?? 0) - Date.now() > 4500) await advance(500);
        says('Music in');
        expect(ground()).toBe(colors.text);
    });

    it('tells a long rest from a short one', async () => {
        const { advance, settle } = await teacher({ settings: { restPattern: [10000, 60000], afterRest: 'sameTrack' } });
        await play();
        await advance(60000);
        await settle();
        says('Rest');
        await advance(700);
        await press('Start the music now');
        await advance(61000);
        await settle();
        says('Long rest');
        says('then same track');
    });

    it('makes a rest longer, and ends it', async () => {
        const { advance, settle } = await teacher();
        await play();
        await advance(60000);
        await settle();
        await advance(700);
        const before = now.pauseEndsAt ?? 0;
        await press('Rest 15 seconds longer');
        expect(now.pauseEndsAt).toBe(before + 15000);
        await press('Start the next track now');
        await advance(100);
        expect(now.phase).toBe('playing');
    });

    it('can stay paused after a rest, and has the tempo back then', async () => {
        const { advance, settle } = await teacher();
        await play();
        await advance(60000);
        await settle();
        // It would be for the track after the one that waits.
        expect(screen.queryByRole('button', { name: '2 BPM faster' })).toBeNull();
        await advance(1000);
        await press('Stay paused');
        await advance(60000);
        expect(now.phase).toBe('paused');
        says('Paused');
        expect(button('2 BPM faster')).toBeTruthy();
        await press('Play');
        await advance(100);
        expect(now.phase).toBe('playing');
        expect(screen.getByText('Track b')).toBeTruthy();
    });

    it('shows no time that is not true after Spotify stopped while the app slept', async () => {
        const { player, advance } = await teacher();
        await play();
        await advance(10000);
        player.state.isPaused = true;
        jest.setSystemTime(Date.now() + 10 * 60000);
        await advance(60000);
        expect(now.phase).toBe('paused');
        says('Paused');
        expect(within(panel()).queryByText(/\d:\d\d|then/)).toBeNull();
        await press('Play');
        await advance(1000);
        says('Playing');
        says('then 20 s rest');
    });

    it('drops a press on Next that lands on "+15 s", and the other way round', async () => {
        const { advance, settle } = await teacher();
        await play();
        await advance(60000);
        await settle();
        const taken = () => ['Rest 15 seconds longer', 'Stay paused'].map(name => button(name).parent!.props.pointerEvents);
        expect(taken()).toEqual(['none', 'none']);
        await advance(1000);
        expect(taken()).toEqual(['auto', 'auto']);
    });

    it('has another button for each: a finger that is down on one does not press the other', async () => {
        const { advance, settle } = await teacher({ settings: { afterRest: 'sameTrack' } });
        await play();
        await advance(5000);
        const next = button('Next track');
        await advance(55000);
        await settle();
        expect(now.phase).toBe('resting');
        const before = now.pauseEndsAt;
        // The one that was held is gone, and is not the one that is there now.
        expect(button('Rest 15 seconds longer')).not.toBe(next);
        await fireEvent.press(next);
        expect(now.pauseEndsAt).toBe(before);
    });

    it('still calls a short rest short when it was made longer', async () => {
        const { advance, settle } = await teacher({ settings: { restPattern: [20000, 30000] } });
        await play();
        await advance(60000);
        await settle();
        await advance(1000);
        await press('Rest 15 seconds longer');
        await advance(100);
        says('Rest');
    });

    it('promises no next track after one that Spotify plays by itself', async () => {
        const { advance, report } = await teacher({ settings: { timerMode: 'off' } });
        await act(async () => now.chooseTempo(128, source));
        await report({ isPaused: false, playbackPosition: 1000, track: { uri: 'spotify:track:other', name: 'Another', duration: 200000, artist: { name: 'Someone' } } });
        await advance(1000);
        expect(screen.getByText('Another')).toBeTruthy();
        expect(screen.queryByText('then next track')).toBeNull();
    });

    it('pauses, says so, and goes on', async () => {
        const { advance } = await teacher();
        await play();
        await advance(10000);
        await press('Pause');
        await advance(100);
        says('Paused');
        says('0:50');
        await press('Play');
        await advance(100);
        says('Playing');
    });

    it('goes to the next track', async () => {
        const { advance } = await teacher();
        await play();
        await advance(1000);
        await press('Next track');
        await advance(500);
        expect(screen.getByText('Track b')).toBeTruthy();
    });

    it('shows the time left of the track without a timer', async () => {
        const { advance, report, player } = await teacher({ settings: { timerMode: 'off' } });
        await play();
        await report(player.playerState());
        await advance(20000);
        says('then next track');
        expect(screen.getByLabelText(/^Playing\. Next track starts in [23]:\d\d$/)).toBeTruthy();
    });

    it('asks for another tempo for the tracks to come', async () => {
        const { advance } = await teacher();
        await play();
        await advance(1000);
        expect(screen.getByLabelText('Next tracks 128 to 133 BPM')).toBeTruthy();
        await press('2 BPM faster');
        await advance(1000);
        expect(now.tempo).toMatchObject({ mode: 'single', current: 130 });
        // The track that plays goes on.
        expect(screen.getByLabelText('128 BPM')).toBeTruthy();
        await press('2 BPM faster');
        await press('2 BPM faster');
        await advance(1000);
        expect(screen.getByLabelText(/^No tracks at 134 to 139 BPM/)).toBeTruthy();
    });

    it('says where a pattern is, without buttons for it', async () => {
        const { advance } = await teacher({ settings: { tempoMode: 'pattern', patternSteps: stepsFromTempos([128, 150]) } });
        await act(async () => {
            now.playShuffled(source, null);
            await jest.advanceTimersByTimeAsync(0);
        });
        await advance(1000);
        expect(screen.getByText('Step 1 of 2')).toBeTruthy();
        expect(screen.getByText('then 150–155')).toBeTruthy();
        expect(screen.queryByRole('button', { name: '2 BPM faster' })).toBeNull();
    });

    it('says the step that comes next, not one that is passed over', async () => {
        const tags = { ...NO_TAGS, tags: [{ id: 'e', name: 'Easy' }], tracks: { a: ['e'] } };
        const { advance } = await teacher({ tags, settings: { tempoMode: 'pattern', patternSteps: [{ count: 1, tempo: 128, tag: null }, { count: 1, tempo: null, tag: 'e' }] } });
        await act(async () => {
            now.playInOrder(source, null);
            await jest.advanceTimersByTimeAsync(0);
        });
        await advance(1000);
        expect(screen.getByLabelText('Next track: Track b, 130 BPM')).toBeTruthy();
        expect(screen.getByText('then 128–133')).toBeTruthy();
    });

    it('says the tag of the step, of the next track, and what comes after the step', async () => {
        const tags = { ...NO_TAGS, tags: [{ id: 'e', name: 'Easy' }, { id: 'h', name: 'Hard' }], tracks: { a: ['e'], b: ['e'], fast: ['h'] } };
        const { advance } = await teacher({ tags, settings: { tempoMode: 'pattern', patternSteps: [{ count: 2, tempo: 128, tag: 'e' }, { count: 1, tempo: 150, tag: 'h' }] } });
        await act(async () => {
            now.playInOrder(source, null);
            await jest.advanceTimersByTimeAsync(0);
        });
        await advance(1000);
        expect(screen.getByLabelText('128 BPM, Easy')).toBeTruthy();
        expect(screen.getByLabelText('Next track: Track b, 130 BPM, Easy')).toBeTruthy();
        expect(screen.getByText('Step 1 of 2 · track 1 of 2')).toBeTruthy();
        expect(screen.getByText('then 150 Hard')).toBeTruthy();
        await act(async () => { now.skipToNext(); });
        await advance(2000);
        expect(screen.getByText('Step 1 of 2 · track 2 of 2')).toBeTruthy();
        expect(screen.getByLabelText('Next track: Track fast, 150 BPM, Hard')).toBeTruthy();
    });

    it('says that the connection is lost, with one button to get it back', async () => {
        const { player, setApp, advance } = await teacher();
        await play();
        await advance(1000);
        player.fail('playUri', Object.assign(new Error('gone'), { code: 'CONNECTION_FAILED' }));
        await press('Next track');
        await setApp({ remoteConnected: false });
        await advance(10000);
        expect(screen.getByLabelText('Stopped. Lost the connection to Spotify.')).toBeTruthy();
        expect(button('Reconnect')).toBeTruthy();
        expect(screen.queryByRole('button', { name: 'Next track' })).toBeNull();
    });

    it('says which track could not be played, and tries again', async () => {
        const { player, advance } = await teacher();
        player.fail('playUri', new Error('Track is not available'));
        await play();
        expect(screen.getByLabelText("Stopped. Couldn't play Track a.")).toBeTruthy();
        player.succeed('playUri');
        await press('Try again');
        await advance(0);
        says('Playing');
    });
});

describe('the time in the teacher view', () => {
    it('is the clock until something else is chosen, and is kept', async () => {
        const { advance, unmount } = await teacher();
        expect(button(/^Clock, \d+[:.]\d\d$/)).toBeTruthy();
        await press(/^Clock/);
        await userEvent.setup({ advanceTimers: jest.advanceTimersByTimeAsync }).press(screen.getByRole('radio', { name: /^Class time/ }));
        expect(button(/^Class time, \d+ min$/)).toBeTruthy();
        expect(screen.queryByRole('radio')).toBeNull();
        await unmount();
        await teacher();
        await advance(0);
        expect(button(/^Class time/)).toBeTruthy();
    });

    it('can be nothing', async () => {
        await teacher();
        await press(/^Clock/);
        await userEvent.setup({ advanceTimers: jest.advanceTimersByTimeAsync }).press(screen.getByRole('radio', { name: 'Nothing' }));
        await press('Show the time');
        await press('Close');
        expect(screen.queryByRole('radio')).toBeNull();
    });
});

it("shows the cover and Spotify's logo in the teacher view", async () => {
    await teacher();
    const covered = { ...a, images: [{ url: 'https://i.scdn.co/a', width: 640 }] };
    await act(async () => {
        now.selectTrack(covered, { ...source, tracks: [covered, b] }, [b], 128, [covered, b]);
        await jest.advanceTimersByTimeAsync(0);
    });
    expect(screen.getByTestId('artwork-image', { includeHiddenElements: true }).props.source).toEqual({ uri: 'https://i.scdn.co/a' });
    expect(screen.getByTestId('spotify-logo')).toBeTruthy();
});
