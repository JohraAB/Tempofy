import React from 'react';
import { Alert } from 'react-native';
import { act, fireEvent, screen, userEvent } from '@testing-library/react-native';
import { track } from '../../engine/testing/harness';
import { giveSignal } from '../../helpers/signal';
import { NowPlayingContext } from '../../context/NowPlayingContext';
import { ScreenOptions, blur, navigation, renderScreen } from '../testing/harness';
import { RestPatternScreen } from '../RestPattern';
import { SettingScreen } from '../Settings';
import { TempoPatternScreen } from '../TempoPattern';

jest.mock('react-native/Libraries/Utilities/useWindowDimensions', () => ({ __esModule: true, default: jest.fn() }));
jest.mock('@react-native-async-storage/async-storage', () => jest.requireActual('@react-native-async-storage/async-storage/jest/async-storage-mock'));
jest.mock('../../context/SpotifyContext', () => ({ AppContext: jest.requireActual<typeof import('react')>('react').createContext({}) }));
jest.mock('@react-native-firebase/analytics', () => ({ getAnalytics: jest.fn(), logEvent: jest.fn() }));
jest.mock('@react-native-firebase/database', () => ({}));
// A phone that can turn Spotify down.
jest.mock('../../../modules/expo-audio-activity', () => ({
    isDuckingAvailable: true, duckOthers: jest.fn(), restoreOthers: jest.fn(), isAudioActivityAvailable: false, isAudioPlaying: () => false, playSound: jest.fn(),
}));
jest.mock('../../helpers/signal', () => ({ SIGNAL_MODES: ['off', 'sound', 'vibration', 'both'], giveSignal: jest.fn(), usableSignal: (mode: string) => mode, prepareSignal: jest.fn(async () => null) }));

const button = (name: string | RegExp) => screen.getByRole('button', { name });
const press = (name: string | RegExp) => userEvent.press(button(name));

beforeEach(() => {
    jest.clearAllMocks();
    jest.useFakeTimers({ advanceTimers: true });
});
afterEach(() => jest.useRealTimers());

describe('Settings', () => {
    const open = (options?: ScreenOptions) => renderScreen(<SettingScreen navigation={navigation} />, options);

    it('changes the intro, the outro and the tempo range', async () => {
        const { changed } = await open({ settings: { introSkipTime: 15000, outroSkipTime: 5000, bpmRange: 5 } });
        await press('Skip intro 5 seconds more');
        expect(changed).toHaveBeenLastCalledWith('introSkipTime', 20000);
        await press('Skip outro 5 seconds less');
        expect(changed).toHaveBeenLastCalledWith('outroSkipTime', 0);
        expect(screen.getByText('The end of a track is not skipped.')).toBeTruthy();
        await press('Tempo range 1 BPM more');
        expect(changed).toHaveBeenLastCalledWith('bpmRange', 6);
    });

    it('takes values stored by an older version as they are, also outside the limits', async () => {
        const { changed } = await open({ settings: { introSkipTime: 17300, outroSkipTime: 70000, bpmRange: 25 } });
        expect(screen.getByText('17.3 s', { includeHiddenElements: true })).toBeTruthy();
        expect(screen.getByText('70 s', { includeHiddenElements: true })).toBeTruthy();
        expect(changed).not.toHaveBeenCalled();
        await press('Skip outro 5 seconds less');
        expect(changed).toHaveBeenLastCalledWith('outroSkipTime', 60000);
        expect(button('Tempo range 1 BPM more')).toBeDisabled();
    });

    it('switches soft transitions off', async () => {
        const { changed } = await open();
        const toggle = screen.getByRole('switch', { name: 'Soft transitions' });
        expect(toggle.props.value).toBe(true);
        await act(async () => { fireEvent(toggle, 'valueChange', false); });
        expect(changed).toHaveBeenLastCalledWith('softTransitions', false);
    });

    it('opens the rest pattern', async () => {
        await open({ settings: { restPattern: [20000, 60000] } });
        await press('Rest pattern, 20, 60 s');
        expect(navigation.push).toHaveBeenCalledWith('RestPattern');
    });

    it('asks before it disconnects Spotify', async () => {
        const alert = jest.spyOn(Alert, 'alert').mockImplementation(() => {});
        const disconnect = jest.fn();
        await open({ app: { disconnect } });
        expect(screen.getByText('Connected · Premium')).toBeTruthy();
        expect(screen.queryByRole('button', { name: 'Reconnect' })).toBeNull();
        await press('Disconnect Spotify');
        expect(disconnect).not.toHaveBeenCalled();
        await act(async () => alert.mock.calls[0][2]?.find(item => item.text === 'Disconnect')?.onPress?.());
        expect(disconnect).toHaveBeenCalled();
    });

    it('leaves it to the mini-player to reconnect when the music stopped', async () => {
        jest.spyOn(console, 'log').mockImplementation(() => {});
        let start = () => {};
        const WithPlayer = () => {
            const { selectTrack } = React.useContext(NowPlayingContext);
            start = () => selectTrack(track('a'), { id: 'p1', name: 'Spin', tracks: [] }, []);
            return <SettingScreen navigation={navigation} />;
        };
        const { player, advance, setApp } = await renderScreen(<WithPlayer />);
        player.fail('playUri', Object.assign(new Error('gone'), { code: 'CONNECTION_FAILED' }));
        await act(async () => start());
        await advance(0);
        await setApp({ remoteConnected: false });
        expect(screen.getByText(/The Spotify app is asleep/)).toBeTruthy();
        expect(screen.queryByRole('button', { name: 'Reconnect' })).toBeNull();
    });

    it('wakes Spotify when it is asleep, and connects when nobody is signed in', async () => {
        const reconnect = jest.fn();
        const authenticate = jest.fn();
        const { setApp, advance } = await open({ app: { remoteConnected: false, reconnect, authenticate } });
        await press('Reconnect');
        expect(reconnect).toHaveBeenCalled();
        expect(button('Reconnect')).toBeBusy();
        await advance(1000);
        expect(button('Reconnect')).toBeEnabled();
        await setApp({ isConnected: false });
        await press('Connect Spotify');
        expect(authenticate).toHaveBeenCalled();
    });
});

