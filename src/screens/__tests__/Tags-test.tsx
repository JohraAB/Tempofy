import React, { useState } from 'react';
import { Alert } from 'react-native';
import AsyncStorage from '@react-native-async-storage/async-storage';
import { act, fireEvent, screen, userEvent, within } from '@testing-library/react-native';
import { logEvent } from '@react-native-firebase/analytics';
import { set } from '@react-native-firebase/database';
import { tagsKey } from '../../context/TagsContext';
import { track } from '../../engine/testing/harness';
import { captureSetup, serialiseSetups, addSetup, NO_SETUPS } from '../../helpers/setups';
import { defaultSettings } from '../../helpers/settings';
import { SavedTags, parseTags } from '../../helpers/tags';
import { ScreenOptions, blur, navigation, renderScreen } from '../testing/harness';
import { ChangeTagScreen } from '../ChangeTag';
import { TagTracksScreen } from '../TagTracks';
import { TempoScreen } from '../Tempo';
import { YourTagsScreen } from '../YourTags';

jest.mock('react-native/Libraries/Utilities/useWindowDimensions', () => ({ __esModule: true, default: jest.fn() }));
jest.mock('@react-native-async-storage/async-storage', () => jest.requireActual('@react-native-async-storage/async-storage/jest/async-storage-mock'));
jest.mock('../../context/SpotifyContext', () => ({ AppContext: jest.requireActual<typeof import('react')>('react').createContext({}) }));
jest.mock('react-native-safe-area-context', () => jest.requireActual('react-native-safe-area-context/jest/mock').default);
jest.mock('@react-native-firebase/analytics', () => ({ getAnalytics: jest.fn(), logEvent: jest.fn() }));
jest.mock('@react-native-firebase/database', () => ({ getDatabase: jest.fn(), ref: jest.fn((_database, path) => path), set: jest.fn() }));

const slow = track('slow', 78);
const mid = track('mid', 90);
const fast = track('fast', 130);
const unknown = track('unknown', null);
const tracks = [slow, mid, fast, unknown];

const TAGS: SavedTags = {
    tags: [
        { id: 'easy', name: 'Easy' },
        { id: 'blues', name: 'Blues' },
        { id: 'jazz', name: 'Jazz', parent: 'blues' },
        { id: 'real', name: 'blues', parent: 'blues' },
        { id: 'last', name: 'Last dance' },
    ],
    // The one that is not in this playlist counts under "Your tags" only.
    tracks: { slow: ['jazz'], mid: ['easy', 'blues'], elsewhere: ['blues'] },
    gone: {},
};

const button = (name: string | RegExp) => screen.getByRole('button', { name });
const user = () => userEvent.setup({ advanceTimers: jest.advanceTimersByTimeAsync });
const press = (name: string | RegExp) => user().press(button(name));
const write = (field: string, text: string) => fireEvent.changeText(screen.getByLabelText(field), text);
const stored = async () => parseTags(await AsyncStorage.getItem(tagsKey('alex')))!;
const ofTrack = async (id: string) => (await stored()).tracks[id] ?? [];

beforeEach(async () => {
    jest.clearAllMocks();
    jest.useFakeTimers();
    await AsyncStorage.clear();
});
afterEach(() => {
    jest.restoreAllMocks();
    jest.useRealTimers();
});

/** The tags are there, but can't be read. */
const breakTags = () => AsyncStorage.setItem(tagsKey('alex'), 'not json');
const repairTags = () => AsyncStorage.setItem(tagsKey('alex'), JSON.stringify(TAGS));

