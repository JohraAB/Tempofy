import type { AuthenticateConfig } from '@wwdrew/expo-spotify-sdk';
import appJson from '../../../app.json';
import { BrowserSignInDeps, SWAP_TIMEOUT_MS, createBrowserSignIn } from '../browserSignIn';
import { SPOTIFY_CLIENT_ID, SPOTIFY_REDIRECT_URI } from '../config';

const NOW = 1_700_000_000_000;
const REDIRECT = 'tempofy-login://callback';

const config: AuthenticateConfig = {
    scopes: ['app-remote-control', 'streaming'],
    tokenSwapURL: 'https://example.test/swap',
    tokenRefreshURL: 'https://example.test/refresh',
};

const answer = (body: unknown, status = 200) => ({
    ok: status >= 200 && status < 300,
    status,
    text: async () => (typeof body === 'string' ? body : JSON.stringify(body)),
}) as Response;

const TOKENS = { access_token: 'access-1', refresh_token: 'refresh-1', expires_in: 3600, scope: 'streaming user-read-private' };

const setup = (returned: string | null = `${REDIRECT}?code=the-code&state=state-1`) => {
    const openBrowser = jest.fn<Promise<string | null>, [string, string]>().mockResolvedValue(returned);
    const fetchMock = jest.fn<Promise<Response>, [string, RequestInit]>().mockResolvedValue(answer(TOKENS));
    const deps: BrowserSignInDeps = {
        clientId: 'client-1',
        redirectUri: REDIRECT,
        openBrowser,
        createState: () => 'state-1',
        fetch: fetchMock,
        now: () => NOW,
    };
    return { openBrowser, fetchMock, signIn: createBrowserSignIn(deps) };
};

describe('the browser sign-in', () => {
    it("opens Spotify's page with the app's own details", async () => {
        const { signIn, openBrowser } = setup();

        await signIn(config);

        const [url, redirectUri] = openBrowser.mock.calls[0];
        const { origin, pathname, searchParams } = new URL(url);
        expect(origin + pathname).toBe('https://accounts.spotify.com/authorize');
        expect(Object.fromEntries(searchParams)).toEqual({
            client_id: 'client-1',
            response_type: 'code',
            redirect_uri: REDIRECT,
            scope: 'app-remote-control streaming',
            state: 'state-1',
            show_dialog: 'false',
        });
        expect(redirectUri).toBe(REDIRECT);
    });

    it('asks for the account dialog after a sign-out', async () => {
        const { signIn, openBrowser } = setup();
        await signIn({ ...config, showDialog: true });
        expect(new URL(openBrowser.mock.calls[0][0]).searchParams.get('show_dialog')).toBe('true');
    });

    it('has the token server swap the code for a session', async () => {
        const { signIn, fetchMock } = setup();

        await expect(signIn(config)).resolves.toEqual({
            accessToken: 'access-1',
            refreshToken: 'refresh-1',
            expirationDate: NOW + 3600 * 1000,
            scopes: ['streaming', 'user-read-private'],
        });
        expect(fetchMock).toHaveBeenCalledWith('https://example.test/swap', expect.objectContaining({
            method: 'POST',
            headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
            body: 'code=the-code',
        }));
    });

    it('gets by without a refresh token or scopes in the answer', async () => {
        const { signIn, fetchMock } = setup();
        fetchMock.mockResolvedValue(answer({ access_token: 'access-1', expires_in: 3600 }));
        await expect(signIn(config)).resolves.toMatchObject({ refreshToken: null, scopes: config.scopes });
    });

    it.each([
        ['the browser was closed', null],
        ["the user said no on Spotify's page", `${REDIRECT}?error=access_denied&state=state-1`],
    ])('is cancelled when %s', async (_, returned) => {
        const { signIn, fetchMock } = setup(returned);
        await expect(signIn(config)).rejects.toMatchObject({ code: 'USER_CANCELLED' });
        expect(fetchMock).not.toHaveBeenCalled();
    });

    it.each([
        ['Spotify reports an error', `${REDIRECT}?error=server_error&state=state-1`, 'server_error'],
        ['there is no code', `${REDIRECT}?state=state-1`, 'Spotify answered without a code.'],
        ['the answer belongs to another sign-in', `${REDIRECT}?code=the-code&state=other`, 'Spotify answered another sign-in. Try again.'],
        ['the answer has no state', `${REDIRECT}?code=the-code`, 'Spotify answered another sign-in. Try again.'],
    ])('fails without using a code when %s', async (_, returned, message) => {
        const { signIn, fetchMock } = setup(returned);
        await expect(signIn(config)).rejects.toMatchObject({ code: 'AUTH_ERROR', message });
        expect(fetchMock).not.toHaveBeenCalled();
    });

    it('reads a code that is followed by a fragment', async () => {
        const { signIn, fetchMock } = setup(`${REDIRECT}?code=the-code&state=state-1#_=_`);
        await signIn(config);
        expect(fetchMock.mock.calls[0][1].body).toBe('code=the-code');
    });

    it('fails when no browser can be opened', async () => {
        const { signIn, openBrowser } = setup();
        openBrowser.mockRejectedValue(new Error('No matching browser activity found'));
        await expect(signIn(config)).rejects.toMatchObject({ code: 'NO_BROWSER' });
    });

    it("fails with the SDK's codes when the swap does", async () => {
        const { signIn, fetchMock } = setup();

        fetchMock.mockRejectedValueOnce(new TypeError('Network request failed'));
        await expect(signIn(config)).rejects.toMatchObject({ code: 'NETWORK_ERROR' });
        fetchMock.mockResolvedValueOnce(answer({ error: 'invalid_grant' }, 400));
        await expect(signIn(config)).rejects.toMatchObject({ code: 'TOKEN_SWAP_FAILED' });
        for (const body of ['<html>', 'null', {}, { access_token: 'access-1' }, { expires_in: 3600 }]) {
            fetchMock.mockResolvedValueOnce(answer(body));
            await expect(signIn(config)).rejects.toMatchObject({ code: 'TOKEN_SWAP_PARSE_ERROR' });
        }
    });

    it('stops waiting for a token server that does not answer', async () => {
        jest.useFakeTimers();
        try {
            const { signIn, fetchMock } = setup();
            fetchMock.mockImplementation((_, init) => new Promise((resolve, reject) => {
                init.signal?.addEventListener('abort', () => reject(new Error('aborted')));
            }));
            const failed = expect(signIn(config)).rejects.toMatchObject({ code: 'NETWORK_ERROR' });
            await jest.advanceTimersByTimeAsync(SWAP_TIMEOUT_MS);
            await failed;
        } finally {
            jest.useRealTimers();
        }
    });

    it('uses the client and callback address the native app is built with', () => {
        const plugin = appJson.expo.plugins.find(entry => entry[0] === '@wwdrew/expo-spotify-sdk');
        const settings = plugin?.[1] as { clientID: string; scheme: string; host: string };
        expect(SPOTIFY_CLIENT_ID).toBe(settings.clientID);
        expect(SPOTIFY_REDIRECT_URI).toBe(`${settings.scheme}://${settings.host}`);
        // MainActivity takes the callback, because the app has this scheme.
        expect(appJson.expo.scheme).toBe(settings.scheme);
    });
});
