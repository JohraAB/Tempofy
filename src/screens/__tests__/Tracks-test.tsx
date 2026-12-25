import React from 'react';
import { FlatList, Linking, StyleSheet } from 'react-native';
import AsyncStorage from '@react-native-async-storage/async-storage';
import { act, fireEvent, screen, userEvent, within } from '@testing-library/react-native';
import { stepsFromTempos } from '../../engine/patterns';
import { track } from '../../engine/testing/harness';
import { getPlaylistTracks } from '../../helpers/data';
import { ScreenOptions, navigation, renderScreen, setWindow } from '../testing/harness';
import { NowPlayingBar } from '../../components/NowPlayingBar';
import { NowPlayingContext } from '../../context/NowPlayingContext';
import { TrackScreen } from '../Tracks';

jest.mock('react-native/Libraries/Utilities/useWindowDimensions', () => ({ __esModule: true, default: jest.fn() }));
jest.mock('@react-native-async-storage/async-storage', () => jest.requireActual('@react-native-async-storage/async-storage/jest/async-storage-mock'));
jest.mock('../../context/SpotifyContext', () => ({ AppContext: jest.requireActual<typeof import('react')>('react').createContext({}) }));
jest.mock('react-native-safe-area-context', () => jest.requireActual('react-native-safe-area-context/jest/mock').default);
jest.mock('@react-native-firebase/analytics', () => ({ getAnalytics: jest.fn(), logEvent: jest.fn() }));
jest.mock('@react-native-firebase/database', () => ({}));
jest.mock('../../helpers/data', () => ({ getPlaylistTracks: jest.fn() }));

const mockedGet = getPlaylistTracks as jest.Mock;
const unknown = track('unknown', null);
const slow = track('slow', 110);
const mid = track('mid', 128);
const mid2 = track('mid2', 130);
const fast = track('fast', 150);
const all = [unknown, slow, mid, mid2, fast];

const route = { params: { parent: { id: 'p1', name: 'Thursday spin class' } } };
const open = (options?: ScreenOptions) => renderScreen(<TrackScreen route={route} navigation={navigation} />, options);

const button = (name: string | RegExp) => screen.getByRole('button', { name });
const press = (name: string | RegExp) => userEvent.setup({ advanceTimers: jest.advanceTimersByTimeAsync }).press(button(name));
const rows = () => screen.queryAllByRole('button', { name: /(\d+|no) BPM$/ }).map(row => /Track (\w+)/.exec(row.props.accessibilityLabel)?.[1]);

beforeEach(async () => {
    jest.clearAllMocks();
    // The tags of the test before.
    await AsyncStorage.clear();
    jest.useFakeTimers();
    jest.spyOn(console, 'log').mockImplementation(() => {});
    mockedGet.mockResolvedValue(all);
});
afterEach(() => jest.useRealTimers());