describe('the tempo pattern', () => {
    const open = (tempoPattern: number[], params?: object) => renderScreen(
        <TempoPatternScreen navigation={navigation} route={{ params }} />,
        { settings: { tempoPattern } },
    );

    it('changes, adds and removes tempos, and keeps them once, when it closes', async () => {
        const { changed, unmount } = await open([150, 110]);
        await press('Tempo 1 5 BPM more');
        await press('Add a tempo');
        await press('Remove tempo 2');
        expect(screen.getByText('155 → 110, then again from the start.')).toBeTruthy();
        expect(changed).not.toHaveBeenCalled();
        await press('Done');
        expect(navigation.goBack).toHaveBeenCalled();
        await unmount();
        expect(changed.mock.calls).toEqual([['tempoPattern', [155, 110]]]);
    });

    it('keeps nothing when nothing was changed', async () => {
        const { changed, unmount } = await open([150, 110]);
        await unmount();
        expect(changed).not.toHaveBeenCalled();
    });

    it('has two tempos at least and six at most', async () => {
        await open([150, 110]);
        expect(button(/^Remove tempo 1\. A pattern needs at least 2/)).toBeDisabled();
        for (let count = 2; count < 6; count++) await press('Add a tempo');
        expect(screen.queryByRole('button', { name: 'Add a tempo' })).toBeNull();
        expect(screen.getByText('A pattern has at most 6.')).toBeTruthy();
    });

    it('takes a ready-made pattern', async () => {
        const { changed, unmount } = await open([150, 110]);
        await userEvent.press(screen.getByText('Pyramid · 110, 130, 150, 130'));
        await unmount();
        expect(changed).toHaveBeenCalledWith('tempoPattern', [110, 130, 150, 130]);
    });

    it('says how many tracks each tempo has', async () => {
        await open([150, 110], { tracks: [track('a', 150), track('b', 152)] });
        expect(screen.getByText('150 to 155 · 2 tracks')).toBeTruthy();
        expect(screen.getByText('No tracks, skipped')).toBeTruthy();
    });
});

describe('a pattern that is changed elsewhere while its editor is open', () => {
    const open = () => renderScreen(<RestPatternScreen navigation={navigation} />, { settings: { restPattern: [20000] } });

    it('is followed, and not put back', async () => {
        const { changed, setSetting, unmount } = await open();
        await blur();
        await setSetting('restPattern', [25000]);
        expect(screen.getByText('Every rest is 25 s.')).toBeTruthy();
        await unmount();
        expect(changed).not.toHaveBeenCalled();
    });

    it('is kept first when another screen opens on top', async () => {
        const { changed, unmount } = await open();
        await press('Rest 1 5 seconds more');
        await blur();
        expect(changed.mock.calls).toEqual([['restPattern', [25000]]]);
        await unmount();
        expect(changed).toHaveBeenCalledTimes(1);
    });
});

describe('the rest pattern', () => {
    const open = (restPattern: number[]) => renderScreen(<RestPatternScreen navigation={navigation} />, { settings: { restPattern } });

    it('is edited in seconds and kept in milliseconds', async () => {
        const { changed, unmount } = await open([20000]);
        expect(screen.getByText('Every rest is 20 s.')).toBeTruthy();
        expect(button(/^Remove rest 1\. A pattern needs at least 1/)).toBeDisabled();
        await press('Add a rest');
        await press('Rest 2 5 seconds more');
        await unmount();
        expect(changed.mock.calls).toEqual([['restPattern', [20000, 25000]]]);
    });
});

describe('the signal before a change', () => {
    it('is off at first, is chosen here, and can be tried', async () => {
        const { changed } = await renderScreen(<SettingScreen navigation={navigation} />);
        const choice = (name: string) => screen.getByRole('radio', { name });
        expect(choice('Off')).toBeChecked();
        expect(screen.queryByRole('button', { name: 'Try it now' })).toBeNull();

        await userEvent.press(choice('Both'));
        expect(changed).toHaveBeenCalledWith('signalMode', 'both');
        expect(giveSignal).not.toHaveBeenCalled();
        await press('Try it now');
        expect(giveSignal).toHaveBeenCalledWith('both');
    });

    it('is given with the mode that is chosen', async () => {
        const probe = { play: () => {} };
        const Probe = () => {
            const { playInOrder } = React.useContext(NowPlayingContext);
            probe.play = () => playInOrder({ id: 'p', name: 'P', tracks: [track('a'), track('b')] }, null);
            return null;
        };
        const { advance, setSetting } = await renderScreen(<Probe />, { settings: { timerMode: 'rest', autoSkipTime: 30000 } });
        await setSetting('signalMode', 'vibration');
        await act(async () => probe.play());
        await advance(26000);
        expect(giveSignal).toHaveBeenCalledTimes(1);
        expect(giveSignal).toHaveBeenCalledWith('vibration');
    });
});
