import React, { useState } from 'react';
import { Alert, Linking, Platform } from 'react-native';
import { act, render, screen, userEvent } from '@testing-library/react-native';
import { logEvent } from '@react-native-firebase/analytics';
import { NowPlayingContext } from '../../context/NowPlayingContext';
import { AppContext } from '../../context/SpotifyContext';
import { AuthenticateScreen } from '../Authenticate';
import { PremiumRequiredScreen } from '../PremiumRequired';
import { STARTING_MS, WelcomeScreen } from '../Welcome';

jest.mock('react-native-safe-area-context', () => jest.requireActual('react-native-safe-area-context/jest/mock').default);
jest.mock('../../context/SpotifyContext', () => ({ AppContext: jest.requireActual<typeof import('react')>('react').createContext({}) }));
jest.mock('@react-native-async-storage/async-storage', () => jest.requireActual('@react-native-async-storage/async-storage/jest/async-storage-mock'));
jest.mock('@react-native-firebase/database', () => ({}));
jest.mock('../../../modules/expo-audio-activity', () => ({
    isDuckingAvailable: false, isAudioActivityAvailable: false, isAudioPlaying: () => false, playSound: jest.fn(),
}));
jest.mock('@react-native-firebase/analytics', () => ({ getAnalytics: jest.fn(), logEvent: jest.fn() }));

type Outcome = 'signedIn' | 'cancelled' | 'failed';

const navigation = { navigate: jest.fn(), setOptions: jest.fn(), goBack: jest.fn() };
const setUserPressedConnected = jest.fn();
const authenticate = jest.fn();
let finish: (outcome: Outcome) => Promise<void>;

// Signs in the way SpotifyContext does: a cancelled sign-in ends its promise,
// and every sign-in that ends says nobody is signing in any more.
const Spotify = ({ children, ...context }: { children: React.ReactNode } & Record<string, unknown>) => {
    const [authenticating, setAuthenticating] = useState(false);
    const [resolver] = useState<{ current?: (outcome: Outcome) => void }>({});
    const value = {
        isConnected: false,
        userPressedConnected: false,
        user: {},
        setUserPressedConnected,
        clearError: jest.fn(),
        reconnect: jest.fn(),
        disconnect: jest.fn(),
        authenticating,
        authenticate: () => {
            authenticate();
            setAuthenticating(true);
            return new Promise<Outcome>((resolve) => {
                resolver.current = (outcome) => {
                    setAuthenticating(false);
                    resolve(outcome);
                };
                finish = async (outcome) => { await act(async () => resolver.current?.(outcome)); };
            });
        },
        cancelAuthenticate: () => {
            setAuthenticating(false);
            const end = resolver.current;
            Promise.resolve().then(() => end?.('cancelled'));
        },
        ...context,
    };
    return <AppContext.Provider value={value as any}>{children}</AppContext.Provider>;
};

const button = (name: string) => screen.getByRole('button', { name });

beforeEach(() => {
    jest.clearAllMocks();
    jest.useFakeTimers();
});

afterEach(() => {
    jest.useRealTimers();
    jest.restoreAllMocks();
});

