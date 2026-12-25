import React from 'react';
import { AccessibilityInfo, Text } from 'react-native';
import { NavigationContainer, createNavigationContainerRef } from '@react-navigation/native';
import { createNativeStackNavigator } from '@react-navigation/native-stack';
import { act, screen, userEvent } from '@testing-library/react-native';
import { PatternStep, stepsFromTempos } from '../../engine/patterns';
import { track } from '../../engine/testing/harness';
import { NEW_USER_PATTERN } from '../../helpers/settings';
import { NO_TAGS, SavedTags } from '../../helpers/tags';
import { ScreenOptions, renderScreen } from '../testing/harness';
import { TempoPatternScreen } from '../TempoPattern';

jest.mock('react-native/Libraries/Utilities/useWindowDimensions', () => ({ __esModule: true, default: jest.fn() }));
jest.mock('@react-native-async-storage/async-storage', () => jest.requireActual('@react-native-async-storage/async-storage/jest/async-storage-mock'));
jest.mock('react-native-safe-area-context', () => jest.requireActual('react-native-safe-area-context/jest/mock').default);
jest.mock('../../context/SpotifyContext', () => ({ AppContext: jest.requireActual<typeof import('react')>('react').createContext({}) }));
jest.mock('@react-native-firebase/analytics', () => ({ getAnalytics: jest.fn(), logEvent: jest.fn() }));
jest.mock('@react-native-firebase/database', () => ({}));

const Stack = createNativeStackNavigator<any>();
const nav = createNavigationContainerRef<any>();
const Playlist = () => <Text>The playlist</Text>;
const YourTags = () => <Text>Your tags</Text>;

const step = (count: number, tempo: number | null, tag: string | null = null): PatternStep => ({ count, tempo, tag });
const tags: SavedTags = {
    ...NO_TAGS,
    tags: [{ id: 'e', name: 'Easy' }, { id: 'h', name: 'Hard' }, { id: 'b', name: 'Blues' }, { id: 'bj', name: 'Jazz', parent: 'b' }],
    tracks: { a: ['e'], c: ['h'], d: ['bj'] },
    gone: { x: 'Swing' },
};
const tracks = [track('a', 92), track('b', 94), track('c', 116), track('d', null)];
const three = [step(2, 90, 'e'), step(2, 115, 'h'), step(1, null, 'b')];

/** In a real navigator, because the way back is what a step changes. */
const open = async (patternSteps: PatternStep[], params: object = { tracks }, options: ScreenOptions = {}) => {
    const view = await renderScreen((
        <NavigationContainer ref={nav}>
            <Stack.Navigator screenOptions={{ headerShown: false }}>
                <Stack.Screen name="Tracks" component={Playlist} />
                <Stack.Screen name="TempoPattern" component={TempoPatternScreen} />
                <Stack.Screen name="YourTags" component={YourTags} />
            </Stack.Navigator>
        </NavigationContainer>
    ), { tags, ...options, settings: { patternSteps, ...options.settings } });
    await act(async () => nav.navigate('TempoPattern', params));
    await view.advance(600);
    return view;
};
const user = () => userEvent.setup({ advanceTimers: jest.advanceTimersByTimeAsync });
const button = (name: string | RegExp) => screen.getByRole('button', { name });
/** And waits until a press counts again. */
const settle = () => act(async () => { await jest.advanceTimersByTimeAsync(600); });
const press = async (name: string | RegExp) => {
    await user().press(button(name));
    await settle();
};
const choose = async (name: string) => user().press(screen.getByRole('radio', { name }));
const route = () => nav.getCurrentRoute()?.name;

beforeEach(() => {
    jest.clearAllMocks();
    jest.useFakeTimers();
    jest.spyOn(AccessibilityInfo, 'announceForAccessibility').mockImplementation(() => {});
});
afterEach(() => jest.useRealTimers());