describe('Tags and BPM', () => {
    const open = (options: ScreenOptions = { tags: TAGS }) => (
        renderScreen(<TempoScreen route={{ params: { parent: mid } }} navigation={navigation} />, options)
    );
    const toggle = (name: string) => screen.getByRole('checkbox', { name });

    it('has the BPM and the tags on one page', async () => {
        await open();
        expect(screen.getByRole('header', { name: 'Tags and BPM' })).toBeTruthy();
        expect(button('Tap in time with the music').props.accessibilityValue.text).toBe('90 BPM');
        expect(screen.getAllByRole('checkbox').map(tag => [tag.props.accessibilityLabel, tag.props.accessibilityState.checked])).toEqual([
            ['Easy', true], ['Blues', true], ['Blues/Jazz', false], ['Blues/blues', false], ['Last dance', false],
        ]);
        await press('Edit tags');
        expect(navigation.push).toHaveBeenCalledWith('YourTags');
    });

    const tagNames = async () => (await stored()).tags.map(({ name }) => name);

    it('drops a tag that was taken off its last track, once the page is left', async () => {
        await open();
        await user().press(toggle('Easy'));
        // Still there to put back.
        expect(toggle('Easy').props.accessibilityState.checked).toBe(false);
        await user().press(toggle('Easy'));
        await blur();
        expect(await tagNames()).toContain('Easy');

        await user().press(toggle('Easy'));
        await user().press(toggle('Blues'));
        await blur();
        expect(screen.queryByRole('checkbox', { name: 'Easy' })).toBeNull();
        // Blues is on another track, and Last dance was never on one.
        expect(await tagNames()).toEqual(['Blues', 'Jazz', 'blues', 'Last dance']);
    });

    it('keeps a tag that the pattern or a setup asks for', async () => {
        const step = [{ count: 1, tempo: null, tag: 'easy' }];
        const inPattern = await open({ tags: TAGS, settings: { patternSteps: step } });
        await user().press(toggle('Easy'));
        await blur();
        expect(await tagNames()).toContain('Easy');
        await inPattern.unmount();

        const settings = captureSetup({ ...defaultSettings, tempoMode: 'pattern', patternSteps: step }, null);
        await AsyncStorage.setItem('setups', serialiseSetups(addSetup(NO_SETUPS, 'Class', settings, 'p1')));
        await open();
        await user().press(toggle('Easy'));
        await blur();
        expect(await tagNames()).toContain('Easy');
    });

    it('drops nothing when the setups could not be read', async () => {
        const read = jest.mocked(AsyncStorage.getItem);
        const real = read.getMockImplementation()!;
        read.mockImplementation((key, ...rest) => (key === 'setups' ? Promise.reject(new Error('broken')) : real(key, ...rest)));
        await open();
        await user().press(toggle('Easy'));
        await blur();
        expect(await tagNames()).toContain('Easy');
        read.mockImplementation(real);
    });

    it('saves a tag at once, and the BPM only with its button', async () => {
        jest.mocked(set).mockResolvedValue(undefined);
        await open();
        await user().press(toggle('Blues/Jazz'));
        await user().press(toggle('Easy'));
        expect(await ofTrack('mid')).toEqual(['blues', 'jazz']);
        await press('One BPM faster');
        expect(set).not.toHaveBeenCalled();
        expect(toggle('Blues/Jazz').props.accessibilityState.checked).toBe(true);
        await press('Save 91 BPM');
        expect(set).toHaveBeenCalledTimes(1);
        expect(jest.mocked(set).mock.calls[0]).toEqual(['/tempo/mid', { tempo: 91, updatedAt: expect.any(String), updatedBy: 'alex' }]);
        expect(navigation.dispatch).toHaveBeenCalledTimes(1);
        mid.tempo = 90;
    });

    it('makes a tag and puts it on the track', async () => {
        await open({});
        expect(screen.getByText(/^No tags yet/)).toBeTruthy();
        expect(button('Add the tag').props.accessibilityState.disabled).toBe(true);
        await write('New tag', ' #Blues / Jazz ');
        await press('Add the tag');
        expect(toggle('Blues/Jazz').props.accessibilityState.checked).toBe(true);
        expect(toggle('Blues').props.accessibilityState.checked).toBe(false);
        expect(screen.getByText('Blues/Jazz is on this track.')).toBeTruthy();
        expect(screen.getByLabelText('New tag').props.value).toBe('');
        expect(await ofTrack('mid')).toHaveLength(1);
    });

    it('puts on the tag that has the name already, also with the return key', async () => {
        await open();
        await write('New tag', 'last DANCE');
        await fireEvent(screen.getByLabelText('New tag'), 'submitEditing');
        expect(toggle('Last dance').props.accessibilityState.checked).toBe(true);
        expect(screen.getAllByRole('checkbox')).toHaveLength(5);
    });

    it.each([
        ['a/b/c', 'A tag can have one slash only, as in Blues/Jazz.'],
        ['Blues/', 'Write a name on both sides of the slash.'],
        ['One name that is far too long', 'A name has at most 20 characters.'],
    ])('says at the field why %s is no tag', async (text, problem) => {
        await open();
        await write('New tag', text);
        await press('Add the tag');
        expect(screen.getByText(problem)).toBeTruthy();
        expect(screen.getByLabelText('New tag').props.value).toBe(text);
        await write('New tag', 'x');
        expect(screen.queryByText(problem)).toBeNull();
        expect((await stored()).tags).toHaveLength(5);
    });

    it('says when the tags could not be read, and the BPM can still be changed', async () => {
        await breakTags();
        const { advance } = await open({});
        expect(screen.getByText("Couldn't read your tags. Nothing has been deleted.")).toBeTruthy();
        expect(screen.queryByLabelText('New tag')).toBeNull();
        await press('One BPM faster');
        expect(button('Save 91 BPM')).toBeTruthy();
        await repairTags();
        await press('Try again');
        await advance(0);
        expect(toggle('Easy')).toBeTruthy();
    });

    it('shows that the tags are loading while it is not known whose they are', async () => {
        await open({ app: { user: {} } });
        expect(screen.getByText('Loading your tags')).toBeTruthy();
    });

    it.each([[320, 1], [390, 2]])('has the buttons under each other where two do not fit, %i wide with text of %i', async (width, fontScale) => {
        await open({ tags: TAGS, fontScale, window: { width } });
        expect(button('Double tempo')).toHaveStyle({ flexBasis: '100%' });
    });
});

