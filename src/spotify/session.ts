import type { AuthenticateConfig, RefreshConfig, SpotifyScope, SpotifySession } from '@wwdrew/expo-spotify-sdk';
import { isRefreshTokenRejected, isUserCancelled } from './errors';

// The Spotify session: signing in and out, keeping the refresh token, and
// handing out an access token that is not about to expire. Owns nothing else:
// not the connection to the Spotify app, not playback. No React and no native
// module in here; the SDK, the storage and the clock are passed in.

/** The part of the SDK's `Auth` the session uses. */
export interface SessionAuth {
    authenticate: (config: AuthenticateConfig) => Promise<SpotifySession>;
    refresh: (config: RefreshConfig) => Promise<SpotifySession>;
    cancelPending: () => Promise<void>;
}

/** The part of AsyncStorage the session uses. */
export interface SessionStorage {
    getItem: (key: string) => Promise<string | null>;
    setItem: (key: string, value: string) => Promise<void>;
    removeItem: (key: string) => Promise<void>;
}

export interface SessionClock {
    now: () => number;
    setTimeout: (callback: () => void, ms: number) => unknown;
    clearTimeout: (handle: unknown) => void;
}

export interface SessionConfig {
    scopes: SpotifyScope[];
    tokenSwapURL: string;
    tokenRefreshURL: string;
    refreshTokenStorageKey: string;
    switchAccountStorageKey: string;
}

export interface SessionDeps {
    auth: SessionAuth;
    storage: SessionStorage;
    clock: SessionClock;
    config: SessionConfig;
}

/**
 * - `restoring`: the app just started and the stored session is being looked up.
 * - `signedOut`: there is no session.
 * - `signedIn`: there is one. The access token can still be missing for a
 *   while, when the app started offline: the session is kept and the token is
 *   fetched as soon as Spotify can be reached.
 */
export type SessionStatus = 'restoring' | 'signedOut' | 'signedIn';

export interface SessionSnapshot {
    status: SessionStatus;
    accessToken: string | null;
    /** When the access token stops working, in epoch ms. */
    expiresAt: number | null;
}

export type SignInResult =
    | { outcome: 'signedIn' }
    | { outcome: 'cancelled' }
    | { outcome: 'failed'; error: unknown };

export interface SignInOptions {
    /** Make Spotify show its account dialog. Defaults to true after a sign-out. */
    showDialog?: boolean;
}

export class NotSignedInError extends Error {
    readonly code = 'NOT_SIGNED_IN';
    constructor() {
        super('Not authenticated with Spotify.');
        this.name = 'NotSignedInError';
    }
}

/** A token is replaced this long before it expires. */
export const REFRESH_MARGIN_MS = 5 * 60 * 1000;
// A new token is used for at least this long, whatever expiry it claims. Stops
// a wrong device clock, or a token that arrives nearly expired, from turning
// every request into a refresh.
export const MIN_REFRESH_INTERVAL_MS = 30 * 1000;
/** How long to wait before trying again after a refresh that failed, growing with each failure. */
export const REFRESH_RETRY_DELAYS_MS = [5 * 1000, 15 * 1000, 60 * 1000, 5 * 60 * 1000];

const SIGNED_OUT: SessionSnapshot = { status: 'signedOut', accessToken: null, expiresAt: null };

export class SpotifySessionManager {
    private snapshot: SessionSnapshot = { status: 'restoring', accessToken: null, expiresAt: null };
    private refreshToken: string | null = null;
    /** When the current access token is due to be replaced. */
    private refreshAt = 0;
    private refreshing: Promise<string> | null = null;
    private restoring: Promise<void> | null = null;
    private timer: unknown = null;
    private failedRefreshes = 0;
    private switchAccount = false;
    // Goes up when the session is replaced or ended, so a refresh that was
    // under way for the old one cannot bring it back.
    private generation = 0;
    private listeners = new Set<() => void>();

    constructor(private readonly deps: SessionDeps) {}

    getSnapshot = (): SessionSnapshot => this.snapshot;

    subscribe = (listener: () => void): (() => void) => {
        this.listeners.add(listener);
        return () => {
            this.listeners.delete(listener);
        };
    };

