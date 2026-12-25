import React, { useContext } from 'react';
import AsyncStorage from '@react-native-async-storage/async-storage';
import { AccessibilityInfo } from 'react-native';
import { NavigationContainer } from '@react-navigation/native';
import { createNativeStackNavigator } from '@react-navigation/native-stack';
import { act, screen, userEvent } from '@testing-library/react-native';
import { set } from '@react-native-firebase/database';
import { NowPlayingContext } from '../../context/NowPlayingContext';
import { stepsFromTempos } from '../../engine/patterns';
import { track } from '../../engine/testing/harness';
import { getPlaylistTracks } from '../../helpers/data';
import { tagsKey } from '../../context/TagsContext';
import { NO_TAGS, SavedTags, parseTags } from '../../helpers/tags';
import { navigationRef as nav } from '../../navigation';
import { ScreenOptions, renderScreen } from '../testing/harness';
import { ChangeTagScreen } from '../ChangeTag';
import { PlayerScreen } from '../Player';
import { TagTracksScreen } from '../TagTracks';
import { SLOW_SAVE_MS, TempoScreen } from '../Tempo';
import { TempoPatternScreen } from '../TempoPattern';
import { TrackScreen } from '../Tracks';
import { YourTagsScreen } from '../YourTags';

jest.mock('react-native/Libraries/Utilities/useWindowDimensions', () => ({ __esModule: true, default: jest.fn() }));
jest.mock('@react-native-async-storage/async-storage', () => jest.requireActual('@react-native-async-storage/async-storage/jest/async-storage-mock'));
jest.mock('react-native-safe-area-context', () => jest.requireActual('react-native-safe-area-context/jest/mock').default);
jest.mock('../../context/SpotifyContext', () => ({ AppContext: jest.requireActual<typeof import('react')>('react').createContext({}) }));
jest.mock('@react-native-firebase/analytics', () => ({ getAnalytics: jest.fn(), logEvent: jest.fn() }));
jest.mock('@react-native-firebase/database', () => ({ getDatabase: jest.fn(), ref: jest.fn((_database, path) => path), set: jest.fn() }));
jest.mock('../../helpers/data', () => ({ getPlaylistTracks: jest.fn() }));

// The screens for tags and the pattern can be opened over each other, also
// through the player. What is closed then is what the user came from.

const Stack = createNativeStackNavigator<any>();
const a = track('a', 90);
const b = track('b', 92);
const source = { id: 'p1', name: 'Thursday spin class', tracks: [a, b] };
const tags: SavedTags = { ...NO_TAGS, tags: [{ id: 'e', name: 'Easy' }], tracks: { a: ['e'] } };

let now: React.ContextType<typeof NowPlayingContext>;
const Spy = () => {
    // eslint-disable-next-line react-hooks/globals
    now = useContext(NowPlayingContext);
    return null;
};

const settle = () => act(async () => { await jest.advanceTimersByTimeAsync(600); });
const open = async (options: ScreenOptions = {}) => {
    const view = await renderScreen((
        <NavigationContainer ref={nav}>
            <Spy />
            <Stack.Navigator screenOptions={{ headerShown: false }}>
                <Stack.Screen name="Tracks" component={TrackScreen} initialParams={{ parent: { id: source.id, name: source.name } }} />
                <Stack.Screen name="Player" component={PlayerScreen} />
                <Stack.Screen name="TagTracks" component={TagTracksScreen} />
                <Stack.Screen name="Tempo" component={TempoScreen} />
                <Stack.Screen name="TempoPattern" component={TempoPatternScreen} />
                <Stack.Screen name="YourTags" component={YourTagsScreen} />
                <Stack.Screen name="ChangeTag" component={ChangeTagScreen} />
            </Stack.Navigator>
        </NavigationContainer>
    ), { tags, ...options });
    await settle();
    return view;
};
const go = async (name: string, params?: object) => {
    await act(async () => nav.navigate(name, params));
    await settle();
};
/** On the screen in front: those under it are there too. */
const tap = (name: string | RegExp) => {
    const buttons = screen.getAllByRole('button', { name });
    return userEvent.setup({ advanceTimers: jest.advanceTimersByTimeAsync }).press(buttons[buttons.length - 1]);
};
const press = async (name: string | RegExp) => {
    await tap(name);
    await settle();
};
const back = async () => {
    await act(async () => nav.goBack());
    await settle();
};
const routes = () => nav.getRootState().routes.map(({ name }) => name);

