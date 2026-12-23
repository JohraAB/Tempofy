import React from 'react';
import { FlatList } from 'react-native';
import { act, fireEvent, screen, userEvent } from '@testing-library/react-native';
import { track } from '../../engine/testing/harness';
import { getPlaylistTracks } from '../../helpers/data';
import { ScreenOptions, navigation, renderScreen } from '../testing/harness';
import { TrackScreen } from '../Tracks';

jest.mock('react-native/Libraries/Utilities/useWindowDimensions', () => ({ __esModule: true, default: jest.fn() }));
jest.mock('@react-native-async-storage/async-storage', () => jest.requireActual('@react-native-async-storage/async-storage/jest/async-storage-mock'));
jest.mock('../../context/SpotifyContext', () => ({ AppContext: jest.requireActual<typeof import('react')>('react').createContext({}) }));
jest.mock('@react-native-firebase/analytics', () => ({ getAnalytics: jest.fn(), logEvent: jest.fn() }));
jest.mock('@react-native-firebase/database', () => ({}));
jest.mock('../../helpers/data', () => ({ getPlaylistTracks: jest.fn() }));

const mockedGet = getPlaylistTracks as jest.Mock;
const unknown = track('unknown', null);
const slow = track('slow', 110);
const mid = track('mid', 128);
const mid2 = track('mid2', 130);
const fast = track('fast', 150);
const all = [fast, mid2, unknown, mid, slow];

const route = { params: { parent: { id: 'p1', name: 'Thursday spin class' } } };
const open = (options?: ScreenOptions) => renderScreen(<TrackScreen route={route} navigation={navigation} />, options);

const button = (name: string | RegExp) => screen.getByRole('button', { name });
const press = (name: string | RegExp) => userEvent.setup({ advanceTimers: jest.advanceTimersByTimeAsync }).press(button(name));
const rows = () => screen.queryAllByRole('button', { name: /(\d+|no) BPM$/ }).map(row => /Track (\w+)/.exec(row.props.accessibilityLabel)?.[1]);

beforeEach(() => {
    jest.clearAllMocks();
    jest.useFakeTimers();
    jest.spyOn(console, 'log').mockImplementation(() => {});
    mockedGet.mockResolvedValue(all);
});
afterEach(() => jest.useRealTimers());

it('shows placeholders, then the tracks, slowest first', async () => {
    let finish: (tracks: unknown) => void = () => {};
    mockedGet.mockReturnValue(new Promise((resolve) => { finish = resolve; }));
    await open();
    expect(screen.getByText('Loading the tracks from Spotify')).toBeTruthy();
    await act(async () => finish(all));
    expect(rows()).toEqual(['unknown', 'slow', 'mid', 'mid2', 'fast']);
    expect(screen.getByText('5 tracks, slowest first')).toBeTruthy();
});

it('says what to do when loading fails, and loads again', async () => {
    mockedGet.mockRejectedValueOnce(new Error('Network request failed'));
    await open();
    expect(screen.getByText("Couldn't load the tracks")).toBeTruthy();
    await press('Try again');
    expect(rows()).toHaveLength(5);
});

it('says so when the playlist is empty', async () => {
    mockedGet.mockResolvedValue([]);
    await open();
    expect(screen.getByText('No tracks here yet')).toBeTruthy();
});

it('narrows the list to a tempo while it is pressed, and back to any tempo', async () => {
    const { advance } = await open();
    // From the tempo in the middle of the playlist.
    await press('2 BPM slower');
    expect(screen.getByLabelText('Only play tracks at 128 to 133 BPM')).toBeTruthy();
    expect(rows()).toEqual(['mid', 'mid2']);
    await advance(500);
    expect(rows().sort()).toEqual(['mid', 'mid2']);
    expect(screen.getByText(/^2 of 5 tracks, (slowest first|shuffled)$/)).toBeTruthy();
    await press('Any tempo');
    expect(screen.getByLabelText('Only play tracks at any tempo')).toBeTruthy();
    expect(rows()).toHaveLength(5);
});

it('moves by ten', async () => {
    await open();
    await press('10 BPM faster');
    expect(screen.getByLabelText('Only play tracks at 140 to 145 BPM')).toBeTruthy();
    await press('10 BPM slower');
    expect(screen.getByLabelText('Only play tracks at 130 to 135 BPM')).toBeTruthy();
});

it('says where the nearest tracks are when none has the tempo, and goes there', async () => {
    const { advance } = await open();
    await press('10 BPM faster');
    await advance(500);
    expect(screen.getByText('No tracks between 140 and 145 BPM')).toBeTruthy();
    expect(screen.queryByText('Timer')).toBeNull();
    await press('Go to 150 BPM');
    expect(rows()).toEqual(['fast']);
});

it('plays a row, then the rows under it', async () => {
    const { player, advance } = await open();
    await press(/^Track slow/);
    await advance(0);
    expect(player.calls).toEqual(['play slow', 'queue mid']);
    expect(button(/^Playing, Track slow/)).toBeTruthy();
});