describe('the list of steps', () => {
    it('says of each step what it plays and how many tracks fit', async () => {
        await open([...three, step(1, null, 'x'), step(1, null)]);
        expect(screen.getByRole('header', { name: 'Pattern' })).toBeTruthy();
        expect(button('Step 1 of 5: 2 tracks at 90 BPM, Easy. Only 1 track fits. Plays 1, then goes on')).toBeTruthy();
        // A sub tag counts for the tag above it.
        expect(button('Step 3 of 5: 1 track, Blues. 1 track fits')).toBeTruthy();
        expect(button('Step 4 of 5: 1 track, Swing (deleted). Tag deleted. Passed over')).toBeTruthy();
        expect(button('Step 5 of 5: any 1 track. 4 tracks fit')).toBeTruthy();
        expect(screen.getByText('90 BPM')).toBeTruthy();
        expect(screen.getByText('Any track')).toBeTruthy();
    });

    it('says only what is asked for when there is no playlist', async () => {
        await open([step(1, 150)], {});
        expect(button('Step 1 of 1: 1 track at 150 BPM. 150 to 155 BPM')).toBeTruthy();
    });

    it('takes a ready-made pattern for each of three dances', async () => {
        const { settings } = await open(three);
        const group = screen.getAllByRole('radio').map(option => option.props.accessibilityLabel);
        expect(group).toEqual(['Slow · 85, 105', 'Medium · 145, 155, 160', 'Slow to fast · 130, 170, 200']);
        await choose('Slow to fast · 130, 170, 200');
        expect(screen.getByRole('radio', { name: 'Slow to fast · 130, 170, 200' })).toBeChecked();
        await press('Done');
        expect(settings().patternSteps).toEqual(stepsFromTempos([130, 170, 200]));
    });

    it('has the first ready-made pattern chosen for somebody who is new', async () => {
        await open([...NEW_USER_PATTERN]);
        expect(screen.getByRole('radio', { name: 'Slow · 85, 105' })).toBeChecked();
    });

    it('adds steps up to six, and opens each new one', async () => {
        await open(stepsFromTempos([150, 110, 120, 130]));
        await press('Add a step');
        expect(screen.getByText('Step 5 of 5')).toBeTruthy();
        await press('Done');
        await press('Add a step');
        await press('Done');
        expect(screen.queryByRole('button', { name: 'Add a step' })).toBeNull();
        expect(screen.getByText('A pattern has at most 6 steps.')).toBeTruthy();
    });
});

describe('one step', () => {
    it('changes the number of tracks, the tempo and the tag, and stores them once, when the pattern closes', async () => {
        const { changed, settings } = await open(three);
        await press(/^Step 3 of 3/);
        await press('Tracks in a row 1 more');
        expect(screen.getByText('Also tracks without a BPM.')).toBeTruthy();
        await choose('Choose tempo');
        await press('5 BPM faster');
        expect(screen.getByText('120 to 125 BPM')).toBeTruthy();
        await choose('Blues/Jazz');
        expect(screen.getByRole('radio', { name: 'Blues/Jazz' })).toBeChecked();
        expect(screen.getByText(/^1 Blues\/Jazz track, not at 120 to 125/)).toBeTruthy();
        await press('Done');
        expect(route()).toBe('TempoPattern');
        expect(changed).not.toHaveBeenCalled();
        await press('Done');
        expect(route()).toBe('Tracks');
        expect(changed).toHaveBeenCalledTimes(1);
        expect(settings().patternSteps).toEqual([three[0], three[1], step(2, 120, 'bj')]);
    });

    it('gets its tempo back after "Any tempo", and can do without a tag', async () => {
        const { settings } = await open(three);
        await press(/^Step 1 of 3/);
        await choose('Any tempo');
        await choose('Choose tempo');
        expect(screen.getByText('90 to 95 BPM')).toBeTruthy();
        await choose('No tag');
        await press('Done');
        await press('Done');
        expect(settings().patternSteps[0]).toEqual(step(2, 90));
    });

    it('goes up to 240, and opens what was stored outside that', async () => {
        await open([step(1, 200), step(9, 235), step(1, 262)]);
        await press(/^Step 1 of 3/);
        expect(button('5 BPM faster')).toBeEnabled();
        await press('Done');
        await press(/^Step 2 of 3/);
        expect(button('Tracks in a row 1 more')).toBeDisabled();
        await press('5 BPM faster');
        expect(screen.getByText('240 to 245 BPM')).toBeTruthy();
        expect(button('5 BPM faster')).toBeDisabled();
        await press('Done');
        await press(/^Step 3 of 3/);
        expect(button('5 BPM faster')).toBeDisabled();
        await press('5 BPM slower');
        expect(screen.getByText('240 to 245 BPM')).toBeTruthy();
    });

    it('moves earlier and later, and says where it is then', async () => {
        const { settings } = await open(three);
        await press(/^Step 1 of 3/);
        expect(button('Move this step earlier')).toBeDisabled();
        await press('Move this step later');
        expect(screen.getByText('Step 2 of 3')).toBeTruthy();
        expect(AccessibilityInfo.announceForAccessibility).toHaveBeenLastCalledWith('Step 2 of 3');
        await press('Move this step later');
        expect(button('Move this step later')).toBeDisabled();
        await press('Done');
        await press('Done');
        expect(settings().patternSteps).toEqual([three[1], three[2], three[0]]);
    });

    it('is removed, but not the last one', async () => {
        const { settings } = await open(three.slice(0, 2));
        await press(/^Step 1 of 2/);
        await press('Remove this step');
        await press(/^Step 1 of 1/);
        expect(button(/^Remove this step\. A pattern has at least one/)).toBeDisabled();
        await press('Done');
        await press('Done');
        expect(settings().patternSteps).toEqual([three[1]]);
    });

    it('says that its tag is deleted', async () => {
        await open([step(1, null, 'x')]);
        await press(/^Step 1 of 1/);
        expect(screen.getByText('The tag Swing is deleted. Choose another one, or this step is passed over.')).toBeTruthy();
        expect(screen.getByRole('radio', { name: 'No tag' })).not.toBeChecked();
    });
});