beforeEach(async () => {
    jest.clearAllMocks();
    await AsyncStorage.clear();
    jest.useFakeTimers();
    jest.spyOn(console, 'log').mockImplementation(() => {});
    jest.spyOn(AccessibilityInfo, 'announceForAccessibility').mockImplementation(() => {});
    jest.mocked(getPlaylistTracks).mockResolvedValue(source.tracks);
    a.tempo = 90;
});
afterEach(() => jest.useRealTimers());

it('closes only its own page when a BPM is saved late', async () => {
    let finish: () => void = () => {};
    jest.mocked(set).mockReturnValue(new Promise<void>((resolve) => { finish = resolve; }));
    const { advance } = await open();
    await go('Tempo', { parent: a });
    await press('One BPM faster');
    await press('Save 91 BPM');
    await advance(SLOW_SAVE_MS);
    await press('Edit tags');
    await press(/^Easy,/);
    expect(routes()).toEqual(['Tracks', 'Tempo', 'YourTags', 'ChangeTag']);
    await act(async () => finish());
    await settle();
    expect(routes()).toEqual(['Tracks', 'YourTags', 'ChangeTag']);
    expect(screen.queryByText(/Still saving/)).toBeNull();
});

it('goes back when a BPM is saved', async () => {
    jest.mocked(set).mockResolvedValue(undefined);
    await open();
    await go('Tempo', { parent: a });
    await press('One BPM faster');
    await press('Save 91 BPM');
    expect(routes()).toEqual(['Tracks']);
});

it('keeps a BPM that is not saved yet while the tags are changed, also with the tags open further down', async () => {
    await open();
    await go('YourTags');
    await press(/^Easy,/);
    await go('Player');
    await go('Tempo', { parent: a });
    await press('One BPM faster');
    await press('Edit tags');
    await press(/^Easy,/);
    expect(routes()).toEqual(['Tracks', 'YourTags', 'ChangeTag', 'Player', 'Tempo', 'YourTags', 'ChangeTag']);
    await back();
    await back();
    expect(screen.getByRole('button', { name: 'Save 91 BPM' })).toBeTruthy();
});

it('comes back to the step from the tags, with the change stored, also with the tags open further down', async () => {
    const { settings } = await open({ settings: { patternSteps: stepsFromTempos([90, 100, 110]) } });
    await go('YourTags');
    await go('Player');
    await go('TempoPattern', { tracks: source.tracks });
    await press(/^Step 2 of 3/);
    await press('Tracks in a row 1 more');
    await press('New tag');
    expect(routes()).toEqual(['Tracks', 'YourTags', 'Player', 'TempoPattern', 'YourTags']);
    expect(settings().patternSteps[1].count).toBe(2);
    await back();
    expect(screen.getByText('Step 2 of 3')).toBeTruthy();
});

describe('the second tap on Done', () => {
    const play = async () => {
        await act(async () => now.playInOrder(source, null));
        await settle();
    };

    it.each(['Tempo', 'TempoPattern'])('of %s does not pause the music in the player', async (name) => {
        const { player } = await open();
        await play();
        await go('Player');
        await go(name, { parent: a });
        await tap('Done');
        expect(routes()).toEqual(['Tracks', 'Player']);
        await tap('Pause');
        expect(player.callsOf('pause')).toEqual([]);
        await settle();
        await tap('Pause');
        expect(player.callsOf('pause')).toHaveLength(1);
    });

    it.each(['Tempo', 'TempoPattern', 'YourTags'])('of %s plays nothing in the track list', async (name) => {
        const { player } = await open();
        await go(name, { parent: a });
        await tap('Done');
        expect(routes()).toEqual(['Tracks']);
        await tap(/^Track b,/);
        expect(player.calls).toEqual([]);
        await settle();
        await tap(/^Track b,/);
        expect(player.callsOf('play')).toEqual(['play b']);
    });
});

it('drops a tag that is on no track any more when its page is closed, or another opens over it', async () => {
    const easy = () => screen.getByRole('checkbox', { name: 'Easy' });
    const names = async () => parseTags(await AsyncStorage.getItem(tagsKey('alex')))!.tags.map(({ name }) => name);
    const tapTag = () => userEvent.setup({ advanceTimers: jest.advanceTimersByTimeAsync }).press(easy());
    const { unmount } = await open();
    await go('Tempo', { parent: a });
    await tapTag();
    expect(await names()).toEqual(['Easy']);
    await back();
    expect(await names()).toEqual([]);
    await unmount();

    await open();
    await go('Tempo', { parent: a });
    await tapTag();
    await press('Edit tags');
    expect(await names()).toEqual([]);
    expect(screen.queryByRole('button', { name: /^Easy,/ })).toBeNull();
});
