import React, { useState } from 'react';
import { Alert } from 'react-native';
import AsyncStorage from '@react-native-async-storage/async-storage';
import { act, fireEvent, screen, userEvent } from '@testing-library/react-native';
import { stepsFromTempos } from '../../engine/patterns';
import { track } from '../../engine/testing/harness';
import { getPlaylistTracks } from '../../helpers/data';
import { useCurrentRoute } from '../../navigation';
import { QueueContext } from '../../context/QueueContext';
import { captureSetup, parseSetups } from '../../helpers/setups';
import { defaultSettings } from '../../helpers/settings';
import { navigation as screenNavigation, renderScreen, ScreenOptions } from '../testing/harness';
import { ChangeSetupScreen } from '../ChangeSetup';
import { SaveSetupScreen } from '../SaveSetup';
import { SetupsScreen } from '../Setups';
import { TrackScreen } from '../Tracks';

jest.mock('react-native/Libraries/Utilities/useWindowDimensions', () => ({ __esModule: true, default: jest.fn() }));
jest.mock('@react-native-async-storage/async-storage', () => jest.requireActual('@react-native-async-storage/async-storage/jest/async-storage-mock'));
jest.mock('../../context/SpotifyContext', () => ({ AppContext: jest.requireActual<typeof import('react')>('react').createContext({}) }));
jest.mock('react-native-safe-area-context', () => jest.requireActual('react-native-safe-area-context/jest/mock').default);
jest.mock('@react-native-firebase/analytics', () => ({ getAnalytics: jest.fn(), logEvent: jest.fn() }));
jest.mock('@react-native-firebase/database', () => ({}));
jest.mock('../../navigation', () => ({ useCurrentRoute: jest.fn() }));
jest.mock('../../helpers/data', () => ({ getPlaylistTracks: jest.fn() }));

const all = [track('slow', 110), track('mid', 128), track('mid2', 130), track('fast', 150)];
const PARENT = { id: 'p1', name: 'Thursday class' };
const SCREENS: Record<string, React.ComponentType<any>> = {
    Tracks: TrackScreen, Setups: SetupsScreen, SaveSetup: SaveSetupScreen, ChangeSetup: ChangeSetupScreen,
};

/** The screens on top of each other, as in the app: those behind stay. */
const Stack = () => {
    const [stack, setStack] = useState<{ name: string; params: object }[]>([{ name: 'Tracks', params: { parent: PARENT } }]);
    const [navigation] = useState(() => ({
        ...screenNavigation,
        navigate: (name: string, params: object) => setStack(old => [...old, { name, params }]),
        goBack: () => setStack(old => old.slice(0, -1)),
    }));
    jest.mocked(useCurrentRoute).mockReturnValue(stack[stack.length - 1].name);
    return stack.map(({ name, params }, index) => {
        const Screen = SCREENS[name];
        return <Screen key={index} route={{ params }} navigation={navigation} />;
    });
};

const user = () => userEvent.setup({ advanceTimers: jest.advanceTimersByTimeAsync });
const button = (name: string | RegExp) => screen.getByRole('button', { name });
// A screen that is opened comes after the one it covers.
const press = async (name: string | RegExp) => {
    // Past the moment in which a double tap is not taken.
    await act(async () => { await jest.advanceTimersByTimeAsync(600); });
    return tap(name);
};
const tap = async (name: string | RegExp) => user().press(screen.getAllByRole('button', { name }).at(-1)!);
const stored = async () => parseSetups(await AsyncStorage.getItem('setups'));
const rows = () => screen.queryAllByRole('button', { name: /(\d+|no) BPM$/ }).map(row => /Track (\w+)/.exec(row.props.accessibilityLabel)?.[1]);

const base = { ...defaultSettings, autoSkipTime: 60000, restPattern: [20000] };
const children = { id: '1', name: 'Children 17:00', ...captureSetup({ ...base, timerMode: 'skip', autoSkipTime: 45000, bpmRange: 3 }, 128) };
const finals = { id: '2', name: 'Final rounds', ...captureSetup({ ...base, timerMode: 'rest', tempoMode: 'pattern', patternSteps: stepsFromTempos([150, 110]), restPattern: [20000, 60000], afterRest: 'sameTrack' }, null) };
const evening = { id: '3', name: 'Practice evening', ...captureSetup({ ...base, timerMode: 'off' }, null) };

const open = async (setups: object[] = [children, finals, evening], options: ScreenOptions = {}, lastUsed = {}) => {
    if (setups.length > 0) await AsyncStorage.setItem('setups', JSON.stringify({ setups, lastUsed }));
    return renderScreen(<Stack />, options);
};