describe('WelcomeScreen, signed out', () => {
    const open = () => render(<Spotify><WelcomeScreen navigation={navigation} /></Spotify>);

    it('says what is needed before connecting', async () => {
        await open();
        expect(screen.getByText('Your playlists, at your tempo')).toBeTruthy();
        expect(screen.getByText('Needs Spotify Premium.')).toBeTruthy();
        expect(screen.getByText("Plays only the tracks at the tempo you pick. It never changes a track's speed.")).toBeTruthy();
    });

    it('waits for Spotify while connecting, and remembers that the user asked', async () => {
        await open();
        await userEvent.press(button('Connect Spotify'));
        expect(screen.getByText('Waiting for Spotify')).toBeTruthy();
        expect(logEvent).toHaveBeenCalledWith(undefined, 'connect_spotify');
        expect(setUserPressedConnected).not.toHaveBeenCalled();
        await finish('signedIn');
        expect(setUserPressedConnected).toHaveBeenCalledWith(true);
    });

    it.each(['cancelled', 'failed'] as const)('is back at the start when the sign-in is %s', async (outcome) => {
        await open();
        await userEvent.press(button('Connect Spotify'));
        await finish(outcome);
        expect(button('Connect Spotify')).toBeTruthy();
        expect(setUserPressedConnected).not.toHaveBeenCalled();
    });

    it('can cancel', async () => {
        await open();
        await userEvent.press(button('Connect Spotify'));
        await userEvent.press(button('Cancel'));
        expect(button('Connect Spotify')).toBeTruthy();
    });

    it('opens Spotify again, and goes on waiting', async () => {
        await open();
        await userEvent.press(button('Connect Spotify'));
        await userEvent.press(button('Open Spotify again'));
        expect(authenticate).toHaveBeenCalledTimes(2);
        expect(screen.getByText('Waiting for Spotify')).toBeTruthy();
        // One press of Connect is one event.
        expect(logEvent).toHaveBeenCalledTimes(1);
        await userEvent.press(button('Cancel'));
        expect(button('Connect Spotify')).toBeTruthy();
    });

    it('does not offer to open Spotify again on Android, where that fails', async () => {
        jest.replaceProperty(Platform, 'OS', 'android');
        await open();
        await userEvent.press(button('Connect Spotify'));
        expect(screen.getByText('Waiting for Spotify')).toBeTruthy();
        expect(screen.queryByRole('button', { name: 'Open Spotify again' })).toBeNull();
        expect(screen.queryByText(/Cancel and connect again/)).toBeNull();
        expect(button('Cancel')).toBeTruthy();
    });

    it('has a tempo counter without connecting', async () => {
        await open();
        await userEvent.press(button('Tap a tempo without connecting'));
        expect(navigation.navigate).toHaveBeenCalledWith('Tempo');
    });
});

describe('WelcomeScreen, signed in', () => {
    it('leads to the playlists, and to supporting Tempofy', async () => {
        jest.spyOn(Linking, 'openURL').mockResolvedValue(undefined);
        await render(
            <Spotify isConnected user={{ display_name: 'Alex' }}><WelcomeScreen navigation={navigation} /></Spotify>,
        );
        expect(screen.getByText('Welcome, Alex')).toBeTruthy();
        await userEvent.press(button('Show my playlists'));
        expect(navigation.navigate).toHaveBeenCalledWith('Playlist');
        await userEvent.press(button('Read more'));
        expect(logEvent).toHaveBeenCalledWith(undefined, 'read_more');
    });
});

describe('AuthenticateScreen', () => {
    it('says what to do when Spotify cannot be reached, and tries again from there', async () => {
        const alert = jest.spyOn(Alert, 'alert').mockImplementation(() => {});
        const reconnect = jest.fn(async () => undefined);
        await render(
            <Spotify isConnected error="Connection refused" errorKind="connection">
                <NowPlayingContext.Provider value={{ reconnect } as never}><AuthenticateScreen /></NowPlayingContext.Provider>
            </Spotify>,
        );
        expect(alert).toHaveBeenCalledTimes(1);
        expect(alert.mock.calls[0][1]).toMatch(/^Open Spotify to start playing, then come back/);
        await act(async () => alert.mock.calls[0][2]?.find(({ text }) => text === 'Open Spotify')?.onPress?.());
        expect(reconnect).toHaveBeenCalledTimes(1);
    });

    const open = async (context: object) => {
        const view = await render(<Spotify {...context}><AuthenticateScreen /></Spotify>);
        await act(async () => { jest.advanceTimersByTime(500); });
        return view;
    };

    it('stays away until the user has to sign in', async () => {
        await open({ userPressedConnected: false });
        expect(screen.queryByRole('button', { name: 'Connect Spotify' })).toBeNull();
    });

    it('covers the app after signing out, and can be put off', async () => {
        await open({ userPressedConnected: true });
        await userEvent.press(button('Not now'));
        expect(setUserPressedConnected).toHaveBeenCalledWith(false);
    });

    it('waits for Spotify, and cancel leads back to connecting', async () => {
        await open({ userPressedConnected: true });
        await userEvent.press(button('Connect Spotify'));
        expect(screen.getByText('Waiting for Spotify')).toBeTruthy();
        await userEvent.press(button('Cancel'));
        expect(button('Connect Spotify')).toBeTruthy();
    });

    it('does not offer to connect again while it closes after signing in', async () => {
        const view = await open({ userPressedConnected: true });
        await view.rerender(<Spotify userPressedConnected isConnected><AuthenticateScreen /></Spotify>);
        expect(screen.queryByRole('button', { name: 'Connect Spotify' })).toBeNull();
        await act(async () => { jest.advanceTimersByTime(500); });
        expect(screen.queryByText('Waiting for Spotify')).toBeNull();
    });

    it('has the counter on top of it', async () => {
        await open({ userPressedConnected: true });
        await userEvent.press(button('Tap a tempo without connecting'));
        expect(screen.getByText('BPM counter')).toBeTruthy();
        await userEvent.press(button('Back'));
        expect(button('Connect Spotify')).toBeTruthy();
    });

    it('says why a sign-in failed, once', async () => {
        const alert = jest.spyOn(Alert, 'alert').mockImplementation(() => {});
        await open({ userPressedConnected: true, error: 'Update the Spotify app', errorKind: 'auth' });
        expect(alert).toHaveBeenCalledTimes(1);
        expect(alert.mock.calls[0].slice(0, 2)).toEqual(['Could not connect to Spotify', 'Update the Spotify app']);
    });
});