describe('the way back', () => {
    it.each([
        ['the button in the header', () => press('Back to the pattern')],
        // What Android's button does, and what the swipe of iOS sends when it was held back.
        ['the phone', async () => { await act(async () => nav.goBack()); await settle(); }],
    ])('goes from a step to the list and then out, with %s, and loses nothing', async (_, back) => {
        const { changed, settings } = await open(three);
        await press(/^Step 1 of 3/);
        await press('Tracks in a row 1 more');
        await back();
        expect(route()).toBe('TempoPattern');
        expect(screen.getByRole('header', { name: 'Pattern' })).toBeTruthy();
        expect(button(/^Step 1 of 3: 3 tracks/)).toBeTruthy();
        expect(changed).not.toHaveBeenCalled();
        await act(async () => nav.goBack());
        expect(route()).toBe('Tracks');
        expect(settings().patternSteps[0].count).toBe(3);
    });

    it('lets what else takes the screen away go on, with the change stored', async () => {
        const { settings } = await open(three);
        await press(/^Step 1 of 3/);
        await press('Tracks in a row 1 more');
        await act(async () => nav.navigate('Tracks'));
        await settle();
        expect(route()).toBe('Tracks');
        expect(settings().patternSteps[0].count).toBe(3);
    });

    it('does not take the second tap on Done for the one of the list', async () => {
        await open(three);
        await press(/^Step 1 of 3/);
        await user().press(button('Done'));
        await user().press(button('Done'));
        expect(route()).toBe('TempoPattern');
        await settle();
        await user().press(button('Done'));
        expect(route()).toBe('Tracks');
    });

    it('comes back to the step from the tags, with what was changed', async () => {
        const { settings } = await open(three);
        await press(/^Step 1 of 3/);
        await press('Tracks in a row 1 more');
        await press('New tag');
        expect(route()).toBe('YourTags');
        expect(settings().patternSteps[0].count).toBe(3);
        await act(async () => nav.goBack());
        await settle();
        expect(screen.getByText('Step 1 of 3')).toBeTruthy();
        await press('Tracks in a row 1 more');
        await press('Done');
        await press('Done');
        expect(settings().patternSteps[0].count).toBe(4);
    });

    it('forgets a step that is gone, and does not open it again with a longer pattern', async () => {
        const { setSetting } = await open(three);
        await press(/^Step 3 of 3/);
        await act(async () => nav.navigate('YourTags'));
        await setSetting('patternSteps', three.slice(0, 2));
        await act(async () => nav.goBack());
        await settle();
        expect(screen.getByRole('header', { name: 'Pattern' })).toBeTruthy();
        await choose('Medium · 145, 155, 160');
        await settle();
        expect(screen.queryByText('Step 3 of 3')).toBeNull();
    });

    it('stores nothing when nothing was changed, or when it was changed back', async () => {
        const { changed } = await open(three);
        await press(/^Step 1 of 3/);
        await press('Tracks in a row 1 more');
        await press('Tracks in a row 1 less');
        await press('Done');
        await press('Done');
        expect(route()).toBe('Tracks');
        expect(changed).not.toHaveBeenCalled();
    });
});