beforeEach(async () => {
    await AsyncStorage.clear();
    jest.clearAllMocks();
    jest.useFakeTimers();
    jest.spyOn(console, 'log').mockImplementation(() => {});
    (getPlaylistTracks as jest.Mock).mockResolvedValue(all);
});
afterEach(() => {
    jest.useRealTimers();
    jest.restoreAllMocks();
});

it('changes class in two taps: the tempo, its range and the timer', async () => {
    const { settings } = await open();
    await press('Setups');
    await press(/^Children 17:00/);
    expect(settings()).toMatchObject({ tempoMode: 'single', bpmRange: 3, timerMode: 'skip', autoSkipTime: 45000 });
    // What it does not hold stays.
    expect(settings()).toMatchObject({ restPattern: [20000], introSkipTime: 15000 });
    expect(screen.queryByText('Tap one to use it. The music plays on.')).toBeNull();
    expect(screen.getByText('Setup: Children 17:00')).toBeTruthy();
    expect(screen.getByLabelText('Only play tracks at 128 to 131 BPM')).toBeTruthy();
    expect(rows()).toEqual(['mid', 'mid2']);
    expect((await stored()).lastUsed).toEqual({ p1: '1' });
});

it('leaves the music alone, and takes the next track from the new setup', async () => {
    const { player, advance } = await open();
    await press(/^Track slow/);
    await advance(0);
    const before = [...player.callsOf('play'), ...player.callsOf('pause')];
    await press('Setups');
    await press(/^Children 17:00/);
    await advance(1000);
    expect([...player.callsOf('play'), ...player.callsOf('pause')]).toEqual(before);
    expect(player.playerState()?.isPaused).toBe(false);
    await advance(60000);
    expect(player.callsOf('play').at(-1)).toBe('play mid');
});

it('loads a tempo pattern with its rests', async () => {
    const { settings } = await open();
    await press('Setups');
    await press(/^Final rounds/);
    expect(settings()).toMatchObject({ tempoMode: 'pattern', patternSteps: stepsFromTempos([150, 110]), timerMode: 'rest', restPattern: [20000, 60000], afterRest: 'sameTrack' });
    expect(screen.getByText('Setup: Final rounds')).toBeTruthy();
    expect(rows()).toEqual(['fast', 'slow']);
});

it('says the steps of a pattern with their tags, and that one is deleted', async () => {
    const steps = [{ count: 2, tempo: 128, tag: 'e' }, { count: 1, tempo: null, tag: 'x' }];
    const tagged = { id: '4', name: 'Tagged', ...captureSetup({ ...base, timerMode: 'off', tempoMode: 'pattern', patternSteps: steps }, null) };
    await open([tagged], { tags: { tags: [{ id: 'e', name: 'Easy' }], tracks: {}, gone: { x: 'Swing' } } });
    await press('Setups');
    expect(button(/^Tagged, Pattern 2 × 128 BPM Easy, then 1 × Swing \(deleted\), Timer off/)).toBeTruthy();
    await press('Change Tagged');
    expect(screen.getByText('2 × 128 BPM Easy, then 1 × Swing (deleted)')).toBeTruthy();
});

it('goes back to any tempo with a setup that has none', async () => {
    const { advance } = await open();
    await press('2 BPM faster');
    await advance(500);
    expect(rows()).not.toHaveLength(4);
    await press('Setups');
    await press(/^Practice evening/);
    expect(rows()).toHaveLength(4);
});

it('names the setup only while the settings are exactly that, without moving what is under it', async () => {
    const { setSetting } = await open();
    await press('Setups');
    await press(/^Children 17:00/);
    await press('2 BPM faster');
    expect(screen.queryByText(/^Setup: /)).toBeNull();
    // The title keeps the room of two lines.
    expect(screen.getByTestId('title-room', { includeHiddenElements: true })).toBeTruthy();
    await press('2 BPM slower');
    expect(screen.getByText('Setup: Children 17:00')).toBeTruthy();
    await setSetting('autoSkipTime', 50000);
    expect(screen.queryByText(/^Setup: /)).toBeNull();
});

it('marks the one in use and the one last used with the playlist, and loads neither by itself', async () => {
    const { settings } = await open([children, finals, evening], { settings: { timerMode: 'off' } }, { p1: '2', p2: '1' });
    expect(settings().tempoMode).toBe('single');
    await press('Setups');
    expect(button('Practice evening, in use, Any tempo, Timer off')).toBeSelected();
    expect(button(/^Final rounds.*, last used with this playlist$/)).not.toBeSelected();
    expect(button('Children 17:00, 128 to 131 BPM, Auto-skip: plays 45 s')).toBeTruthy();
});