it('plays from the top, at the tempo that was just pressed', async () => {
    const { player, advance } = await open();
    await press('2 BPM slower');
    await press('Play from the top');
    await advance(500);
    expect(player.calls).toEqual(['play mid', 'queue mid2']);
});

it('marks the current track while it is paused as paused', async () => {
    const { player, advance, report } = await open();
    await press(/^Track slow/);
    await advance(0);
    await report({ ...player.playerState()!, isPaused: true });
    expect(button(/^Paused, Track slow/)).toBeTruthy();
});

it('shows what changed in Spotify when the playing playlist is opened again', async () => {
    const { player, advance, setApp } = await open();
    await press('2 BPM slower');
    await advance(500);
    await press(/^Track mid,/);
    await advance(0);
    expect(player.callsOf('play')).toEqual(['play mid']);
    const added = track('added', 132);
    mockedGet.mockResolvedValue([fast, mid, slow, added]);
    // A new api: the list is loaded again.
    await setApp({ api: {} });
    expect(rows()).toEqual(['mid', 'added']);
});

it('lists and plays by a tempo that is corrected while the playlist plays', async () => {
    const { player, advance, setTempos } = await open();
    await press('2 BPM slower');
    await advance(500);
    await press(/^Track mid,/);
    await advance(0);
    await setTempos({ slow: { tempo: 129 }, mid2: { tempo: 90 } } as never);
    // mid2 is still in the queue.
    expect(rows().sort()).toEqual(['mid', 'mid2', 'slow']);
    // The tempo screen also changes the track itself, and then somebody else saves one.
    const saved = slow.tempo;
    slow.tempo = 129;
    await setTempos({ slow: { tempo: 129 }, mid2: { tempo: 90 }, other: { tempo: 100 } } as never);
    expect(rows().sort()).toEqual(['mid', 'mid2', 'slow']);
    await press(/^Play from/);
    await advance(0);
    expect(rows().sort()).toEqual(['mid', 'slow']);
    expect(player.callsOf('play').pop()).not.toBe('play mid2');
    slow.tempo = saved;
});

it('sorts by the saved tempos when they come while the tracks are loading', async () => {
    let finish: (tracks: unknown) => void = () => {};
    mockedGet.mockReturnValue(new Promise((resolve) => { finish = resolve; }));
    const { setTempos } = await open({ temposLoading: true });
    await setTempos({ fast: { tempo: 75 } } as never);
    await act(async () => finish([slow, fast, mid]));
    expect(rows()).toEqual(['fast', 'slow', 'mid']);
});

it('sorts again when the saved tempos come after the tracks', async () => {
    const { setTempos } = await open({ temposLoading: true });
    expect(rows()[4]).toBe('fast');
    await setTempos({ fast: { tempo: 75 } } as never);
    expect(rows()[1]).toBe('fast');
});

it('shuffles', async () => {
    const { player, advance } = await open();
    await press('Shuffle');
    await advance(0);
    expect(player.callsOf('play')).toHaveLength(1);
});

it('corrects the tempo of a row that is held, or by the action of a screen reader', async () => {
    await open();
    const row = button(/^Track mid,/);
    await fireEvent(row, 'longPress');
    expect(navigation.navigate).toHaveBeenLastCalledWith('Tempo', { parent: mid });
    navigation.navigate.mockClear();
    expect(row.props.accessibilityActions).toContainEqual({ name: 'correctBpm', label: 'Correct BPM' });
    await fireEvent(row, 'accessibilityAction', { nativeEvent: { actionName: 'correctBpm' } });
    expect(navigation.navigate).toHaveBeenLastCalledWith('Tempo', { parent: mid });
});

it('shows a tempo that was corrected since the list was loaded', async () => {
    await open({ tempos: { mid: { tempo: 126 } } as never });
    expect(button(/^Track mid, Artist, 126 BPM/)).toBeTruthy();
});

describe('with a tempo pattern', () => {
    const settings = { tempoMode: 'pattern', tempoPattern: [150, 110] } as const;

    it('lists the tracks in the order they are played, with their step', async () => {
        await open({ settings: { ...settings, tempoPattern: [150, 110] } });
        expect(rows()).toEqual(['fast', 'slow']);
        expect(button(/^Track slow, Tempo 2 · Artist/)).toBeTruthy();
        expect(screen.getByText('2 of 5 tracks, in pattern order')).toBeTruthy();
        await press('Edit the tempo pattern');
        expect(navigation.navigate).toHaveBeenCalledWith('TempoPattern', { tracks: expect.any(Array) });
    });

    it('goes on with the step after the row that was picked', async () => {
        const { player, advance } = await open({ settings: { ...settings, tempoPattern: [150, 110] } });
        await press(/^Track slow/);
        await advance(0);
        expect(player.calls).toEqual(['play slow', 'queue fast']);
    });

    it('says so when no track is at any of the tempos', async () => {
        await open({ settings: { ...settings, tempoPattern: [90, 200] } });
        expect(screen.getByText('No tracks at these tempos')).toBeTruthy();
    });

    it('is switched on and off here', async () => {
        const { changed } = await open();
        await userEvent.setup({ advanceTimers: jest.advanceTimersByTimeAsync }).press(screen.getByText('Tempo pattern'));
        expect(changed).toHaveBeenCalledWith('tempoMode', 'pattern');
    });
});

