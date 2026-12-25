import React from 'react';
import { AppState, Linking, StyleSheet } from 'react-native';
import { act, render, screen, userEvent } from '@testing-library/react-native';
import { trackPlace } from '../../../helpers/spotifyLinks';
import { SpotifyLink } from '../SpotifyLink';
import { SpotifyLogo } from '../SpotifyLogo';

jest.mock('@react-native-firebase/analytics', () => ({ getAnalytics: jest.fn(), logEvent: jest.fn() }));

const place = trackPlace('spotify:track:abc');
let openURL: jest.SpyInstance;
let canOpenURL: jest.SpyInstance;
beforeEach(() => {
    openURL = jest.spyOn(Linking, 'openURL').mockResolvedValue(undefined);
    canOpenURL = jest.spyOn(Linking, 'canOpenURL').mockResolvedValue(true);
});
afterEach(() => jest.restoreAllMocks());

it("says it in Spotify's words, and opens the track", async () => {
    await render(<SpotifyLink place={place} what="this track" />);
    expect(screen.getByText('OPEN SPOTIFY')).toBeTruthy();
    expect(screen.getByTestId('spotify-logo')).toBeTruthy();
    await userEvent.press(screen.getByRole('link', { name: 'Open Spotify' }));
    expect(openURL).toHaveBeenCalledWith('spotify:track:abc');
});

it('leads to the store without the Spotify app, until it is there', async () => {
    let comeBack: (state: 'active') => void = () => {};
    jest.spyOn(AppState, 'addEventListener').mockImplementation((_event, listener) => {
        comeBack = listener as typeof comeBack;
        return { remove: jest.fn() } as unknown as ReturnType<typeof AppState.addEventListener>;
    });
    canOpenURL.mockResolvedValue(false);
    await render(<SpotifyLink place={place} variant="words" />);
    expect(await screen.findByText('GET SPOTIFY FREE')).toBeTruthy();
    expect(screen.queryByTestId('spotify-logo')).toBeNull();
    await userEvent.press(screen.getByRole('link', { name: 'Get Spotify free' }));
    expect(openURL).toHaveBeenCalledWith(expect.stringMatching(/^https:\/\/(apps\.apple|play\.google)\.com\//));

    canOpenURL.mockResolvedValue(true);
    await act(async () => comeBack('active'));
    expect(screen.getByText('OPEN SPOTIFY')).toBeTruthy();
});

// Spotify's design guidelines: 70 px for the full logo, 21 px for the symbol.
it('is never smaller than Spotify allows', async () => {
    await render(<><SpotifyLogo /><SpotifyLogo icon /></>);
    expect(StyleSheet.flatten(screen.getByTestId('spotify-logo').props.style).width).toBeGreaterThanOrEqual(70);
    expect(StyleSheet.flatten(screen.getByTestId('spotify-icon').props.style).width).toBeGreaterThanOrEqual(21);
});