it('saves the settings of now, with the tempo that was just pressed', async () => {
    await open([], { settings: { timerMode: 'skip' } });
    expect(screen.queryByTestId('title-room', { includeHiddenElements: true })).toBeNull();
    await press('2 BPM slower');
    await press('Setups');
    expect(screen.getByText('Change class in two taps')).toBeTruthy();
    await press('Save the current settings');
    expect(screen.getByText('128 to 133 BPM')).toBeTruthy();
    expect(button('Save')).toBeDisabled();
    await act(async () => fireEvent.changeText(screen.getByLabelText('Name'), ' Seniors '));
    await press('Save');
    expect(await stored()).toEqual({
        setups: [{ id: '1', name: 'Seniors', tempo: { mode: 'single', tempo: 128, range: 5 }, timer: { mode: 'skip', play: 60000 } }],
        lastUsed: { p1: '1' },
    });
    expect(button(/^Seniors, in use/)).toBeTruthy();
});

it('says so before it replaces a setup with the same name', async () => {
    await open([children, evening], { settings: { timerMode: 'off' } });
    await press('Setups');
    await press('Save the current settings');
    await act(async () => fireEvent.changeText(screen.getByLabelText('Name'), 'children 17:00'));
    expect(screen.getByText('You have a setup called Children 17:00. It gets these settings.')).toBeTruthy();
    // The key that closes the keyboard is not enough for that.
    await act(async () => fireEvent(screen.getByLabelText('Name'), 'submitEditing'));
    expect((await stored()).setups[0]).toEqual(children);
    await press('Replace it');
    expect((await stored()).setups).toEqual([{ ...evening, id: '1', name: 'children 17:00' }, evening]);
});

it('changes the name and the settings of a setup, and keeps that however the screen is left', async () => {
    await open([children, evening], { settings: { timerMode: 'off' } });
    await press('Setups');
    await press('Change Children 17:00');
    await act(async () => fireEvent.changeText(screen.getByLabelText('Name'), 'Children 18:00'));
    await press('Use the current settings instead');
    await press('Put the saved settings back');
    await press('Use the current settings instead');
    await press('Back to the setups');
    expect((await stored()).setups).toEqual([{ ...evening, id: '1', name: 'Children 18:00' }, evening]);
});

it('has nothing to replace when the settings are the same', async () => {
    await open([evening], { settings: { timerMode: 'off' } });
    await press('Setups');
    await press('Change Practice evening');
    expect(button('Use the current settings instead')).toBeDisabled();
    expect(screen.getByText('These are the current settings.')).toBeTruthy();
    await press('Done');
    expect(await stored()).toEqual({ setups: [evening], lastUsed: {} });
});

it('asks before it deletes, and a changed name does not bring it back', async () => {
    const alert = jest.spyOn(Alert, 'alert').mockImplementation(() => {});
    await open();
    await press('Setups');
    await press('Change Final rounds');
    await act(async () => fireEvent.changeText(screen.getByLabelText('Name'), 'Finals'));
    await press('Delete this setup');
    expect((await stored()).setups).toHaveLength(3);
    await act(async () => alert.mock.calls[0][2]?.find(({ text }) => text === 'Delete')?.onPress?.());
    expect((await stored()).setups).toEqual([children, evening]);
    expect(screen.queryByRole('button', { name: /^Final/ })).toBeNull();
});

it('does not save over setups that could not be read', async () => {
    await AsyncStorage.setItem('setups', JSON.stringify({ setups: [children] }));
    const getItem = AsyncStorage.getItem as jest.Mock;
    const real = getItem.getMockImplementation();
    getItem.mockImplementation(key => (key === 'setups' ? Promise.reject(new Error('locked')) : Promise.resolve(null)));
    await renderScreen(<Stack />);
    await press('Setups');
    expect(screen.queryByRole('button', { name: 'Save the current settings' })).toBeNull();
    getItem.mockImplementation(real);
    await press('Try again');
    expect(button(/^Children 17:00/)).toBeTruthy();
});

it('says so when a setup could not be saved', async () => {
    const alert = jest.spyOn(Alert, 'alert').mockImplementation(() => {});
    await open([]);
    (AsyncStorage.setItem as jest.Mock).mockRejectedValueOnce(new Error('full'));
    await press('Setups');
    await press('Save the current settings');
    await act(async () => fireEvent.changeText(screen.getByLabelText('Name'), 'Seniors'));
    await press('Save');
    expect(alert).toHaveBeenCalledWith('Not saved on the phone', expect.any(String));
    expect(button(/^Seniors/)).toBeTruthy();
});