it('says that Play and Shuffle start over once something is on', async () => {
    const { advance } = await open();
    expect(screen.getByText('Shuffle')).toBeTruthy();
    expect(screen.queryByText('Play from top')).toBeNull();
    await press(/^Track slow/);
    await advance(0);
    expect(screen.getByText('Play from top')).toBeTruthy();
    expect(screen.getByText('Shuffle and restart')).toBeTruthy();
});

it('says in which order the tracks are', async () => {
    const order = jest.spyOn(Math, 'random').mockReturnValue(0);
    await open();
    expect(screen.getByText('5 tracks, slowest first')).toBeTruthy();
    await press('Shuffle');
    expect(rows()).not.toEqual(['unknown', 'slow', 'mid', 'mid2', 'fast']);
    expect(screen.getByText('5 tracks, shuffled')).toBeTruthy();
    order.mockRestore();
});

it('goes to the playing track once, when it opens', async () => {
    const { advance } = await open();
    const go = jest.spyOn(FlatList.prototype, 'scrollToIndex').mockImplementation(() => {});
    const list = () => screen.getByTestId('tracks');
    await press(/^Track mid2/);
    await advance(0);
    await fireEvent(list(), 'contentSizeChange', 390, 900);
    expect(go).toHaveBeenCalledTimes(1);
    // The row of the buttons comes first.
    expect(go).toHaveBeenCalledWith(expect.objectContaining({ index: 4 }));
    await fireEvent(list(), 'contentSizeChange', 390, 950);
    expect(go).toHaveBeenCalledTimes(1);
    go.mockRestore();
});

it('leaves the list alone once the user has moved it', async () => {
    const { advance } = await open();
    const go = jest.spyOn(FlatList.prototype, 'scrollToIndex').mockImplementation(() => {});
    await press(/^Track mid2/);
    await advance(0);
    await fireEvent(screen.getByTestId('tracks'), 'scrollBeginDrag');
    await fireEvent(screen.getByTestId('tracks'), 'contentSizeChange', 390, 900);
    expect(go).not.toHaveBeenCalled();
    go.mockRestore();
});

describe('the timer', () => {
    it('is set here: the kind, how long it plays, and one rest', async () => {
        const { changed } = await open({ settings: { timerMode: 'off' } });
        expect(screen.getByText('Plays the track to the end, then stops.')).toBeTruthy();
        await userEvent.setup({ advanceTimers: jest.advanceTimersByTimeAsync }).press(screen.getByText('Auto-rest'));
        expect(changed).toHaveBeenCalledWith('timerMode', 'rest');
        expect(screen.getByText('Plays 60 s, rests 20 s,\nthen the next track.')).toBeTruthy();
        await userEvent.setup({ advanceTimers: jest.advanceTimersByTimeAsync }).press(screen.getByRole('radio', { name: 'Same track' }));
        expect(changed).toHaveBeenLastCalledWith('afterRest', 'sameTrack');
        expect(screen.getByText('Plays 60 s, rests 20 s,\nthen the same track goes on.')).toBeTruthy();
        await press('Play 5 seconds more');
        expect(changed).toHaveBeenLastCalledWith('autoSkipTime', 65000);
        await press('Rest 5 seconds less');
        expect(changed).toHaveBeenLastCalledWith('restPattern', [15000]);
    });

    it('has no rests with Auto-skip', async () => {
        await open({ settings: { timerMode: 'skip', restPattern: [20000, 60000] } });
        expect(screen.getByText('Plays 60 s,\nthen the next track.')).toBeTruthy();
        expect(screen.getByRole('button', { name: 'Play 5 seconds more' })).toBeTruthy();
        expect(screen.queryByRole('button', { name: /Rest/ })).toBeNull();
        expect(screen.queryByRole('radio', { name: 'Same track' })).toBeNull();
    });

    it('shows a pattern of rests, to be changed on its own screen', async () => {
        await open({ settings: { restPattern: [20000, 20000, 60000] } });
        expect(screen.queryByRole('button', { name: 'Rest 5 seconds less' })).toBeNull();
        expect(screen.getByText('Plays 60 s, rests 20, 20, 60 s,\nthen the next track.')).toBeTruthy();
        await press('Rest pattern, 20, 20, 60 s');
        expect(navigation.navigate).toHaveBeenCalledWith('RestPattern');
    });
});

it('offers to reconnect in place of the controls when Spotify is lost', async () => {
    const { player, advance, setApp } = await open();
    player.fail('playUri', Object.assign(new Error('gone'), { code: 'CONNECTION_FAILED' }));
    await press(/^Track mid,/);
    await advance(0);
    await setApp({ remoteConnected: false });
    expect(screen.getByText('Lost the connection to Spotify')).toBeTruthy();
    // It is not playing, so no row says so.
    expect(screen.queryByRole('button', { name: /^Playing/ })).toBeNull();
    expect(screen.queryByText('Timer')).toBeNull();
    player.succeed('playUri');
    await press('Reconnect');
    await advance(0);
    expect(screen.getByText('Timer')).toBeTruthy();
});
