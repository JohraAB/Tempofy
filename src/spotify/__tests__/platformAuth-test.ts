import { AppState, AppStateStatus, Linking } from 'react-native';
import { Auth } from '@wwdrew/expo-spotify-sdk';
import * as WebBrowser from 'expo-web-browser';
// Two files, for two platforms: the linter takes them for one.
/* eslint-disable import/no-duplicates */
import { platformAuth as iosAuth } from '../platformAuth';
import { platformAuth as androidAuth } from '../platformAuth.android';

jest.mock('@wwdrew/expo-spotify-sdk', () => ({
    Auth: { authenticate: jest.fn(), refresh: jest.fn(), cancelPending: jest.fn(async () => {}) },
}));
jest.mock('expo-web-browser', () => ({ openAuthSessionAsync: jest.fn() }));
jest.mock('expo', () => ({ uuid: { v4: () => 'state-1' } }));

const authenticate = Auth.authenticate as jest.Mock;
const openAuthSession = WebBrowser.openAuthSessionAsync as jest.Mock;
const config = { scopes: ['streaming' as const], tokenSwapURL: 'https://example.test/swap' };
const REFUSAL = Object.assign(new Error('AUTHENTICATION_SERVICE_UNKNOWN_ERROR'), { code: 'AUTH_ERROR' });

const flush = async () => {
    for (let i = 0; i < 20; i++) await Promise.resolve();
};

describe('signing in on iOS', () => {
    it("is the SDK's own sign-in and nothing else", async () => {
        expect(iosAuth).toBe(Auth);
        authenticate.mockRejectedValue(REFUSAL);
        await expect(iosAuth.authenticate(config)).rejects.toBe(REFUSAL);
        expect(openAuthSession).not.toHaveBeenCalled();
    });
});

describe('signing in on Android', () => {
    const originalState = AppState.currentState;
    let changeState: (state: AppStateStatus) => void = () => {};
    const remove = jest.fn();

    beforeEach(() => {
        jest.clearAllMocks();
        jest.spyOn(Linking, 'canOpenURL').mockResolvedValue(true);
        jest.spyOn(AppState, 'addEventListener').mockImplementation((_, listener) => {
            changeState = listener as typeof changeState;
            return { remove } as unknown as ReturnType<typeof AppState.addEventListener>;
        });
        authenticate.mockRejectedValue(REFUSAL);
    });

    afterEach(() => {
        AppState.currentState = originalState;
        jest.restoreAllMocks();
    });

    it('waits with the browser until Tempofy is back from Spotify, then signs in', async () => {
        AppState.currentState = 'background';
        openAuthSession.mockResolvedValue({ type: 'success', url: 'tempofy-login://callback?code=the-code&state=state-1' });
        const fetchMock = jest.spyOn(globalThis, 'fetch').mockResolvedValue({
            ok: true, status: 200, text: async () => '{"access_token":"access-1","expires_in":3600}',
        } as Response);

        const signedIn = androidAuth.authenticate(config);
        await flush();
        changeState('inactive');
        await flush();
        expect(openAuthSession).not.toHaveBeenCalled();

        changeState('active');
        await expect(signedIn).resolves.toMatchObject({ accessToken: 'access-1' });
        expect(remove).toHaveBeenCalledTimes(1);
        expect(openAuthSession).toHaveBeenCalledWith(
            expect.stringMatching(/^https:\/\/accounts\.spotify\.com\/authorize\?/), 'tempofy-login://callback',
        );
        expect(fetchMock).toHaveBeenCalledTimes(1);
    });

    it('is cancelled when the user closes the browser', async () => {
        AppState.currentState = 'active';
        openAuthSession.mockResolvedValue({ type: 'dismiss' });
        await expect(androidAuth.authenticate(config)).rejects.toMatchObject({ code: 'USER_CANCELLED' });
    });

    it("asks the Spotify app when it is not known whether it is there", async () => {
        jest.spyOn(Linking, 'canOpenURL').mockRejectedValue(new Error('no answer'));
        authenticate.mockResolvedValue('session');
        await expect(androidAuth.authenticate(config)).resolves.toBe('session');
        expect(openAuthSession).not.toHaveBeenCalled();
    });
});