describe('PremiumRequiredScreen', () => {
    const disconnect = jest.fn();
    const open = (context: object) => render(
        <Spotify isConnected disconnect={disconnect} user={{ display_name: 'Alex Morgan', product: 'free' }} {...context}><PremiumRequiredScreen /></Spotify>,
    );

    it.each([true, undefined])('stays away when Premium is %s', async (isPremium) => {
        await open({ isPremium });
        expect(screen.queryByText('Spotify Premium is needed')).toBeNull();
        expect(logEvent).not.toHaveBeenCalled();
    });

    it('names the account and the plan', async () => {
        await open({ isPremium: false });
        expect(screen.getByText('Alex Morgan')).toBeTruthy();
        expect(screen.getByText('Spotify Free')).toBeTruthy();
        expect(logEvent).toHaveBeenCalledWith(undefined, 'spotify_not_premium', { product: 'free' });
        await userEvent.press(button('Use another account'));
        expect(disconnect).toHaveBeenCalledTimes(1);
    });

    it('does not call an unknown plan free', async () => {
        await open({ isPremium: false, user: { display_name: 'Alex Morgan' } });
        expect(screen.queryByText(/free plan/)).toBeNull();
        expect(screen.getByText('Not Premium')).toBeTruthy();
    });

    it('still has the BPM counter', async () => {
        await open({ isPremium: false });
        await userEvent.press(button('BPM counter only, no music'));
        expect(screen.getByText('BPM counter')).toBeTruthy();
        await userEvent.press(button('Back'));
        expect(screen.getByText('Spotify Premium is needed')).toBeTruthy();
    });
});

it('does not keep the connect screen away for long on a bad network', async () => {
    jest.useFakeTimers();
    await render(<Spotify restoring><WelcomeScreen navigation={navigation} /></Spotify>);
    await act(async () => { jest.advanceTimersByTime(STARTING_MS); });
    expect(screen.queryByLabelText('Starting Tempofy')).toBeNull();
    expect(screen.getByRole('button', { name: /Connect/ })).toBeTruthy();
    jest.useRealTimers();
});

it('waits with the connect screen until it is known whether somebody is signed in', async () => {
    const { rerender } = await render(<Spotify restoring><WelcomeScreen navigation={navigation} /></Spotify>);
    expect(screen.getByLabelText('Starting Tempofy')).toBeTruthy();
    expect(screen.queryByRole('button', { name: /Connect/ })).toBeNull();
    await rerender(<Spotify restoring={false} isConnected user={{ display_name: 'Alex' }}><WelcomeScreen navigation={navigation} /></Spotify>);
    expect(screen.getByText('Welcome, Alex')).toBeTruthy();
});
