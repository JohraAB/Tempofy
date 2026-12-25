import type { AuthenticateConfig, SpotifySession } from '@wwdrew/expo-spotify-sdk';

// Signing in to Spotify on its web page, without the Spotify app: open the
// page, get a code back through the app's callback address, and have the token
// server swap it for a session. The same code flow and the same server as the
// SDK's own sign-in. Errors carry the SDK's codes, so nothing after this has
// to know which way the user came in.
//
// No React and no native module in here; the browser and the network are
// passed in.

const AUTHORIZE_URL = 'https://accounts.spotify.com/authorize';
/** As long as the SDK waits for the token server. */
export const SWAP_TIMEOUT_MS = 30 * 1000;

export class BrowserSignInError extends Error {
    constructor(readonly code: string, message: string) {
        super(message);
        this.name = 'BrowserSignInError';
    }
}

/** Nothing on the phone could show the page. */
export const NO_BROWSER = 'NO_BROWSER';

export interface BrowserSignInDeps {
    clientId: string;
    redirectUri: string;
    /**
     * Shows `url` until the browser goes to `redirectUri`, and returns the
     * address it went to. Null when the user closed it. Rejects when no
     * browser could be opened.
     */
    openBrowser: (url: string, redirectUri: string) => Promise<string | null>;
    /** A value nobody else can guess. */
    createState: () => string;
    fetch: (url: string, init: RequestInit) => Promise<Response>;
    now: () => number;
}

export type BrowserSignIn = (config: AuthenticateConfig) => Promise<SpotifySession>;

export function createBrowserSignIn(deps: BrowserSignInDeps): BrowserSignIn {
    return async ({ scopes, tokenSwapURL, showDialog }) => {
        if (!tokenSwapURL) {
            throw new BrowserSignInError('INVALID_CONFIG', 'tokenSwapURL is required to sign in through the browser');
        }
        const state = deps.createState();
        const query = new URLSearchParams({
            client_id: deps.clientId,
            response_type: 'code',
            redirect_uri: deps.redirectUri,
            scope: scopes.join(' '),
            state,
            show_dialog: showDialog ? 'true' : 'false',
        });
        let returned: string | null;
        try {
            returned = await deps.openBrowser(`${AUTHORIZE_URL}?${query}`, deps.redirectUri);
        } catch {
            throw new BrowserSignInError(NO_BROWSER, 'No browser could be opened to sign in to Spotify.');
        }
        if (returned === null) {
            throw new BrowserSignInError('USER_CANCELLED', 'The browser was closed before the sign-in was finished.');
        }
        return swapCode(deps, readCode(returned, state), tokenSwapURL, scopes);
    };
}

function readCode(url: string, expectedState: string): string {
    const query = new URLSearchParams(url.split('#')[0].split('?')[1] ?? '');
    if (query.get('state') !== expectedState) {
        // Not the answer to this question: never use a code from it.
        throw new BrowserSignInError('AUTH_ERROR', 'Spotify answered another sign-in. Try again.');
    }
    const error = query.get('error');
    if (error === 'access_denied') {
        throw new BrowserSignInError('USER_CANCELLED', 'The user did not let Tempofy in.');
    }
    const code = query.get('code');
    if (error || !code) {
        throw new BrowserSignInError('AUTH_ERROR', error || 'Spotify answered without a code.');
    }
    return code;
}

async function swapCode(
    deps: BrowserSignInDeps,
    code: string,
    tokenSwapURL: string,
    requestedScopes: AuthenticateConfig['scopes'],
): Promise<SpotifySession> {
    const abort = new AbortController();
    const timer = setTimeout(() => abort.abort(), SWAP_TIMEOUT_MS);
    let ok: boolean;
    let status: number;
    let text: string;
    try {
        const response = await deps.fetch(tokenSwapURL, {
            method: 'POST',
            headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
            body: new URLSearchParams({ code }).toString(),
            signal: abort.signal,
        });
        ({ ok, status } = response);
        text = await response.text();
    } catch {
        throw new BrowserSignInError('NETWORK_ERROR', "Tempofy can't reach Spotify. Check your internet connection, then try again.");
    } finally {
        clearTimeout(timer);
    }
    if (!ok) {
        throw new BrowserSignInError('TOKEN_SWAP_FAILED', `Token swap server returned HTTP ${status}`);
    }
    let body: Record<string, unknown> | null;
    try {
        body = JSON.parse(text);
    } catch {
        body = null;
    }
    const { access_token: accessToken, expires_in: expiresIn, refresh_token: refreshToken, scope } = body ?? {};
    const lifetime = Number(expiresIn);
    if (typeof accessToken !== 'string' || !accessToken || !(lifetime > 0)) {
        throw new BrowserSignInError('TOKEN_SWAP_PARSE_ERROR', 'The token swap server gave an answer Tempofy does not understand.');
    }
    return {
        accessToken,
        refreshToken: typeof refreshToken === 'string' && refreshToken ? refreshToken : null,
        expirationDate: deps.now() + lifetime * 1000,
        scopes: typeof scope === 'string' && scope
            ? scope.split(' ').filter(Boolean) as SpotifySession['scopes']
            : requestedScopes,
    };
}
