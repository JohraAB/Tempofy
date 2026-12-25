import React, { useContext, useEffect } from 'react';
import { AppState, AppStateStatus } from 'react-native';
import { act, render } from '@testing-library/react-native';
import AsyncStorage from '@react-native-async-storage/async-storage';
import { track } from '../../engine/testing/harness';
import { REFRESH_TOKEN_STORAGE_KEY } from '../../spotify/config';
import { NowPlayingContext, NowPlayingContextProvider } from '../NowPlayingContext';
import { AppContext, AppContextProvider } from '../SpotifyContext';

// "Reconnect" from the button to the SDK, with a Spotify that behaves as the
// SDK's iOS code does (ios/SpotifyAppRemoteConnection.swift, 2.3.2): one attempt
// at a time, no end to an attempt that is not answered, and a plain connect
// that cannot reach a Spotify that is asleep.

interface MockSpotify {
    connected: boolean;
    asleep: boolean;
    playing: string | null;
    lastTrack: string;
    /** What happens when Spotify is opened: the user is sent back, comes back alone, to a Spotify that is awake or asleep, or it cannot be opened. */
    opens: 'sendsBack' | 'comesBackAlone' | 'comesBackToNothing' | 'cannotOpen';
    opened: number;
    tokens: string[];
    calls: string[];
    pending: { reject: (err: unknown) => void } | null;
    listeners: Map<string, (event: unknown) => void>;
    refresh: () => Promise<unknown>;
    appState: (state: AppStateStatus) => void;
}

let mockSpotify: MockSpotify;

jest.mock('@wwdrew/expo-spotify-sdk', () => {
    const failed = (message: string) => Object.assign(new Error(message), { code: 'CONNECTION_FAILED' });
    const emit = (name: string, event: unknown) => mockSpotify.listeners.get(name)?.(event);
    const setConnected = (connected: boolean) => {
        mockSpotify.connected = connected;
        emit('connectionStateChange', { state: connected ? 'connected' : 'disconnected' });
    };
    const report = () => emit('playerStateChange', {
        isPaused: mockSpotify.playing === null,
        playbackPosition: 0,
        track: { uri: mockSpotify.lastTrack, name: '', duration: 200000, artist: { name: '' } },
    });
    const play = (uri: string) => {
        mockSpotify.lastTrack = uri || mockSpotify.lastTrack;
        mockSpotify.playing = mockSpotify.lastTrack;
        report();
    };
    const begin = (start: (attempt: { resolve: () => void; reject: (err: unknown) => void }) => void) => new Promise<void>((resolve, reject) => {
        if (mockSpotify.pending) {
            reject(failed('A connection attempt is already in progress'));
            return;
        }
        const attempt = {
            resolve: () => { mockSpotify.pending = null; setConnected(true); resolve(); },
            reject: (err: unknown) => { mockSpotify.pending = null; setConnected(false); reject(err); },
        };
        mockSpotify.pending = attempt;
        start(attempt);
    });
    const command = (name: string, work: () => void) => async () => {
        if (!mockSpotify.connected) throw Object.assign(new Error('requires an active connection'), { code: 'NOT_CONNECTED' });
        mockSpotify.calls.push(name);
        work();
    };
    return {
        Auth: { refresh: () => mockSpotify.refresh(), cancelPending: async () => undefined },
        SpotifyURI: { from: (uri: string) => uri },
        AppRemote: {
            isConnected: () => mockSpotify.connected,
            connect: async (token: string) => {
                if (mockSpotify.connected) return;
                mockSpotify.tokens.push(token);
                await begin(({ resolve, reject }) => {
                    if (mockSpotify.asleep) reject(failed('Connection refused'));
                    else resolve();
                });
            },
            authorizeAndPlay: async (token: string, uri = '') => {
                if (mockSpotify.connected) {
                    play(uri);
                    return;
                }
                mockSpotify.tokens.push(token);
                await begin(({ resolve, reject }) => {
                    if (mockSpotify.opens === 'cannotOpen') {
                        reject(failed('could not open the Spotify app'));
                        return;
                    }
                    mockSpotify.opened++;
                    mockSpotify.appState('background');
                    setTimeout(() => {
                        mockSpotify.asleep = mockSpotify.opens === 'comesBackToNothing';
                        if (mockSpotify.opens === 'sendsBack') play(uri);
                        mockSpotify.appState('active');
                        if (mockSpotify.opens === 'sendsBack') resolve();
                    }, 1500);
                });
            },
            disconnect: async () => {
                mockSpotify.pending?.reject(failed('Disconnected before connection completed'));
                setConnected(false);
            },
            addListener: (name: string, listener: (event: unknown) => void) => {
                mockSpotify.listeners.set(name, listener);
                return { remove: () => mockSpotify.listeners.delete(name) };
            },
        },
        Player: {
            play: (uri: string) => command(`play ${uri.slice(-1)}`, () => play(uri))(),
            pause: () => command('pause', () => { mockSpotify.playing = null; report(); })(),
            resume: () => command('resume', () => play(''))(),
            seekTo: () => command('seek', () => {})(),
            queue: () => command('queue', () => {})(),
            skipNext: () => command('skip', () => {})(),
            getPlayerState: async () => {
                if (!mockSpotify.connected) throw Object.assign(new Error('requires an active connection'), { code: 'NOT_CONNECTED' });
                return {
                    isPaused: mockSpotify.playing === null, playbackPosition: 0,
                    track: { uri: mockSpotify.lastTrack, name: '', duration: 200000, artist: { name: '' } },
                };
            },
            addListener: (name: string, listener: (event: unknown) => void) => {
                mockSpotify.listeners.set(name, listener);
                return { remove: () => mockSpotify.listeners.delete(name) };
            },
        },
    };
});
jest.mock('@react-native-async-storage/async-storage', () => jest.requireActual('@react-native-async-storage/async-storage/jest/async-storage-mock'));
jest.mock('@react-native-firebase/analytics', () => ({ getAnalytics: jest.fn(), logEvent: jest.fn() }));
jest.mock('@react-native-firebase/database', () => ({}));
jest.mock('../../spotify/webApi', () => ({ createSpotifyDataApi: () => ({ getMe: async () => ({ body: { product: 'premium' } }) }) }));
jest.mock('../../../modules/expo-audio-activity', () => ({
    isDuckingAvailable: false, isAudioActivityAvailable: false, isAudioPlaying: () => false, playSound: jest.fn(),
}));