it('has a row of its own with large text, where the name of the setup fits', async () => {
    await open([children, evening], { fontScale: 2, settings: { timerMode: 'off' } });
    await press('Setups, in use: Practice evening');
    await press(/^Children 17:00/);
    expect(button('Setups, in use: Children 17:00')).toBeTruthy();
    await press('2 BPM faster');
    expect(button('Setups')).toBeTruthy();
    expect(screen.queryByTestId('title-room', { includeHiddenElements: true })).toBeNull();
});

it('does not take the second tap of a double tap on the screen it comes back to', async () => {
    const { player, settings } = await open();
    await press('Setups');
    await press('Save the current settings');
    await act(async () => fireEvent.changeText(screen.getByLabelText('Name'), 'Seniors'));
    await press('Save');
    await tap(/^Children 17:00/);
    expect(settings().timerMode).toBe('rest');
    await press(/^Children 17:00/);
    expect(settings().timerMode).toBe('skip');
    await tap(/^Track mid,/);
    await tap('Play from top');
    expect(player.calls).toEqual([]);
    await press('Play from top');
    expect(player.callsOf('play')).toEqual(['play mid']);
});

it('keeps what was queued when no track fits the setup', async () => {
    // At 150, with the range of the setup before it, there is one.
    const strict = { ...finals, tempo: { mode: 'single', tempo: 148, range: 1 } };
    const next: { queue: string[] } = { queue: [] };
    const Queue = () => {
        const { queue } = React.useContext(QueueContext);
        React.useEffect(() => { next.queue = queue.map(({ id }) => id); });
        return null;
    };
    await AsyncStorage.setItem('setups', JSON.stringify({ setups: [children, strict] }));
    const { advance } = await renderScreen(<><Stack /><Queue /></>);
    await press('Setups');
    await press(/^Children 17:00/);
    await press(/^Track mid,/);
    await advance(0);
    const before = next.queue;
    expect(before[0]).toBe('mid2');
    await press('Setups');
    await press(/^Final rounds/);
    expect(screen.getByText('No tracks between 148 and 149 BPM')).toBeTruthy();
    expect(next.queue).toEqual(before);
});

describe('a setup that was saved with a dance in 5.0', () => {
    const old = (dance: string, bars: number) => ({ ...evening, id: '4', name: 'Old class', tempo: { mode: 'dance', dance, bars, halfDouble: true } });

    it('opens as one tempo with the same tracks, beside the other setups', async () => {
        const { settings } = await open([children, old('chaChaCha', 30), evening]);
        await press('Setups');
        expect(screen.getByRole('button', { name: /^Old class.*120 to 128 BPM/ })).toBeTruthy();
        expect(screen.getByRole('button', { name: /^Children 17:00/ })).toBeTruthy();
        await press(/^Old class/);
        expect(settings()).toMatchObject({ tempoMode: 'single', bpmRange: 8, timerMode: 'off' });
        expect(rows()).toEqual(['mid']);
        expect(screen.getByText('Setup: Old class')).toBeTruthy();
        expect(screen.getByLabelText('Only play tracks at 120 to 128 BPM')).toBeTruthy();
        // It is stored as what it is now.
        expect(JSON.parse((await AsyncStorage.getItem('setups'))!).setups.map(({ tempo }: { tempo: object }) => tempo))
            .toEqual([children.tempo, { mode: 'single', tempo: 120, range: 8 }, evening.tempo]);
    });

    it('says where the nearest tracks are when the playlist has none at that tempo', async () => {
        await open([old('waltz', 28)]);
        await press('Setups');
        await press(/^Old class/);
        expect(screen.getByText('No tracks between 84 and 90 BPM')).toBeTruthy();
        await press('Go to 110 BPM');
        expect(rows()).toEqual(['slow']);
    });
});

it('is quiet about it when only the mark of the last one used could not be saved', async () => {
    const alert = jest.spyOn(Alert, 'alert').mockImplementation(() => {});
    await open();
    await press('Setups');
    (AsyncStorage.setItem as jest.Mock).mockRejectedValue(new Error('full'));
    await press(/^Children 17:00/);
    (AsyncStorage.setItem as jest.Mock).mockReset();
    expect(alert).not.toHaveBeenCalled();
});

it('waits for the tracks', async () => {
    (getPlaylistTracks as jest.Mock).mockResolvedValue([]);
    await open();
    expect(button('Setups')).toBeDisabled();
});