describe('Tag tracks', () => {
    const PARAMS = { parent: { id: 'p1', name: 'Thursday class' }, tracks };
    const open = (options: ScreenOptions = { tags: TAGS }, params: object = PARAMS) => (
        renderScreen(<TagTracksScreen route={{ params }} navigation={navigation} />, options)
    );
    const row = (name: string) => screen.getByRole('checkbox', { name: new RegExp(`^Track ${name},`) });
    const ticked = () => screen.getAllByRole('checkbox').filter(item => item.props.accessibilityState.checked).map(item => /Track (\w+)/.exec(item.props.accessibilityLabel)?.[1]);
    const choose = (name: string) => user().press(screen.getByRole('radio', { name }));

    it('has the ticks and the numbers of the very tag, in this playlist', async () => {
        await open();
        expect(screen.getAllByRole('radio').map(item => item.props.accessibilityLabel)).toEqual([
            'Easy, on 1', 'Blues, on 1', 'Blues/Jazz, on 1', 'Blues/blues, on 0', 'Last dance, on 0',
        ]);
        await choose('Blues, on 1');
        expect(screen.getByRole('radio', { name: 'Blues, on 1' }).props.accessibilityState.checked).toBe(true);
        expect(ticked()).toEqual(['mid']);
        expect(screen.getByText('Blues is on 1 of 4 tracks')).toBeTruthy();
        expect(row('mid').props.accessibilityLabel).toBe('Track mid, Artist, tagged Easy, Blues, 90 BPM');
        expect(row('unknown').props.accessibilityLabel).toBe('Track unknown, Artist, no BPM');
    });

    it('drops the chosen tag when it is on no track any more, once the page is left', async () => {
        await open();
        await user().press(row('mid'));
        expect(screen.getByText('Easy is on 0 of 4 tracks')).toBeTruthy();
        await blur();
        expect((await stored()).tags.map(({ id }) => id)).toEqual(['blues', 'jazz', 'real', 'last']);
    });

    it('puts the tag on with a tap and takes it off with another, and plays nothing', async () => {
        const { player } = await open();
        await choose('Blues/blues, on 0');
        await user().press(row('fast'));
        await user().press(row('slow'));
        expect(ticked()).toEqual(['slow', 'fast']);
        expect(screen.getByText('Blues/blues is on 2 of 4 tracks')).toBeTruthy();
        await user().press(row('slow'));
        expect(ticked()).toEqual(['fast']);
        expect(await ofTrack('slow')).toEqual(['jazz']);
        expect(await ofTrack('fast')).toEqual(['real']);
        expect(player.calls).toEqual([]);
        await press('Done');
        expect(navigation.goBack).toHaveBeenCalledTimes(1);
    });

    it('never says a name or a track to analytics', async () => {
        await open();
        await user().press(row('fast'));
        await press('New tag');
        await write('New tag', 'Secret');
        await press('Add the tag');
        expect(jest.mocked(logEvent).mock.calls.map(call => call.slice(1))).toEqual([['tag_track'], ['add_tag']]);
    });

    it('asks for the first tag when there is none', async () => {
        await open({});
        expect(screen.queryAllByRole('checkbox')).toEqual([]);
        await write('New tag', 'Easy');
        await press('Add the tag');
        expect(screen.getByText('Easy is on 0 of 4 tracks')).toBeTruthy();
        await user().press(row('fast'));
        expect(ticked()).toEqual(['fast']);
    });

    it('makes a tag here, and goes on with that one in the same list', async () => {
        await open();
        const list = screen.getByTestId('tag-tracks');
        await press('New tag');
        await write('New tag', 'Blues/Swing');
        await press('Add the tag');
        expect(screen.getByText('Blues/Swing is on 0 of 4 tracks')).toBeTruthy();
        expect(screen.queryByLabelText('New tag', { exact: true })?.props.onChangeText).toBeUndefined();
        expect(screen.getByTestId('tag-tracks')).toBe(list);
        expect(navigation.navigate).not.toHaveBeenCalled();
    });

    it('can change its mind about a new tag', async () => {
        await open();
        await press('New tag');
        await press('Make no new tag');
        expect(button('New tag')).toBeTruthy();
        expect((await stored()).tags).toHaveLength(5);
    });

    it('draws only the row that was tapped again', async () => {
        const many = Array.from({ length: 600 }, (_, index) => track(`t${index}`, 100));
        const drawn = jest.fn();
        const watched = many.map(item => Object.defineProperty({ ...item }, 'name', { enumerable: true, get: () => { drawn(item.id); return `Track ${item.id}`; } }));
        await open({ tags: TAGS }, { ...PARAMS, tracks: watched });
        expect(screen.getAllByRole('checkbox').length).toBeLessThan(100);
        drawn.mockClear();
        await user().press(row('t3'));
        expect(new Set(drawn.mock.calls.flat())).toEqual(new Set(['t3']));
        expect(screen.getByText('Easy is on 1 of 600 tracks')).toBeTruthy();
    });

    it.each([[{ fontScale: 2 }, true], [{ window: { width: 844, height: 390 } }, true], [{}, false]])('keeps the tags on one line where there is little room: %j', async (options, oneLine) => {
        await open({ tags: TAGS, ...options });
        expect(screen.getByLabelText('Tag to put on').props.horizontal ?? false).toBe(oneLine);
        expect(screen.queryByText('Edit tags')).toBeTruthy();
    });

    it('says when the tags could not be read, and reads them again', async () => {
        await breakTags();
        const { advance } = await open({});
        expect(screen.getByText("Couldn't read your tags")).toBeTruthy();
        await repairTags();
        await press('Try again');
        await advance(0);
        expect(row('mid')).toBeTruthy();
    });

    it('waits for the tags', async () => {
        await open({ app: { user: {} } });
        expect(screen.getByRole('progressbar', { name: 'Loading your tags' })).toBeTruthy();
    });
});

