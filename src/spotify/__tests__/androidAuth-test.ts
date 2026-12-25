import type { AuthenticateConfig, SpotifySession } from '@wwdrew/expo-spotify-sdk';
import { createAndroidAuth } from '../androidAuth';
import { BrowserSignInError } from '../browserSignIn';

const config: AuthenticateConfig = { scopes: ['streaming'], tokenSwapURL: 'https://example.test/swap' };
const session = (accessToken: string): SpotifySession => ({
    accessToken, refreshToken: 'refresh-1', expirationDate: 1, scopes: ['streaming'],
});
const sdkError = (code: string, message = code) => Object.assign(new Error(message), { code });
const REFUSAL = sdkError('AUTH_ERROR', 'AUTHENTICATION_SERVICE_UNKNOWN_ERROR');

const setup = ({ installed = true } = {}) => {
    const sdk = {
        authenticate: jest.fn<Promise<SpotifySession>, [AuthenticateConfig]>(),
        refresh: jest.fn<Promise<SpotifySession>, [unknown]>(),
        cancelPending: jest.fn().mockResolvedValue(undefined),
    };
    const browser = jest.fn<Promise<SpotifySession>, [AuthenticateConfig]>().mockResolvedValue(session('from-browser'));
    const auth = createAndroidAuth({ auth: sdk, signInWithBrowser: browser, isSpotifyInstalled: async () => installed });
    return { sdk, browser, auth };
};

const flush = async () => {
    for (let i = 0; i < 10; i++) await Promise.resolve();
};

describe('signing in on Android', () => {
    it('leaves the browser alone when the Spotify app signs the user in', async () => {
        const { sdk, browser, auth } = setup();
        sdk.authenticate.mockResolvedValue(session('from-app'));

        await expect(auth.authenticate(config)).resolves.toEqual(session('from-app'));
        expect(sdk.authenticate).toHaveBeenCalledWith(config);
        expect(browser).not.toHaveBeenCalled();
    });

    it('goes on in the browser when the Spotify app refuses', async () => {
        const { sdk, browser, auth } = setup();
        sdk.authenticate.mockRejectedValue(REFUSAL);

        await expect(auth.authenticate(config)).resolves.toEqual(session('from-browser'));
        expect(browser).toHaveBeenCalledWith(config);
    });

    it.each([
        sdkError('USER_CANCELLED'),
        sdkError('NETWORK_ERROR'),
        sdkError('AUTH_IN_PROGRESS'),
        sdkError('TOKEN_SWAP_FAILED'),
        sdkError('AUTH_ERROR', 'access_denied'),
    ])('passes any other ending on, without a browser: %s', async (error) => {
        const { sdk, browser, auth } = setup();
        sdk.authenticate.mockRejectedValue(error);

        await expect(auth.authenticate(config)).rejects.toBe(error);
        expect(browser).not.toHaveBeenCalled();
    });

    it('signs in with the browser when there is no Spotify app', async () => {
        const { sdk, auth } = setup({ installed: false });
        await expect(auth.authenticate(config)).resolves.toEqual(session('from-browser'));
        expect(sdk.authenticate).not.toHaveBeenCalled();
    });

    it('reports how the browser sign-in ended', async () => {
        const { sdk, browser, auth } = setup();
        sdk.authenticate.mockRejectedValue(REFUSAL);
        for (const code of ['USER_CANCELLED', 'NETWORK_ERROR', 'AUTH_ERROR']) {
            browser.mockRejectedValueOnce(new BrowserSignInError(code, code));
            await expect(auth.authenticate(config)).rejects.toMatchObject({ code });
        }
    });

    it("reports the Spotify app's refusal when there is no browser to go on in", async () => {
        const { sdk, browser, auth } = setup();
        sdk.authenticate.mockRejectedValue(REFUSAL);
        browser.mockRejectedValue(new BrowserSignInError('NO_BROWSER', 'none'));
        await expect(auth.authenticate(config)).rejects.toBe(REFUSAL);

        const without = setup({ installed: false });
        without.browser.mockRejectedValue(new BrowserSignInError('NO_BROWSER', 'none'));
        await expect(without.auth.authenticate(config)).rejects.toMatchObject({ code: 'NO_BROWSER' });
    });

    it('does not open the browser for a sign-in that was given up meanwhile', async () => {
        const { sdk, browser, auth } = setup();
        let refuse: (err: unknown) => void = () => {};
        sdk.authenticate.mockReturnValue(new Promise((_, reject) => { refuse = reject; }));
        const ended = expect(auth.authenticate(config)).rejects.toMatchObject({ code: 'USER_CANCELLED' });
        await flush();

        await auth.cancelPending();
        refuse(REFUSAL);

        await ended;
        expect(browser).not.toHaveBeenCalled();
        expect(sdk.cancelPending).toHaveBeenCalledTimes(1);
    });

    it('drops a browser session that arrives after the sign-in was given up', async () => {
        const { sdk, browser, auth } = setup();
        sdk.authenticate.mockRejectedValue(REFUSAL);
        let finish: (value: SpotifySession) => void = () => {};
        browser.mockReturnValue(new Promise((resolve) => { finish = resolve; }));
        const ended = expect(auth.authenticate(config)).rejects.toMatchObject({ code: 'USER_CANCELLED' });
        await flush();

        await auth.cancelPending();
        finish(session('late'));
        await ended;
    });

    it('refreshes through the SDK', async () => {
        const { sdk, auth } = setup();
        sdk.refresh.mockResolvedValue(session('fresh'));
        const refresh = { refreshToken: 'refresh-1', tokenRefreshURL: 'https://example.test/refresh', scopes: config.scopes };
        await expect(auth.refresh(refresh)).resolves.toEqual(session('fresh'));
        expect(sdk.refresh).toHaveBeenCalledWith(refresh);
    });
});