let app: React.ContextType<typeof AppContext>;
let now: React.ContextType<typeof NowPlayingContext>;
const Probe = () => {
    const appValue = useContext(AppContext);
    const nowValue = useContext(NowPlayingContext);
    useEffect(() => {
        app = appValue;
        now = nowValue;
    });
    return null;
};

const a = track('a');
const b = track('b');
const source = { id: 'p', name: 'List', tracks: [a, b] };
const advance = (ms: number) => act(async () => { await jest.advanceTimersByTimeAsync(ms); });
const select = () => act(async () => now.selectTrack(a, source, [b]));

/** Spotify closed the connection, as it does after half a minute without music, and iOS put it to sleep. */
const fallAsleep = () => act(async () => {
    mockSpotify.connected = false;
    mockSpotify.asleep = true;
    mockSpotify.playing = null;
    mockSpotify.listeners.get('connectionStateChange')?.({ state: 'disconnected' });
});

let day = 0;
let view: Awaited<ReturnType<typeof render>>;

beforeEach(async () => {
    // The session is one for the whole file: its token from the test before is old by now.
    jest.useFakeTimers({ now: new Date(2027, 0, ++day) });
    jest.spyOn(console, 'log').mockImplementation(() => {});
    const appListeners = new Set<(state: AppStateStatus) => void>();
    AppState.currentState = 'active';
    jest.spyOn(AppState, 'addEventListener').mockImplementation((type, listener) => {
        const listen = listener as (state: AppStateStatus) => void;
        if (type === 'change') appListeners.add(listen);
        return { remove: () => appListeners.delete(listen) } as never;
    });
    let tokens = 0;
    mockSpotify = {
        connected: false, asleep: false, playing: null, lastTrack: 'spotify:track:z', opens: 'sendsBack', opened: 0,
        tokens: [], calls: [], pending: null, listeners: new Map(),
        refresh: async () => ({ accessToken: `token-${++tokens}`, refreshToken: 'refresh', expirationDate: Date.now() + 3600000, scopes: [] }),
        appState: (state) => {
            AppState.currentState = state;
            [...appListeners].forEach(listen => listen(state));
        },
    };
    await AsyncStorage.setItem(REFRESH_TOKEN_STORAGE_KEY, 'refresh');
});