    /**
     * Picks up the session from the last run. Call once at launch. The stored
     * refresh token is deleted only when Spotify says it is no longer valid;
     * any other failure (offline, token server down) keeps the user signed in
     * and tries again later.
     */
    restore(): Promise<void> {
        if (this.restoring === null) {
            this.restoring = this.runRestore();
        }
        return this.restoring;
    }

    private async runRestore(): Promise<void> {
        const { storage, config } = this.deps;
        const generation = this.generation;
        const [storedToken, switchAccount] = await Promise.all([
            storage.getItem(config.refreshTokenStorageKey).catch(() => null),
            storage.getItem(config.switchAccountStorageKey).catch(() => null),
        ]);
        if (generation !== this.generation) {
            // The user signed in or out while the storage was being read.
            return;
        }
        this.switchAccount = switchAccount !== null;
        if (!storedToken) {
            this.setSnapshot(SIGNED_OUT);
            return;
        }
        this.refreshToken = storedToken;
        try {
            await this.refresh();
        } catch {
            if (generation === this.generation && this.snapshot.status === 'restoring') {
                // Not refused, just not reachable: still signed in. refresh()
                // has already planned the next attempt.
                this.setSnapshot({ status: 'signedIn', accessToken: null, expiresAt: null });
            }
        }
    }

    /** Opens Spotify's sign-in. Never throws: the result says how it ended. */
    async signIn(options: SignInOptions = {}): Promise<SignInResult> {
        const { auth, config } = this.deps;
        try {
            await auth.cancelPending();
            const session = await auth.authenticate({
                scopes: config.scopes,
                tokenSwapURL: config.tokenSwapURL,
                tokenRefreshURL: config.tokenRefreshURL,
                showDialog: options.showDialog ?? (this.switchAccount ? true : undefined),
            });
            this.generation++;
            // The timer belongs to the session this one replaces.
            this.clearTimer();
            this.switchAccount = false;
            this.forget(config.switchAccountStorageKey);
            if (!session.refreshToken) {
                // The new session cannot be refreshed. Drop the old token so it
                // is never used to bring the previous account back.
                this.refreshToken = null;
                this.forget(config.refreshTokenStorageKey);
            }
            this.adopt(session);
            return { outcome: 'signedIn' };
        } catch (err) {
            if (isUserCancelled(err)) {
                return { outcome: 'cancelled' };
            }
            return { outcome: 'failed', error: err };
        }
    }

    /** Gives up a sign-in that is still open, so its signIn() call ends as cancelled. */
    async cancelSignIn(): Promise<void> {
        await this.deps.auth.cancelPending();
    }

    /** Ends the session on the user's request. The next sign-in shows Spotify's account dialog. */
    async signOut(): Promise<void> {
        const { storage, config } = this.deps;
        this.switchAccount = true;
        this.endSession();
        await Promise.all([
            storage.removeItem(config.refreshTokenStorageKey).catch(() => {}),
            storage.setItem(config.switchAccountStorageKey, '1').catch(() => {}),
        ]);
    }

    /**
     * An access token that is good for a while yet. Refreshes first when the
     * current one is close to expiring, which also covers a timer that did not
     * fire because the app was in the background.
     */
    async getAccessToken(): Promise<string> {
        if (this.snapshot.status === 'restoring') {
            await this.restore();
        }
        const { status, accessToken } = this.snapshot;
        if (status !== 'signedIn') {
            throw new NotSignedInError();
        }
        if (accessToken !== null && this.deps.clock.now() < this.refreshAt) {
            return accessToken;
        }
        if (this.refreshToken === null) {
            if (accessToken !== null) {
                // Nothing to refresh with (a session without a refresh token):
                // the token we have is all there is.
                return accessToken;
            }
            throw new NotSignedInError();
        }
        try {
            return await this.refresh();
        } catch (err) {
            // The refresh failed, but the old token may have a few minutes left.
            const current = this.snapshot;
            if (current.status === 'signedIn'
                && current.accessToken !== null
                && current.expiresAt !== null
                && this.deps.clock.now() < current.expiresAt) {
                return current.accessToken;
            }
            throw err;
        }
    }

