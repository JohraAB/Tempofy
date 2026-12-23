import type { SpotifySession } from '@wwdrew/expo-spotify-sdk';
import {
    MIN_REFRESH_INTERVAL_MS,
    NotSignedInError,
    REFRESH_MARGIN_MS,
    REFRESH_RETRY_DELAYS_MS,
    SessionConfig,
    SpotifySessionManager,
} from '../session';

const MINUTE = 60 * 1000;
const HOUR = 60 * MINUTE;
const START = 1_700_000_000_000;
const TOKEN_KEY = '@spotify:refreshToken';
const SWITCH_KEY = '@spotify:switchAccount';

const config: SessionConfig = {
    scopes: ['app-remote-control', 'streaming'],
    tokenSwapURL: 'https://example.test/swap',
    tokenRefreshURL: 'https://example.test/refresh',
    refreshTokenStorageKey: TOKEN_KEY,
    switchAccountStorageKey: SWITCH_KEY,
};

// An error the way the SDK's Auth throws it.
const authError = (code: string, message = code) => Object.assign(new Error(message), { code, namespace: 'Auth' });

const flush = async () => {
    for (let i = 0; i < 20; i++) {
        await Promise.resolve();
    }
};

// A clock the test moves by hand. `advance` runs the timers that come due on
// the way, like a running app; `jump` moves the time without running them,
// like an app that was in the background.
const createClock = () => {
    let now = START;
    let nextId = 1;
    const timers = new Map<number, { at: number; callback: () => void }>();
    return {
        clock: {
            now: () => now,
            setTimeout: (callback: () => void, ms: number) => {
                const id = nextId++;
                timers.set(id, { at: now + ms, callback });
                return id;
            },
            clearTimeout: (handle: unknown) => {
                timers.delete(handle as number);
            },
        },
        now: () => now,
        pendingDelays: () => [...timers.values()].map(timer => timer.at - now),
        jump: (ms: number) => {
            now += ms;
        },
        advance: async (ms: number) => {
            const target = now + ms;
            for (;;) {
                const due = [...timers.entries()]
                    .filter(([, timer]) => timer.at <= target)
                    .sort((a, b) => a[1].at - b[1].at)[0];
                if (!due) {
                    break;
                }
                timers.delete(due[0]);
                now = due[1].at;
                due[1].callback();
                await flush();
            }
            now = target;
        },
    };
};

const createStorage = (initial: Record<string, string> = {}) => {
    const data = new Map(Object.entries(initial));
    return {
        data,
        storage: {
            getItem: jest.fn(async (key: string) => data.get(key) ?? null),
            setItem: jest.fn(async (key: string, value: string) => {
                data.set(key, value);
            }),
            removeItem: jest.fn(async (key: string) => {
                data.delete(key);
            }),
        },
    };
};

const setup = (stored: Record<string, string> = {}) => {
    const time = createClock();
    const { data, storage } = createStorage(stored);
    const auth = {
        authenticate: jest.fn<Promise<SpotifySession>, [unknown]>(),
        refresh: jest.fn<Promise<SpotifySession>, [unknown]>(),
        cancelPending: jest.fn().mockResolvedValue(undefined),
    };
    // A session whose access token lasts `lifetime` from now.
    const session = (accessToken: string, refreshToken: string | null = null, lifetime = HOUR): SpotifySession => ({
        accessToken,
        refreshToken,
        expirationDate: time.now() + lifetime,
        scopes: config.scopes,
    });
    const manager = new SpotifySessionManager({ auth, storage, clock: time.clock, config });
    return { time, data, storage, auth, session, manager };
};