describe('Your tags', () => {
    const open = (options: ScreenOptions = { tags: TAGS }) => renderScreen(<YourTagsScreen route={{}} navigation={navigation} />, options);

    it('lists each sub tag under its tag, with the numbers', async () => {
        await open();
        expect(screen.getAllByRole('button', { name: /tracks?( yet|, with those below)?$/ }).map(item => item.props.accessibilityLabel)).toEqual([
            'Easy, 1 track', 'Blues, 3 tracks, with those below', 'Blues/Jazz, 1 track', 'Blues/blues, No tracks yet', 'Last dance, No tracks yet',
        ]);
        expect(button('Blues/Jazz, 1 track')).toHaveStyle({ paddingLeft: 40 });
        expect(within(button('Blues/Jazz, 1 track')).getByText('/ Jazz')).toBeTruthy();
        expect(screen.getByText(/^Your tags are saved online for your Spotify account\./)).toBeTruthy();
        await press('Blues/Jazz, 1 track');
        expect(navigation.push).toHaveBeenCalledWith('ChangeTag', { tagId: 'jazz' });
    });

    it('makes a tag, and says so when it is there already', async () => {
        await open({});
        expect(screen.getByText(/^No tags yet/)).toBeTruthy();
        await write('New tag', 'Easy');
        await press('Add the tag');
        expect(button('Easy, No tracks yet')).toBeTruthy();
        expect(screen.getByText('Easy is added.')).toBeTruthy();
        await write('New tag', 'EASY');
        await press('Add the tag');
        expect(screen.getByText('You already have Easy.')).toBeTruthy();
        expect((await stored()).tags).toHaveLength(1);
        await press('Done');
        expect(navigation.goBack).toHaveBeenCalledTimes(1);
    });

    it('says when they could not be read', async () => {
        await breakTags();
        await open({});
        expect(screen.getByText("Couldn't read your tags")).toBeTruthy();
        expect(screen.queryByLabelText('New tag')).toBeNull();
    });
});