afterEach(async () => {
    await view.unmount();
    jest.useRealTimers();
    jest.restoreAllMocks();
});

const open = async () => {
    view = await render(<AppContextProvider><NowPlayingContextProvider><Probe /></NowPlayingContextProvider></AppContextProvider>);
    await advance(100);
    await act(async () => mockSpotify.appState('active'));
    await advance(100);
    expect(app.remoteConnected).toBe(true);
};

describe('Reconnect on an iPhone', () => {
    it('works after an attempt that Spotify never answered', async () => {
        await open();
        await fallAsleep();
        // Tempofy opened Spotify. The user came back on their own, and Spotify went to sleep.
        mockSpotify.opens = 'comesBackToNothing';
        await select();
        await advance(20000);
        // Another try fails too: here "Reconnect" comes up at the latest.
        mockSpotify.opens = 'cannotOpen';
        await act(async () => now.selectTrack(b, source, [a]));
        await advance(20000);
        expect(now.connectionLost).toBe(true);
        mockSpotify.opens = 'sendsBack';
        const opened = mockSpotify.opened;
        await act(async () => now.retry());
        await advance(3000);
        expect(mockSpotify.opened).toBe(opened + 1);
        expect(now.connectionLost).toBe(false);
        expect(mockSpotify.playing).toBe(b.uri);
        expect(app.remoteConnected).toBe(true);
    });

    it('plays the track also when the user comes back on their own', async () => {
        await open();
        await fallAsleep();
        mockSpotify.opens = 'comesBackAlone';
        await select();
        await advance(8000);
        expect(mockSpotify.opened).toBe(1);
        expect(app.remoteConnected).toBe(true);
        expect(mockSpotify.playing).toBe(a.uri);
        expect(now.phase).toBe('playing');
    });

    it('uses a new token when the old one has expired', async () => {
        await open();
        await fallAsleep();
        const used = mockSpotify.tokens[mockSpotify.tokens.length - 1];
        // The phone was asleep: no timer has refreshed it.
        jest.setSystemTime(Date.now() + 2 * 3600000);
        await select();
        await advance(3000);
        expect(mockSpotify.tokens[mockSpotify.tokens.length - 1]).not.toBe(used);
        expect(now.phase).toBe('playing');
    });

    it('shows that it is trying, opens Spotify once for two presses, and says what to do when it fails', async () => {
        await open();
        await fallAsleep();
        mockSpotify.opens = 'cannotOpen';
        await select();
        await advance(100);
        expect(now.connectionLost).toBe(true);
        expect(app.error).toBeUndefined();
        await act(async () => {
            now.retry();
            now.retry();
        });
        await advance(400);
        // It has failed by now. The button still turns.
        expect(now.reconnecting).toBe(true);
        await advance(500);
        expect(now.reconnecting).toBe(false);
        expect(app.errorKind).toBe('connection');

        mockSpotify.opens = 'sendsBack';
        await act(async () => {
            now.retry();
            now.retry();
        });
        await advance(3000);
        expect(mockSpotify.opened).toBe(1);
        expect(now.phase).toBe('playing');
    });

    it('says that it is the internet when no token can be had', async () => {
        await open();
        await fallAsleep();
        jest.setSystemTime(Date.now() + 2 * 3600000);
        mockSpotify.refresh = async () => { throw Object.assign(new Error('offline'), { code: 'NETWORK_ERROR' }); };
        await select();
        await advance(100);
        expect(now.connectionLost).toBe(true);
        await act(async () => now.retry());
        await advance(1000);
        expect(app.error).toMatch(/Check your internet connection/);
        expect(mockSpotify.opened).toBe(0);
    });

    it('keeps the music paused when it was paused', async () => {
        await open();
        await select();
        await advance(1000);
        await act(async () => now.togglePlayPause());
        await advance(100);
        expect(now.phase).toBe('paused');
        await fallAsleep();
        await act(async () => { now.reconnect(); });
        await advance(3000);
        expect(mockSpotify.opened).toBe(1);
        expect(app.remoteConnected).toBe(true);
        expect(mockSpotify.playing).toBeNull();
        expect(now.phase).toBe('paused');
    });

    it('starts nothing when nothing was playing', async () => {
        await open();
        await fallAsleep();
        await act(async () => { now.reconnect(); });
        await advance(3000);
        expect(app.remoteConnected).toBe(true);
        expect(mockSpotify.playing).toBeNull();
    });
});
