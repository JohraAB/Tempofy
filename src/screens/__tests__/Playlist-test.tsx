import React from 'react';
import AsyncStorage from '@react-native-async-storage/async-storage';
import { Linking, useWindowDimensions } from 'react-native';
import { act, fireEvent, render, screen, userEvent, within } from '@testing-library/react-native';
import { AppContext } from '../../context/SpotifyContext';
import { getUserPlaylists } from '../../helpers/data';
import { PlaylistScreen } from '../Playlist';

jest.mock('@react-native-async-storage/async-storage', () => (
    jest.requireActual('@react-native-async-storage/async-storage/jest/async-storage-mock')
));
jest.mock('react-native/Libraries/Utilities/useWindowDimensions', () => ({ __esModule: true, default: jest.fn() }));
jest.mock('../../context/SpotifyContext', () => ({ AppContext: jest.requireActual<typeof import('react')>('react').createContext({}) }));
jest.mock('@react-native-firebase/analytics', () => ({ getAnalytics: jest.fn(), logEvent: jest.fn() }));
jest.mock('../../helpers/data', () => ({ getUserPlaylists: jest.fn() }));

const mockedGet = getUserPlaylists as jest.Mock;

const playlists = [
    { id: '1', name: 'Thursday spin class', tracks: { total: 12 }, images: [] },
    { id: '2', name: 'Sunday long run', tracks: { total: 48 }, images: [] },
    { id: '3', name: 'Dance cardio 130', tracks: { total: 31 }, images: [] },
];

const navigation = { navigate: jest.fn(), goBack: jest.fn(), setOptions: jest.fn(), canGoBack: jest.fn(() => true) };
const setUserPressedConnected = jest.fn();

const tree = (context: object = {}) => (
    <AppContext.Provider value={{ isConnected: true, api: {}, user: { id: 'anna' }, setUserPressedConnected, ...context } as any}>
        <PlaylistScreen navigation={navigation} />
    </AppContext.Provider>
);

/** The playlist rows, top to bottom. */
const rows = () => screen.queryAllByRole('button', { name: /, \d+ tracks$/ }).map(row => row.props.accessibilityLabel.split(',')[0]);

// Jest's own window has text twice the normal size.
const useWindow = (window: object = {}) => {
    (useWindowDimensions as jest.Mock).mockReturnValue({ width: 390, height: 844, scale: 3, fontScale: 1, ...window });
};

beforeEach(async () => {
    jest.clearAllMocks();
    useWindow();
    await AsyncStorage.clear();
    mockedGet.mockResolvedValue(playlists);
});

it('shows placeholders while loading, then the playlists', async () => {
    let finish: (items: unknown) => void = () => {};
    mockedGet.mockReturnValue(new Promise((resolve) => { finish = resolve; }));
    await render(tree());
    expect(screen.getByText('Loading your playlists from Spotify')).toBeTruthy();
    expect(screen.getAllByTestId('skeleton-row', { includeHiddenElements: true })).toHaveLength(8);

    await act(async () => finish(playlists));
    expect(screen.queryByText('Loading your playlists from Spotify')).toBeNull();
    expect(rows()).toEqual(['Thursday spin class', 'Sunday long run', 'Dance cardio 130']);
});

it('says what to do when loading fails, and loads again', async () => {
    mockedGet.mockRejectedValueOnce(new Error('Network request failed'));
    await render(tree());
    expect(screen.getByText("Couldn't load your playlists")).toBeTruthy();
    expect(screen.getByText(/Check your internet connection/)).toBeTruthy();

    await userEvent.press(screen.getByRole('button', { name: 'Try again' }));
    expect(rows()).toHaveLength(3);
    expect(mockedGet).toHaveBeenCalledTimes(2);
});

it('does not blame the connection when Spotify answered with an error', async () => {
    mockedGet.mockRejectedValueOnce(Object.assign(new Error('x'), { statusCode: 502 }));
    await render(tree());
    expect(screen.getByText(/Spotify answered with an error \(502\)/)).toBeTruthy();
    expect(screen.queryByText(/internet connection/)).toBeNull();
});

it('tries a failed load again when the profile arrives', async () => {
    mockedGet.mockRejectedValueOnce(new Error('offline'));
    const view = await render(tree({ user: {} }));
    expect(screen.getByText("Couldn't load your playlists")).toBeTruthy();
    await view.rerender(tree());
    expect(rows()).toHaveLength(3);
});

it('has a state for no playlists at all', async () => {
    mockedGet.mockResolvedValueOnce([]);
    await render(tree());
    expect(screen.getByText('No playlists yet')).toBeTruthy();
    await userEvent.press(screen.getByRole('button', { name: 'Load again' }));
    expect(rows()).toHaveLength(3);
});