it('shows placeholders, then the tracks, in the order of the playlist', async () => {
    let finish: (tracks: unknown) => void = () => {};
    mockedGet.mockReturnValue(new Promise((resolve) => { finish = resolve; }));
    await open();
    expect(screen.getByText('Loading the tracks from Spotify')).toBeTruthy();
    await act(async () => finish(all));
    expect(rows()).toEqual(['unknown', 'slow', 'mid', 'mid2', 'fast']);
    expect(screen.getByText('5 tracks')).toBeTruthy();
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
    expect(screen.getByText('2 of 5 tracks')).toBeTruthy();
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

it.each([[320, 1, 'row'], [390, 1, 'row'], [1024, 1, 'row'], [390, 1.8, 'column']])('has two ways to choose the tempo that share the whole width (%s wide, text %s)', async (width, fontScale, direction) => {
    await open({ fontScale });
    await act(async () => setWindow({ width, fontScale }));
    const choice = screen.getByLabelText('Tempo mode');
    const options = within(choice).getAllByRole('radio');
    expect(options.map(option => option.props.accessibilityLabel)).toEqual(['One tempo', 'Pattern']);
    expect(StyleSheet.flatten(choice.props.style).flexDirection).toBe(direction);
    // Beside each other they are equally wide; under each other each has a line of its own.
    expect(options.map(option => StyleSheet.flatten(option.props.style).flex)).toEqual(direction === 'row' ? [1, 1] : [0, 0]);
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
    await press('Play from top');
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
    await advance(500);
    await press(/^Play from/);
    await advance(0);
    expect(rows().sort()).toEqual(['mid', 'slow']);
    expect(player.callsOf('play').pop()).not.toBe('play mid2');
    slow.tempo = saved;
});

it('has the order of the playlist, also at a tempo and when the saved tempos come later', async () => {
    mockedGet.mockResolvedValue([fast, mid2, unknown, mid, slow]);
    const { player, advance, setTempos } = await open({ temposLoading: true });
    expect(rows()).toEqual(['fast', 'mid2', 'unknown', 'mid', 'slow']);
    expect(screen.getByText('5 tracks')).toBeTruthy();
    await setTempos({ fast: { tempo: 75 } } as never);
    expect(rows()).toEqual(['fast', 'mid2', 'unknown', 'mid', 'slow']);
    await press('2 BPM slower');
    await advance(500);
    // What its middle tempo leaves.
    expect(screen.getByText(/^2 of 5 tracks$/)).toBeTruthy();
    expect(rows()).toEqual(['mid2', 'mid']);
    await press('Play from top');
    await advance(500);
    expect(player.calls).toEqual(['play mid2', 'queue mid']);
    await press('Any tempo');
    expect(rows()).toEqual(['fast', 'mid2', 'unknown', 'mid', 'slow']);
});

it('shuffles', async () => {
    const { player, advance } = await open();
    await press('Shuffle');
    await advance(0);
    expect(player.callsOf('play')).toHaveLength(1);
});

it('opens the tags and the tempo of a row that is held, or by the action of a screen reader', async () => {
    await open();
    const row = button(/^Track mid,/);
    await fireEvent(row, 'longPress');
    expect(navigation.navigate).toHaveBeenLastCalledWith('Tempo', { parent: mid });
    navigation.navigate.mockClear();
    expect(row.props.accessibilityActions).toContainEqual({ name: 'tagsAndBpm', label: 'Tags and BPM' });
    await fireEvent(row, 'accessibilityAction', { nativeEvent: { actionName: 'tagsAndBpm' } });
    expect(navigation.navigate).toHaveBeenLastCalledWith('Tempo', { parent: mid });
});

describe('tags', () => {
    const tags = {
        tags: [{ id: 'easy', name: 'Easy' }, { id: 'blues', name: 'Blues' }, { id: 'jazz', name: 'Jazz', parent: 'blues' }, { id: 'last', name: 'Last dance' }],
        tracks: { mid: ['last', 'jazz', 'easy'], slow: ['jazz'] },
        gone: {},
    };

    it('stand on the rows, two at most, and are all read out', async () => {
        await open({ tags });
        const row = within(button('Track mid, Artist, tagged Easy, Blues/Jazz, Last dance, 128 BPM'));
        expect(row.getAllByTestId('tag-chip')).toHaveLength(2);
        expect(row.getByText('Easy')).toBeTruthy();
        expect(row.getByText('Blues')).toBeTruthy();
        expect(row.getByText('/Jazz')).toBeTruthy();
        expect(row.getByText('+1')).toBeTruthy();
        expect(within(button('Track slow, Artist, tagged Blues/Jazz, 110 BPM')).queryByText(/^\+/)).toBeNull();
        expect(within(button('Track fast, Artist, 150 BPM')).queryByTestId('tag-chip')).toBeNull();
    });

    it('are one and a number where two names would be cut', async () => {
        await open({ tags, window: { width: 320 }, settings: { tempoMode: 'pattern', patternSteps: stepsFromTempos([128, 110]) } });
        const row = within(button(/^Track mid,/));
        expect(row.getAllByTestId('tag-chip')).toHaveLength(1);
        expect(row.getByText('+2')).toBeTruthy();
    });

    it('come after the step in a pattern', async () => {
        await open({ tags, settings: { tempoMode: 'pattern', patternSteps: stepsFromTempos([150, 110]) } });
        const row = button('Track slow, Step 2 · Artist, tagged Blues/Jazz, 110 BPM');
        expect(within(row).getByText('Step 2 ·')).toBeTruthy();
    });

    it.each([[390, 1], [320, 1], [390, 2], [1376, 1]])('can be put on from beside the count, %i wide with text of %i', async (width, fontScale) => {
        await open({ fontScale, window: { width } });
        await press('Tag tracks');
        expect(navigation.navigate).toHaveBeenLastCalledWith('TagTracks', { parent: { id: 'p1', name: 'Thursday spin class' }, tracks: all });
    });
});

it('shows a tempo that was corrected since the list was loaded', async () => {
    await open({ tempos: { mid: { tempo: 126 } } as never });
    expect(button(/^Track mid, Artist, 126 BPM/)).toBeTruthy();
});

describe('with a tempo pattern', () => {
    const settings = { tempoMode: 'pattern', patternSteps: stepsFromTempos([150, 110]) } as const;

    it('says the step in the mini-player', async () => {
        const steps = [{ count: 2, tempo: 128, tag: null }, { count: 1, tempo: 150, tag: null }];
        const { advance } = await renderScreen(<><TrackScreen route={route} navigation={navigation} /><NowPlayingBar /></>, { settings: { ...settings, patternSteps: steps } });
        await press(/^Track mid,/);
        await advance(500);
        expect(screen.getByText(/ · Step 1, 1 of 2$/)).toBeTruthy();
    });

    it('lists the tracks in the order they are played, with their step', async () => {
        await open({ settings: { ...settings, patternSteps: stepsFromTempos([150, 110]) } });
        expect(rows()).toEqual(['fast', 'slow']);
        expect(button(/^Track slow, Step 2 · Artist/)).toBeTruthy();
        expect(screen.getByText('2 of 5 tracks, in pattern order')).toBeTruthy();
        await press('Edit the pattern');
        expect(navigation.navigate).toHaveBeenCalledWith('TempoPattern', { tracks: expect.any(Array) });
    });

    it('goes on with the step after the row that was picked', async () => {
        const { player, advance } = await open({ settings: { ...settings, patternSteps: stepsFromTempos([150, 110]) } });
        await press(/^Track slow/);
        await advance(0);
        expect(player.calls).toEqual(['play slow', 'queue fast']);
    });

    it('plays and lists by the tags of the user', async () => {
        const { player, advance } = await open({
            settings: { tempoMode: 'pattern', patternSteps: [{ count: 1, tempo: null, tag: 'easy' }, { count: 1, tempo: 110, tag: null }] },
            tags: { tags: [{ id: 'easy', name: 'Easy' }, { id: 'sub', name: 'Sub', parent: 'easy' }], tracks: { mid: ['sub'] }, gone: {} },
        });
        expect(rows()).toEqual(['mid', 'slow']);
        await press(/^Track slow/);
        await advance(0);
        expect(player.calls).toEqual(['play slow', 'queue mid']);
    });

    it('says so when no track is at any of the tempos', async () => {
        await open({ settings: { ...settings, patternSteps: stepsFromTempos([90, 200]) } });
        expect(screen.getByText('No tracks for this pattern')).toBeTruthy();
    });

    it('is switched on and off here', async () => {
        const { changed } = await open();
        await userEvent.setup({ advanceTimers: jest.advanceTimersByTimeAsync }).press(screen.getByRole('radio', { name: 'Pattern' }));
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

it('keeps the place of a track that is corrected into the tempo', async () => {
    const { advance, setTempos } = await open();
    await press('2 BPM slower');
    await advance(500);
    await setTempos({ slow: { tempo: 129 }, unknown: { tempo: 133 } } as never);
    expect(rows()).toEqual(['unknown', 'slow', 'mid', 'mid2']);
});

describe('Play and Shuffle', () => {
    const inList = (name: string) => within(screen.getByTestId('tracks')).queryByRole('button', { name });

    it('are under the list, in reach wherever that is scrolled to', async () => {
        const { advance } = await open();
        for (const name of ['Play from top', 'Shuffle']) {
            expect(button(name)).toBeEnabled();
            expect(inList(name)).toBeNull();
        }
        await press(/^Track slow/);
        await advance(0);
        expect(button('Play from top')).toBeEnabled();
        expect(button('Shuffle and restart')).toBeEnabled();
        expect(inList('Shuffle and restart')).toBeNull();
    });

    it.each([[390, 1, 'row'], [375, 1, 'row'], [320, 1, 'column'], [390, 1.6, 'column']])('keep their full names, on as many lines when something starts (%s wide, text %s)', async (width, fontScale, direction) => {
        const { advance, setSetting } = await open({ fontScale });
        setWindow({ width, fontScale });
        await setSetting('bpmRange', 6);
        const layout = () => StyleSheet.flatten(button('Play from top').parent!.props.style).flexDirection;
        expect(layout()).toBe(direction);
        await press(/^Track slow/);
        await advance(0);
        expect(screen.getByText('Play from top')).toBeTruthy();
        expect(screen.getByText('Shuffle and restart')).toBeTruthy();
        expect(layout()).toBe(direction);
    });

    it('take no press in the moment they come, where "Any tempo" was pressed', async () => {
        const { player, advance } = await open();
        await press(/^Track slow/);
        await press('10 BPM faster');
        await advance(500);
        expect(screen.queryByRole('button', { name: 'Shuffle and restart' })).toBeNull();
        const before = player.callsOf('play').length;
        await press(/^Any tempo, all/);
        await press('Shuffle and restart');
        await press('Play from top');
        await advance(499);
        expect(player.callsOf('play')).toHaveLength(before);
        await advance(1);
        await press('Shuffle and restart');
        await advance(0);
        expect(player.callsOf('play')).toHaveLength(before + 1);
    });

    it('take no press in the moment the mini-player moves them up', async () => {
        const { player, advance } = await open();
        await press('Play from top');
        await press('Shuffle and restart');
        await advance(0);
        expect(player.callsOf('play')).toHaveLength(1);
    });

    it('take no press in the moment "Try again" above the mini-player comes or goes', async () => {
        const { player, advance } = await renderScreen(<><TrackScreen route={route} navigation={navigation} /><NowPlayingBar /></>);
        await press(/^Track slow/);
        await advance(500);
        player.fail('playUri', new Error('No'));
        await press('Play from top');
        await advance(0);
        expect(screen.getByText('Try again')).toBeTruthy();
        const plays = () => player.callsOf('play').length;
        const before = plays();
        await press('Shuffle and restart');
        await userEvent.setup({ advanceTimers: jest.advanceTimersByTimeAsync }).press(screen.getByText('Try again'));
        expect(plays()).toBe(before);
        await advance(500);
        player.succeed('playUri');
        await userEvent.setup({ advanceTimers: jest.advanceTimersByTimeAsync }).press(screen.getByText('Try again'));
        expect(screen.queryByText('Try again')).toBeNull();
        await press('Shuffle and restart');
        await advance(0);
        expect(plays()).toBe(before + 1);
    });

    it('stay, but do nothing, while the slider is where no track is', async () => {
        const { advance } = await open();
        await press('10 BPM faster');
        // Not settled yet.
        expect(button('Shuffle')).toBeDisabled();
        expect(button('Play from top')).toBeDisabled();
        await advance(500);
        expect(screen.queryByRole('button', { name: 'Shuffle' })).toBeNull();
    });

    it('make room for what to do when no track has the tempo', async () => {
        await open({ settings: { tempoMode: 'pattern', patternSteps: stepsFromTempos([70, 80]) } });
        expect(screen.queryByRole('button', { name: 'Shuffle' })).toBeNull();
        expect(screen.getByText('Edit the pattern')).toBeTruthy();
    });
});

it('stays shuffled, and says so, through picks and tempos until Play in order', async () => {
    const order = jest.spyOn(Math, 'random').mockReturnValue(0);
    const { player, advance } = await open();
    expect(screen.getByText('5 tracks')).toBeTruthy();
    await press('Shuffle');
    await advance(500);
    const shuffled = rows();
    expect(shuffled).not.toEqual(['unknown', 'slow', 'mid', 'mid2', 'fast']);
    expect(screen.getByText('5 tracks, shuffled')).toBeTruthy();
    await press(/^(Track|Playing\W+Track) mid2/);
    await advance(500);
    expect(rows()).toEqual(shuffled);
    expect(screen.getByText('5 tracks, shuffled')).toBeTruthy();
    // While it is pressed, and once it has settled.
    await press('2 BPM slower');
    const narrowed = shuffled.filter(id => id === 'mid' || id === 'mid2');
    expect(rows()).toEqual(narrowed);
    await advance(500);
    expect(rows()).toEqual(narrowed);
    expect(screen.getByText('2 of 5 tracks, shuffled')).toBeTruthy();
    await press('Any tempo');
    expect(rows()).toEqual(shuffled);
    await press('Play in order');
    await advance(500);
    expect(rows()).toEqual(['unknown', 'slow', 'mid', 'mid2', 'fast']);
    expect(screen.getByText('5 tracks')).toBeTruthy();
    expect(player.callsOf('play').pop()).toBe('play unknown');
    expect(screen.getByText('Play from top')).toBeTruthy();
    order.mockRestore();
});

describe('opened while one of its tracks plays', () => {
    const go = jest.spyOn(FlatList.prototype, 'scrollToIndex');
    const goAbout = jest.spyOn(FlatList.prototype, 'scrollToOffset');
    afterAll(() => {
        go.mockRestore();
        goAbout.mockRestore();
    });

    const openPlaying = async (picked: typeof slow, options?: ScreenOptions) => {
        go.mockReset();
        goAbout.mockReset();
        let show = () => {};
        const Later = () => {
            const { selectTrack } = React.useContext(NowPlayingContext);
            const [shown, setShown] = React.useState(false);
            show = () => {
                selectTrack(picked, { id: 'p1', name: 'Thursday spin class', tracks: all }, [], null, [unknown, slow, mid, mid2, fast]);
                setShown(true);
            };
            return shown ? <TrackScreen route={route} navigation={navigation} /> : null;
        };
        const ctx = await renderScreen(<Later />, options);
        await act(async () => show());
        await ctx.advance(0);
        const list = () => screen.getByTestId('tracks');
        const measured = async () => {
            await fireEvent(screen.getByTestId('list-count'), 'layout', { nativeEvent: { layout: { height: 44 } } });
            await fireEvent(list(), 'contentSizeChange', 390, 900);
        };
        return { ...ctx, list, measured };
    };

    it('goes to that track once, under the count', async () => {
        const { measured } = await openPlaying(mid2);
        await measured();
        // The row with the count comes first.
        expect(go.mock.calls).toEqual([[{ index: 4, viewOffset: 44, animated: false }]]);
        await measured();
        expect(go).toHaveBeenCalledTimes(1);
    });

    it('stays at the top when it is the first one', async () => {
        const { measured } = await openPlaying(unknown);
        await measured();
        expect(go).not.toHaveBeenCalled();
    });

    it('goes on in steps when that row is not there yet, until the user moves the list', async () => {
        const { advance, list, measured } = await openPlaying(fast);
        go.mockImplementation(() => {
            list().props.onScrollToIndexFailed?.({ index: 5, averageItemLength: 60, highestMeasuredFrameIndex: 3 });
        });
        await measured();
        expect(goAbout).toHaveBeenCalledWith({ offset: 180, animated: false });
        await advance(100);
        expect(go).toHaveBeenCalledTimes(2);
        await fireEvent(list(), 'scrollBeginDrag');
        await advance(1000);
        expect(go).toHaveBeenCalledTimes(2);
    });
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
        expect(screen.getByText('Plays each track to its end,\nthen the next track.')).toBeTruthy();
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
        expect(screen.getByText('Plays 60 s, rests 20, 20, 60 s in turn,\nthen the next track.')).toBeTruthy();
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
    expect(screen.getByText(/^Playback has stopped/)).toBeTruthy();
    // Outside the list, so that scrolling does not take it away.
    expect(within(screen.getByTestId('tracks')).queryByText('Reconnect')).toBeNull();
    expect(screen.getByTestId('tracks').props.stickyHeaderIndices).toEqual([0]);
    expect(screen.queryByRole('button', { name: 'Play from top' })).toBeNull();
    player.succeed('playUri');
    await press('Reconnect');
    await advance(0);
    expect(screen.getByText('Timer')).toBeTruthy();
    // The controls come first again.
    expect(screen.getByTestId('tracks').props.stickyHeaderIndices).toEqual([1]);
});

it.each([[1, 844, 1], [1.6, 844, 0], [1, 390, 0]])('offers to reconnect also when the tracks cannot be loaded, in few words where there is little room (text %s, %s high)', async (fontScale, height, messages) => {
    mockedGet.mockRejectedValue(new Error('Network request failed'));
    let start = () => {};
    const WithPlayer = () => {
        const { selectTrack } = React.useContext(NowPlayingContext);
        start = () => selectTrack(mid, { id: 'p2', name: 'Other', tracks: all }, []);
        return <TrackScreen route={route} navigation={navigation} />;
    };
    const { player, advance, setApp } = await renderScreen(<WithPlayer />, { fontScale });
    player.fail('playUri', Object.assign(new Error('gone'), { code: 'CONNECTION_FAILED' }));
    setWindow({ fontScale, height });
    await act(async () => start());
    await advance(0);
    await setApp({ remoteConnected: false });
    expect(screen.getByText("Couldn't load the tracks")).toBeTruthy();
    expect(button('Reconnect')).toBeTruthy();
    expect(screen.queryAllByText(/^Playback has stopped/)).toHaveLength(messages);
});

it('has Reconnect beside the text on a phone on its side, also with large text', async () => {
    const { player, advance, setApp, setSetting } = await open({ fontScale: 1.6 });
    player.fail('playUri', Object.assign(new Error('gone'), { code: 'CONNECTION_FAILED' }));
    await press(/^Track mid,/);
    await advance(0);
    await setApp({ remoteConnected: false });
    const direction = () => StyleSheet.flatten(screen.getByRole('alert').parent!.props.style).flexDirection;
    expect(direction()).toBe('column');
    setWindow({ width: 844, height: 390, fontScale: 1.6 });
    await setSetting('bpmRange', 6);
    expect(direction()).toBe('row');
    // Read out in full, also where it is not shown.
    expect(screen.getByRole('alert', { name: /Playback has stopped/ })).toBeTruthy();
});

describe('Undo', () => {
    it('comes when a tap replaced what was playing, takes no press at first, and brings it back', async () => {
        const { player, advance, report } = await open();
        await press(/^Track slow/);
        await advance(8000);
        await report({ ...player.playerState()!, playbackPosition: 8000 });
        expect(screen.queryByText('Undo')).toBeNull();
        await press(/^Track fast/);
        expect(screen.getByText('Track slow stopped at 0:08')).toBeTruthy();
        // The second tap of a double tap.
        await fireEvent.press(screen.getByText('Undo'));
        expect(player.state.uri).toBe(fast.uri);
        await advance(600);
        await press('Undo');
        await advance(1000);
        expect(player.state.uri).toBe(slow.uri);
        expect(screen.queryByText('Undo')).toBeNull();
    });

    it('goes by itself', async () => {
        const { advance } = await open();
        await press(/^Track slow/);
        await advance(3000);
        await press('Shuffle and restart');
        expect(screen.getByText('Undo')).toBeTruthy();
        await advance(10000);
        expect(screen.queryByText('Undo')).toBeNull();
        // An Undo that comes too late does not reach the row under it.
        expect(screen.getByTestId('undo-gone')).toBeTruthy();
        await advance(600);
        expect(screen.queryByTestId('undo-gone')).toBeNull();
    });
});

it("shows Spotify's logo over the list, the covers in it, and ends with the way to the playlist", async () => {
    const openURL = jest.spyOn(Linking, 'openURL').mockResolvedValue(undefined);
    jest.spyOn(Linking, 'canOpenURL').mockResolvedValue(true);
    mockedGet.mockResolvedValue([{ ...slow, images: [{ url: 'https://i.scdn.co/slow', width: 300 }] }]);
    await open();
    expect(within(screen.getByTestId('list-count')).getByTestId('spotify-logo')).toBeTruthy();
    expect(screen.getByTestId('artwork-image', { includeHiddenElements: true }).props.source).toEqual({ uri: 'https://i.scdn.co/slow' });
    await userEvent.setup({ advanceTimers: jest.advanceTimersByTimeAsync }).press(screen.getByRole('link', { name: 'Open Spotify' }));
    expect(openURL).toHaveBeenCalledWith('spotify:playlist:p1');
});

it('has only the symbol where the logo has no room, and leads to the playlist without a fitting track too', async () => {
    mockedGet.mockResolvedValue(all);
    await open();
    const count = () => within(screen.getByTestId('list-count'));
    // No track has this tempo.
    await press('10 BPM faster');
    await act(async () => { await jest.advanceTimersByTimeAsync(2000); });
    expect(count().getByTestId('spotify-logo')).toBeTruthy();
    expect(screen.getByRole('link', { name: 'Open Spotify' })).toBeTruthy();
    // "Any tempo" takes the room of the logo.
    await press('10 BPM slower');
    await act(async () => { await jest.advanceTimersByTimeAsync(2000); });
    expect(count().queryByTestId('spotify-logo')).toBeNull();
    expect(count().getByTestId('spotify-icon')).toBeTruthy();
});