describe('Change a tag', () => {
    const open = async (tagId = 'blues', options: ScreenOptions = {}) => (
        renderScreen(<ChangeTagScreen route={{ params: { tagId } }} navigation={navigation} />, {
            tags: TAGS,
            settings: { patternSteps: [{ count: 1, tempo: 90, tag: null }, { count: 2, tempo: null, tag: 'jazz' }] },
            ...options,
        })
    );
    const storeSetup = (name: string, tag: string) => AsyncStorage.setItem('setups', serialiseSetups(addSetup(
        NO_SETUPS, name, captureSetup({ ...defaultSettings, tempoMode: 'pattern', patternSteps: [{ count: 1, tempo: null, tag }] }, null), 'p1',
    )));

    it('renames, also for its sub tags, when the screen closes', async () => {
        let close = () => {};
        const Closes = () => {
            const [isOpen, setOpen] = useState(true);
            close = () => setOpen(false);
            return isOpen ? <ChangeTagScreen route={{ params: { tagId: 'blues' } }} navigation={navigation} /> : null;
        };
        const { advance } = await renderScreen(<Closes />, { tags: TAGS });
        await write('Name', ' Soul ');
        expect((await stored()).tags[1].name).toBe('Blues');
        await act(async () => close());
        await advance(0);
        expect((await stored()).tags.map(({ name }) => name)).toEqual(['Easy', 'Soul', 'Jazz', 'blues', 'Last dance']);
    });

    it('renames when another screen opens on top', async () => {
        await open();
        await write('Name', 'Soul');
        await blur();
        expect((await stored()).tags[1].name).toBe('Soul');
    });

    it.each([
        ['easy', 'You already have a tag called Easy. It stays Blues.'],
        ['a/b', 'A slash can’t be used here. It stays Blues.'],
        [' ', 'Without a name it stays Blues.'],
    ])('says at the field why "%s" is no name, and leaves the old one', async (name, problem) => {
        await open();
        await write('Name', name);
        expect(screen.getByText(problem)).toBeTruthy();
        await blur();
        expect((await stored()).tags[1].name).toBe('Blues');
    });

    it('lists and makes sub tags of a tag at the top', async () => {
        await open();
        await press('Blues/Jazz, 1 track');
        // On top of this one, and not in its place.
        expect(navigation.push).toHaveBeenCalledWith('ChangeTag', { tagId: 'jazz' });
        await write('New sub tag', 'Swing');
        await press('Add the sub tag');
        expect(button('Blues/Swing, No tracks yet')).toBeTruthy();
        expect((await stored()).tags.at(-1)).toEqual(expect.objectContaining({ name: 'Swing', parent: 'blues' }));
        await write('New sub tag', 'a/b');
        await press('Add the sub tag');
        expect(screen.getByText('A slash can’t be used here.')).toBeTruthy();
    });

    it('has no sub tags for a sub tag', async () => {
        await open('jazz');
        expect(screen.getByLabelText('Name').props.value).toBe('Jazz');
        expect(screen.getByText(/^It stands under Blues, as Blues\/Jazz\./)).toBeTruthy();
        expect(screen.queryByText('Sub tags')).toBeNull();
        expect(screen.queryByLabelText('New sub tag')).toBeNull();
    });

    it('says where it is used, with its sub tags', async () => {
        await storeSetup('Thursday 18:00', 'real');
        await open();
        expect(screen.getByText('Step 2')).toBeTruthy();
        expect(screen.getByText('Thursday 18:00')).toBeTruthy();
        expect(screen.getByText('3')).toBeTruthy();
    });

    it('asks before it deletes, and names what goes', async () => {
        const alert = jest.spyOn(Alert, 'alert').mockImplementation(() => {});
        await storeSetup('Thursday 18:00', 'real');
        await open();
        await press('Delete this tag');
        const [title, text, buttons] = alert.mock.calls[0];
        expect(title).toBe('Delete “Blues”?');
        expect(text).toBe(
            'Its sub tags Blues/Jazz and Blues/blues are deleted too. They are taken off 3 tracks. The tracks stay in your playlists.'
            + '\n\nStep 2 of the pattern and the setup Thursday 18:00 use it. That step is passed over until you choose another tag. The music goes on.',
        );
        expect(buttons?.map(({ text: name, style }) => [name, style])).toEqual([['Keep it', 'cancel'], ['Delete', 'destructive']]);
        expect((await stored()).tags).toHaveLength(5);

        await act(async () => buttons![1].onPress!());
        const after = await stored();
        expect(after.tags.map(({ id }) => id)).toEqual(['easy', 'last']);
        expect(after.tracks).toEqual({ mid: ['easy'] });
        expect(after.gone).toEqual({ blues: 'Blues', jazz: 'Blues/Jazz', real: 'Blues/blues' });
        expect(navigation.goBack).toHaveBeenCalledTimes(1);
    });

    it('says so for a tag that is not there, and when the tags could not be read', async () => {
        const { unmount } = await open('other');
        expect(screen.getByText('This tag is deleted.')).toBeTruthy();
        await unmount();
        await breakTags();
        await open('blues', { tags: undefined });
        expect(screen.getByText("Couldn't read your tags")).toBeTruthy();
    });
});