it('searches, and gives a way back from no match', async () => {
    await render(tree());
    await fireEvent.changeText(screen.getByLabelText('Search playlists'), 'dance');
    expect(rows()).toEqual(['Dance cardio 130']);

    await fireEvent.changeText(screen.getByLabelText('Search playlists'), 'tango');
    expect(screen.getByText('No playlists match “tango”.')).toBeTruthy();
    await userEvent.press(screen.getAllByRole('button', { name: 'Clear search' })[0]);
    expect(rows()).toHaveLength(3);
});

it('sorts', async () => {
    await render(tree());
    expect(screen.getByRole('radio', { name: 'Spotify order' }).props.accessibilityState.checked).toBe(true);
    await userEvent.press(screen.getByRole('radio', { name: 'A to Z' }));
    expect(rows()).toEqual(['Dance cardio 130', 'Sunday long run', 'Thursday spin class']);
    await userEvent.press(screen.getByRole('radio', { name: 'Most tracks' }));
    expect(rows()).toEqual(['Sunday long run', 'Dance cardio 130', 'Thursday spin class']);
});

it('pins to the top, and still has it pinned the next time', async () => {
    const view = await render(tree());
    expect(screen.queryByText('Pinned')).toBeNull();
    await userEvent.press(screen.getByRole('button', { name: 'Pin Dance cardio 130' }));
    expect(screen.getByText('Pinned')).toBeTruthy();
    expect(rows()[0]).toBe('Dance cardio 130');
    await view.unmount();

    await render(tree());
    expect(rows()[0]).toBe('Dance cardio 130');
    await userEvent.press(screen.getByRole('button', { name: 'Unpin Dance cardio 130' }));
    expect(screen.queryByText('Pinned')).toBeNull();
});

it('opens a playlist, Settings, and goes back', async () => {
    await render(tree());
    await userEvent.press(screen.getByRole('button', { name: 'Sunday long run, 48 tracks' }));
    expect(navigation.navigate).toHaveBeenCalledWith('Tracks', { parent: playlists[1] });
    await userEvent.press(screen.getByRole('button', { name: 'Settings' }));
    expect(navigation.navigate).toHaveBeenCalledWith('Settings');
    await userEvent.press(screen.getByRole('button', { name: 'Back' }));
    expect(navigation.goBack).toHaveBeenCalledTimes(1);
});

it('asks to connect when signed out, and drops an answer for the old session', async () => {
    let finish: (items: unknown) => void = () => {};
    mockedGet.mockReturnValueOnce(new Promise((resolve) => { finish = resolve; }));
    const view = await render(tree());
    await view.rerender(tree({ isConnected: false, user: {} }));
    await act(async () => finish(playlists));
    expect(rows()).toEqual([]);

    await userEvent.press(screen.getByRole('button', { name: 'Connect Spotify' }));
    expect(setUserPressedConnected).toHaveBeenCalledWith(true);
});

it('says when the access to Spotify could not be renewed', async () => {
    mockedGet.mockRejectedValueOnce(Object.assign(new Error('x'), { code: 'TOKEN_SWAP_FAILED' }));
    await render(tree());
    expect(screen.getByText(/couldn't renew its access to Spotify/)).toBeTruthy();
    expect(screen.queryByText(/internet connection/)).toBeNull();
});

describe('the search field and the sort buttons', () => {
    const list = () => within(screen.getByTestId('playlists'));

    it('stay above the list', async () => {
        await render(tree());
        expect(screen.getByLabelText('Search playlists')).toBeTruthy();
        expect(list().queryByLabelText('Search playlists')).toBeNull();
        expect(list().queryByRole('radio', { name: 'A to Z' })).toBeNull();
    });

    it.each([
        ['in landscape', { width: 844, height: 390 }],
        ['with large text', { fontScale: 2 }],
    ])('scroll with the list %s, and still work', async (_name, window) => {
        useWindow(window);
        await render(tree());
        expect(screen.getAllByLabelText('Search playlists')).toHaveLength(1);
        await userEvent.press(list().getByRole('radio', { name: 'A to Z' }));
        await fireEvent.changeText(list().getByLabelText('Search playlists'), 'un');
        expect(rows()).toEqual(['Sunday long run']);
    });
});

it("shows Spotify's logo, and ends with the way to Spotify", async () => {
    const openURL = jest.spyOn(Linking, 'openURL').mockResolvedValue(undefined);
    jest.spyOn(Linking, 'canOpenURL').mockResolvedValue(true);
    await render(tree());

    // In the header, and with the link.
    expect(await screen.findAllByTestId('spotify-logo')).toHaveLength(2);
    await userEvent.press(screen.getByRole('link', { name: 'Open Spotify' }));
    expect(openURL).toHaveBeenCalledWith('spotify:');
});