describe('SpotifySessionManager', () => {
    describe('at launch', () => {
        it('is signed out when no refresh token is stored', async () => {
            const { manager, auth } = setup();
            expect(manager.getSnapshot().status).toBe('restoring');

            await manager.restore();

            expect(manager.getSnapshot()).toEqual({ status: 'signedOut', accessToken: null, expiresAt: null });
            expect(auth.refresh).not.toHaveBeenCalled();
        });

        it('refreshes with the stored token and is signed in', async () => {
            const { manager, auth, session, time } = setup({ [TOKEN_KEY]: 'stored-refresh' });
            auth.refresh.mockResolvedValue(session('access-1'));

            await manager.restore();

            expect(auth.refresh).toHaveBeenCalledWith({
                refreshToken: 'stored-refresh',
                tokenRefreshURL: config.tokenRefreshURL,
                scopes: config.scopes,
            });
            expect(manager.getSnapshot()).toEqual({
                status: 'signedIn',
                accessToken: 'access-1',
                expiresAt: time.now() + HOUR,
            });
        });

        it('keeps the stored refresh token when the refresh returns none, and stores a new one when it does', async () => {
            const kept = setup({ [TOKEN_KEY]: 'stored-refresh' });
            kept.auth.refresh.mockResolvedValue(kept.session('access-1', null));
            await kept.manager.restore();
            expect(kept.data.get(TOKEN_KEY)).toBe('stored-refresh');

            const rotated = setup({ [TOKEN_KEY]: 'stored-refresh' });
            rotated.auth.refresh.mockResolvedValue(rotated.session('access-1', 'rotated-refresh'));
            await rotated.manager.restore();
            expect(rotated.data.get(TOKEN_KEY)).toBe('rotated-refresh');
        });

        it('keeps the user signed in, and the token stored, when the refresh fails for lack of network', async () => {
            const { manager, auth, data, storage } = setup({ [TOKEN_KEY]: 'stored-refresh' });
            auth.refresh.mockRejectedValue(authError('NETWORK_ERROR', 'The Internet connection appears to be offline.'));

            await manager.restore();

            expect(manager.getSnapshot()).toEqual({ status: 'signedIn', accessToken: null, expiresAt: null });
            expect(data.get(TOKEN_KEY)).toBe('stored-refresh');
            expect(storage.removeItem).not.toHaveBeenCalled();
        });

        it('keeps the user signed in when the token server fails or the error is unknown', async () => {
            for (const error of [authError('TOKEN_SWAP_FAILED', 'HTTP 500'), authError('UNKNOWN'), new Error('timeout')]) {
                const { manager, auth, data } = setup({ [TOKEN_KEY]: 'stored-refresh' });
                auth.refresh.mockRejectedValue(error);

                await manager.restore();

                expect(manager.getSnapshot().status).toBe('signedIn');
                expect(data.get(TOKEN_KEY)).toBe('stored-refresh');
            }
        });

        it('signs out and deletes the token only when Spotify rejects the token itself', async () => {
            const { manager, auth, data } = setup({ [TOKEN_KEY]: 'stored-refresh' });
            auth.refresh.mockRejectedValue(authError('REFRESH_TOKEN_EXPIRED'));

            await manager.restore();
            await flush();

            expect(manager.getSnapshot()).toEqual({ status: 'signedOut', accessToken: null, expiresAt: null });
            expect(data.has(TOKEN_KEY)).toBe(false);
        });

        it('gets the token later when the app started offline', async () => {
            const { manager, auth, session, time } = setup({ [TOKEN_KEY]: 'stored-refresh' });
            auth.refresh.mockRejectedValueOnce(authError('NETWORK_ERROR'));
            await manager.restore();
            auth.refresh.mockResolvedValue(session('access-1'));

            await time.advance(REFRESH_RETRY_DELAYS_MS[0]);

            expect(auth.refresh).toHaveBeenCalledTimes(2);
            expect(manager.getSnapshot().accessToken).toBe('access-1');
        });

        it('waits longer after each failed attempt, up to five minutes', async () => {
            const { manager, auth, time } = setup({ [TOKEN_KEY]: 'stored-refresh' });
            auth.refresh.mockRejectedValue(authError('NETWORK_ERROR'));
            await manager.restore();

            const delays: number[] = [];
            for (let i = 0; i < 6; i++) {
                const [delay] = time.pendingDelays();
                delays.push(delay);
                await time.advance(delay);
            }

            expect(delays).toEqual([5000, 15000, 60000, 300000, 300000, 300000]);
            expect(manager.getSnapshot().status).toBe('signedIn');
        });
    });

    describe('during a session', () => {
        const signedIn = async (lifetime = HOUR) => {
            const context = setup({ [TOKEN_KEY]: 'stored-refresh' });
            context.auth.refresh.mockResolvedValueOnce(context.session('access-1', null, lifetime));
            await context.manager.restore();
            return context;
        };

        it('refreshes the token before it expires', async () => {
            const { manager, auth, session, time } = await signedIn();
            auth.refresh.mockImplementation(async () => session('access-2'));

            await time.advance(HOUR - REFRESH_MARGIN_MS - 1);
            expect(auth.refresh).toHaveBeenCalledTimes(1);

            await time.advance(1);
            expect(auth.refresh).toHaveBeenCalledTimes(2);
            expect(manager.getSnapshot().accessToken).toBe('access-2');
        });

        it('keeps refreshing, hour after hour', async () => {
            const { manager, auth, session, time } = await signedIn();
            let count = 1;
            auth.refresh.mockImplementation(async () => session(`access-${++count}`));

            await time.advance(3 * HOUR);

            // One at launch, then one every 55 minutes.
            expect(auth.refresh).toHaveBeenCalledTimes(4);
            expect(manager.getSnapshot().accessToken).toBe('access-4');
        });

        it('tells its listeners when the token changes', async () => {
            const { manager, auth, session, time } = await signedIn();
            const listener = jest.fn();
            const unsubscribe = manager.subscribe(listener);
            auth.refresh.mockImplementation(async () => session('access-2'));

            await time.advance(HOUR);
            expect(listener).toHaveBeenCalledTimes(1);

            unsubscribe();
            await time.advance(HOUR);
            expect(listener).toHaveBeenCalledTimes(1);
        });

        it('hands out the current token without refreshing while it is fresh', async () => {
            const { manager, auth } = await signedIn();

            await expect(manager.getAccessToken()).resolves.toBe('access-1');

            expect(auth.refresh).toHaveBeenCalledTimes(1);
        });

        it('refreshes on demand when the timer did not run (the app was in the background)', async () => {
            const { manager, auth, session, time } = await signedIn();
            auth.refresh.mockImplementation(async () => session('access-2'));
            time.jump(2 * HOUR);

            await expect(manager.getAccessToken()).resolves.toBe('access-2');
        });

        it('shares one refresh between callers that ask at the same time', async () => {
            const { manager, auth, session, time } = await signedIn();
            auth.refresh.mockImplementation(async () => session('access-2'));
            time.jump(2 * HOUR);

            const tokens = await Promise.all([manager.getAccessToken(), manager.getAccessToken(), manager.getAccessToken()]);

            expect(tokens).toEqual(['access-2', 'access-2', 'access-2']);
            expect(auth.refresh).toHaveBeenCalledTimes(2);
        });

        it('uses the old token while it lasts when a refresh fails, and stays signed in', async () => {
            const { manager, auth, time } = await signedIn();
            auth.refresh.mockRejectedValue(authError('NETWORK_ERROR'));
            time.jump(HOUR - MINUTE);

            await expect(manager.getAccessToken()).resolves.toBe('access-1');
            expect(manager.getSnapshot().status).toBe('signedIn');
        });

        it('fails with the refresh error once the old token has expired, still signed in', async () => {
            const { manager, auth, time, data } = await signedIn();
            auth.refresh.mockRejectedValue(authError('NETWORK_ERROR', 'offline'));
            time.jump(2 * HOUR);

            await expect(manager.getAccessToken()).rejects.toThrow('offline');
            expect(manager.getSnapshot().status).toBe('signedIn');
            expect(data.get(TOKEN_KEY)).toBe('stored-refresh');
        });

        it('signs out when Spotify rejects the refresh token mid-session', async () => {
            const { manager, auth, time, data } = await signedIn();
            auth.refresh.mockRejectedValue(authError('REFRESH_TOKEN_EXPIRED'));

            await time.advance(HOUR);

            expect(manager.getSnapshot().status).toBe('signedOut');
            expect(data.has(TOKEN_KEY)).toBe(false);
            expect(time.pendingDelays()).toEqual([]);
        });

        it('does not refresh again at once when a new token claims to be expired already', async () => {
            const { manager, auth, time } = await signedIn(-HOUR);

            await expect(manager.getAccessToken()).resolves.toBe('access-1');
            expect(auth.refresh).toHaveBeenCalledTimes(1);
            expect(time.pendingDelays()).toEqual([MIN_REFRESH_INTERVAL_MS]);
        });

        describe('after a 401 from the Web API', () => {
            it('refreshes and returns the new token', async () => {
                const { manager, auth, session } = await signedIn();
                auth.refresh.mockImplementation(async () => session('access-2'));

                await expect(manager.refreshAccessToken('access-1')).resolves.toBe('access-2');
                expect(auth.refresh).toHaveBeenCalledTimes(2);
            });

            it('returns the current token when the refused one was already replaced', async () => {
                const { manager, auth } = await signedIn();

                await expect(manager.refreshAccessToken('an-older-token')).resolves.toBe('access-1');
                expect(auth.refresh).toHaveBeenCalledTimes(1);
            });

            it('signs out when the refresh token is rejected too', async () => {
                const { manager, auth } = await signedIn();
                auth.refresh.mockRejectedValue(authError('REFRESH_TOKEN_EXPIRED'));

                await expect(manager.refreshAccessToken('access-1')).rejects.toMatchObject({ code: 'REFRESH_TOKEN_EXPIRED' });
                expect(manager.getSnapshot().status).toBe('signedOut');
            });
        });

        it('has no token to give when signed out', async () => {
            const { manager } = setup();
            await manager.restore();

            await expect(manager.getAccessToken()).rejects.toBeInstanceOf(NotSignedInError);
            await expect(manager.refreshAccessToken()).rejects.toBeInstanceOf(NotSignedInError);
        });
    });

    describe('signing in', () => {
        it('signs in, stores the refresh token and plans the refresh', async () => {
            const { manager, auth, session, data, time } = setup();
            await manager.restore();
            auth.authenticate.mockResolvedValue(session('access-1', 'new-refresh'));

            await expect(manager.signIn()).resolves.toEqual({ outcome: 'signedIn' });

            expect(auth.cancelPending).toHaveBeenCalledTimes(1);
            expect(auth.authenticate).toHaveBeenCalledWith({
                scopes: config.scopes,
                tokenSwapURL: config.tokenSwapURL,
                tokenRefreshURL: config.tokenRefreshURL,
                showDialog: undefined,
            });
            expect(manager.getSnapshot().status).toBe('signedIn');
            expect(manager.getSnapshot().accessToken).toBe('access-1');
            expect(data.get(TOKEN_KEY)).toBe('new-refresh');
            expect(time.pendingDelays()).toEqual([HOUR - REFRESH_MARGIN_MS]);
        });

        it('reports a cancelled sign-in as cancelled and stays signed out', async () => {
            const { manager, auth } = setup();
            await manager.restore();
            auth.authenticate.mockRejectedValue(authError('USER_CANCELLED'));

            await expect(manager.signIn()).resolves.toEqual({ outcome: 'cancelled' });
            expect(manager.getSnapshot().status).toBe('signedOut');
        });

        it('reports a failed sign-in with its error', async () => {
            const { manager, auth } = setup();
            await manager.restore();
            const error = authError('AUTH_ERROR', 'AUTHENTICATION_SERVICE_UNKNOWN_ERROR');
            auth.authenticate.mockRejectedValue(error);

            await expect(manager.signIn()).resolves.toEqual({ outcome: 'failed', error });
            expect(manager.getSnapshot().status).toBe('signedOut');
        });

        it('leaves a session that is under way alone when a new sign-in is cancelled', async () => {
            const { manager, auth, session } = setup({ [TOKEN_KEY]: 'stored-refresh' });
            auth.refresh.mockResolvedValue(session('access-1'));
            await manager.restore();
            auth.authenticate.mockRejectedValue(authError('USER_CANCELLED'));

            await manager.signIn();

            expect(manager.getSnapshot().accessToken).toBe('access-1');
        });

        it('can give up a sign-in that is still open', async () => {
            const { manager, auth } = setup();
            await manager.restore();
            auth.cancelPending.mockClear();

            await manager.cancelSignIn();

            expect(auth.cancelPending).toHaveBeenCalledTimes(1);
        });

        it('passes showDialog on when asked to', async () => {
            const { manager, auth, session } = setup();
            await manager.restore();
            auth.authenticate.mockResolvedValue(session('access-1', 'new-refresh'));

            await manager.signIn({ showDialog: true });

            expect(auth.authenticate).toHaveBeenCalledWith(expect.objectContaining({ showDialog: true }));
        });
    });

    describe('signing out', () => {
        const signedIn = async () => {
            const context = setup({ [TOKEN_KEY]: 'stored-refresh' });
            context.auth.refresh.mockResolvedValue(context.session('access-1'));
            await context.manager.restore();
            return context;
        };

        it('ends the session, deletes the refresh token and stops refreshing', async () => {
            const { manager, auth, data, time } = await signedIn();

            await manager.signOut();
            await time.advance(3 * HOUR);

            expect(manager.getSnapshot()).toEqual({ status: 'signedOut', accessToken: null, expiresAt: null });
            expect(data.has(TOKEN_KEY)).toBe(false);
            expect(auth.refresh).toHaveBeenCalledTimes(1);
        });

        it('makes the next sign-in show the account dialog, so another account can be chosen', async () => {
            const { manager, auth, session } = await signedIn();
            auth.authenticate.mockResolvedValue(session('access-2', 'other-refresh'));

            await manager.signOut();
            await manager.signIn();

            expect(auth.authenticate).toHaveBeenLastCalledWith(expect.objectContaining({ showDialog: true }));
        });

        it('asks for the dialog only until a sign-in succeeds', async () => {
            const { manager, auth, session, data } = await signedIn();
            await manager.signOut();
            expect(data.get(SWITCH_KEY)).toBe('1');

            auth.authenticate.mockRejectedValueOnce(authError('USER_CANCELLED'));
            await manager.signIn();
            auth.authenticate.mockResolvedValue(session('access-2', 'other-refresh'));
            await manager.signIn();
            await flush();
            expect(auth.authenticate).toHaveBeenLastCalledWith(expect.objectContaining({ showDialog: true }));
            expect(data.has(SWITCH_KEY)).toBe(false);

            await manager.signIn();
            expect(auth.authenticate).toHaveBeenLastCalledWith(expect.objectContaining({ showDialog: undefined }));
        });

        it('still asks for the dialog after the app was closed and opened again', async () => {
            const first = await signedIn();
            await first.manager.signOut();

            const second = setup(Object.fromEntries(first.data));
            second.auth.authenticate.mockResolvedValue(second.session('access-2', 'other-refresh'));
            await second.manager.restore();
            await second.manager.signIn();

            expect(second.auth.authenticate).toHaveBeenCalledWith(expect.objectContaining({ showDialog: true }));
        });

        it('lets the caller turn the dialog off', async () => {
            const { manager, auth, session } = await signedIn();
            auth.authenticate.mockResolvedValue(session('access-2', 'other-refresh'));

            await manager.signOut();
            await manager.signIn({ showDialog: false });

            expect(auth.authenticate).toHaveBeenLastCalledWith(expect.objectContaining({ showDialog: false }));
        });

        it('is not undone by a refresh that was under way', async () => {
            const { manager, auth, session, time } = await signedIn();
            let finishRefresh: (value: SpotifySession) => void = () => {};
            auth.refresh.mockReturnValue(new Promise(resolve => {
                finishRefresh = resolve;
            }));
            time.jump(2 * HOUR);
            const pending = manager.getAccessToken();
            await flush();

            await manager.signOut();
            finishRefresh(session('access-2', 'late-refresh'));

            await expect(pending).rejects.toBeInstanceOf(NotSignedInError);
            expect(manager.getSnapshot().status).toBe('signedOut');
        });

        it('does not bring the old account back when the new session has no refresh token', async () => {
            const { manager, auth, session, data, time } = await signedIn();
            auth.authenticate.mockResolvedValue(session('access-2', null));

            await manager.signIn();
            await flush();

            expect(data.has(TOKEN_KEY)).toBe(false);
            expect(time.pendingDelays()).toEqual([]);
            time.jump(2 * HOUR);
            await expect(manager.getAccessToken()).resolves.toBe('access-2');
            expect(auth.refresh).toHaveBeenCalledTimes(1);
        });
    });
});