    /**
     * A new access token, for when the Web API answered 401. `rejectedToken`
     * is the token that was refused: when the session has moved on to another
     * one since, that one is returned and nothing is refreshed.
     */
    async refreshAccessToken(rejectedToken?: string): Promise<string> {
        const { status, accessToken } = this.snapshot;
        if (status !== 'signedIn') {
            throw new NotSignedInError();
        }
        if (rejectedToken !== undefined && accessToken !== null && accessToken !== rejectedToken) {
            return accessToken;
        }
        if (this.refreshToken === null) {
            // Refused and no way to get another: the session is over.
            this.endSession();
            throw new NotSignedInError();
        }
        return this.refresh();
    }

    /** Stops the timer and drops the listeners. */
    dispose(): void {
        this.clearTimer();
        this.listeners.clear();
    }

    // One refresh at a time: callers that arrive while one is under way share it.
    private refresh(): Promise<string> {
        if (this.refreshing !== null) {
            return this.refreshing;
        }
        const run: Promise<string> = this.runRefresh().finally(() => {
            if (this.refreshing === run) {
                this.refreshing = null;
            }
        });
        this.refreshing = run;
        return run;
    }

    private async runRefresh(): Promise<string> {
        const { auth, config } = this.deps;
        const refreshToken = this.refreshToken;
        if (refreshToken === null) {
            throw new NotSignedInError();
        }
        const generation = this.generation;
        this.clearTimer();
        try {
            const session = await auth.refresh({
                refreshToken,
                tokenRefreshURL: config.tokenRefreshURL,
                scopes: config.scopes,
            });
            if (generation !== this.generation) {
                throw new NotSignedInError();
            }
            this.adopt(session);
            return session.accessToken;
        } catch (err) {
            if (generation === this.generation) {
                if (isRefreshTokenRejected(err)) {
                    this.endSession();
                    this.forget(config.refreshTokenStorageKey);
                } else {
                    this.scheduleRetry();
                }
            }
            throw err;
        }
    }

    private adopt(session: SpotifySession): void {
        const { clock, storage, config } = this.deps;
        if (session.refreshToken) {
            this.refreshToken = session.refreshToken;
            storage.setItem(config.refreshTokenStorageKey, session.refreshToken).catch(() => {});
        }
        const now = clock.now();
        this.failedRefreshes = 0;
        this.refreshAt = Math.max(session.expirationDate - REFRESH_MARGIN_MS, now + MIN_REFRESH_INTERVAL_MS);
        this.setSnapshot({
            status: 'signedIn',
            accessToken: session.accessToken,
            expiresAt: Math.max(session.expirationDate, this.refreshAt),
        });
        if (this.refreshToken !== null) {
            this.schedule(this.refreshAt - now);
        }
    }

    private endSession(): void {
        this.generation++;
        this.clearTimer();
        this.refreshToken = null;
        this.refreshAt = 0;
        this.failedRefreshes = 0;
        this.setSnapshot(SIGNED_OUT);
    }

    private forget(key: string): void {
        this.deps.storage.removeItem(key).catch(() => {});
    }

    private scheduleRetry(): void {
        const delay = REFRESH_RETRY_DELAYS_MS[Math.min(this.failedRefreshes, REFRESH_RETRY_DELAYS_MS.length - 1)];
        this.failedRefreshes++;
        this.schedule(delay);
    }

    private schedule(delayMs: number): void {
        this.clearTimer();
        this.timer = this.deps.clock.setTimeout(() => {
            this.timer = null;
            // A failure plans its own retry, or ends the session.
            this.refresh().catch(() => {});
        }, Math.max(delayMs, 0));
    }

    private clearTimer(): void {
        if (this.timer !== null) {
            this.deps.clock.clearTimeout(this.timer);
            this.timer = null;
        }
    }

    private setSnapshot(next: SessionSnapshot): void {
        const current = this.snapshot;
        if (current.status === next.status
            && current.accessToken === next.accessToken
            && current.expiresAt === next.expiresAt) {
            return;
        }
        this.snapshot = next;
        for (const listener of [...this.listeners]) {
            listener();
        }
    }
}
