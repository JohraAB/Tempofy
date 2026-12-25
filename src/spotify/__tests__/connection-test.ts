import { act, renderHook } from '@testing-library/react-native';
import { AppRemote } from '@wwdrew/expo-spotify-sdk';
import { useSpotifyConnection } from '../connection';

jest.mock('@wwdrew/expo-spotify-sdk', () => ({
    AppRemote: {
        isConnected: jest.fn(() => false),
        connect: jest.fn(async () => undefined),
        authorizeAndPlay: jest.fn(async () => undefined),
        disconnect: jest.fn(async () => undefined),
        addListener: jest.fn(() => ({ remove: jest.fn() })),
    },
    Player: {
        getPlayerState: jest.fn(async () => undefined),
        addListener: jest.fn(() => ({ remove: jest.fn() })),
    },
}));

// The native "is other audio playing" module: absent, so the 2-second poll is off.
jest.mock('../../../modules/expo-audio-activity', () => ({
    isAudioActivityAvailable: false,
    isAudioPlaying: () => false,
}));

const remote = AppRemote as unknown as { authorizeAndPlay: jest.Mock; connect: jest.Mock };

// Errors the way the SDK and the session throw them.
const offline = () => Object.assign(new Error('The Internet connection appears to be offline.'), { code: 'NETWORK_ERROR', namespace: 'Auth' });
const notSignedIn = () => Object.assign(new Error('Not authenticated with Spotify.'), { code: 'NOT_SIGNED_IN' });
const connectionFailed = () => Object.assign(new Error('Connection refused'), { code: 'CONNECTION_FAILED', namespace: 'AppRemote' });

// `accessToken: null` is a session that started offline: signed in, no token yet.
const setup = async ({ accessToken = null as string | null } = {}) => {
    const options = {
        accessToken,
        getAccessToken: jest.fn<Promise<string>, []>().mockResolvedValue('fresh-token'),
        shouldReportConnectError: jest.fn(() => false),
        reportConnectionError: jest.fn(),
        reportTokenError: jest.fn(),
        clearError: jest.fn(),
    };
    const { result } = await renderHook(() => useSpotifyConnection(options));
    return { options, result };
};

describe('useSpotifyConnection: reconnect', () => {
    beforeEach(() => {
        jest.clearAllMocks();
        jest.spyOn(console, 'log').mockImplementation(() => {});
        // Asleep: a plain connect cannot reach it.
        remote.connect.mockRejectedValue(connectionFailed());
    });

    it('starts no music when Spotify is awake', async () => {
        const { options, result } = await setup({ accessToken: 'token' });
        remote.connect.mockResolvedValue(undefined);

        await act(async () => {
            await expect(result.current.reconnect()).resolves.toBe('connected');
        });

        expect(remote.authorizeAndPlay).not.toHaveBeenCalled();
        expect(options.reportConnectionError).not.toHaveBeenCalled();
    });

    it('opens Spotify once when it is pressed twice', async () => {
        const { result } = await setup({ accessToken: 'token' });

        await act(async () => {
            await Promise.all([result.current.reconnect(), result.current.reconnect()]);
        });

        expect(remote.authorizeAndPlay).toHaveBeenCalledTimes(1);
    });

    it('wakes Spotify with a current token', async () => {
        const { options, result } = await setup({ accessToken: 'token' });

        await act(async () => {
            await result.current.reconnect();
        });

        expect(remote.authorizeAndPlay).toHaveBeenCalledWith('fresh-token', '');
        expect(options.clearError).toHaveBeenCalledTimes(1);
        expect(options.reportTokenError).not.toHaveBeenCalled();
        expect(options.reportConnectionError).not.toHaveBeenCalled();
    });

    it('gets the token and reconnects after an offline start, once the network is back', async () => {
        const { options, result } = await setup({ accessToken: null });

        await act(async () => {
            await result.current.reconnect();
        });

        expect(options.getAccessToken).toHaveBeenCalledTimes(1);
        expect(remote.authorizeAndPlay).toHaveBeenCalledWith('fresh-token', '');
        expect(options.reportTokenError).not.toHaveBeenCalled();
    });

    it('tells the user why when it is still offline, and sends nothing to Spotify', async () => {
        const { options, result } = await setup({ accessToken: null });
        options.getAccessToken.mockRejectedValue(offline());

        await act(async () => {
            await result.current.reconnect();
        });

        expect(options.reportTokenError).toHaveBeenCalledTimes(1);
        expect(options.reportTokenError).toHaveBeenCalledWith(
            "Tempofy can't reach Spotify. Check your internet connection, then try again.",
        );
        expect(remote.authorizeAndPlay).not.toHaveBeenCalled();
        expect(options.reportConnectionError).not.toHaveBeenCalled();
    });

    it('passes on any other reason the token could not be had', async () => {
        const { options, result } = await setup({ accessToken: null });
        options.getAccessToken.mockRejectedValue(
            Object.assign(new Error('Token swap server returned HTTP 500'), { code: 'TOKEN_SWAP_FAILED' }),
        );

        await act(async () => {
            await result.current.reconnect();
        });

        expect(options.reportTokenError).toHaveBeenCalledWith('Token swap server returned HTTP 500');
    });

    it('stays quiet when there is no session at all', async () => {
        const { options, result } = await setup({ accessToken: null });
        options.getAccessToken.mockRejectedValue(notSignedIn());

        await act(async () => {
            await result.current.reconnect();
        });

        expect(options.reportTokenError).not.toHaveBeenCalled();
        expect(remote.authorizeAndPlay).not.toHaveBeenCalled();
    });

    it('reports a Spotify that cannot be woken as a connection error', async () => {
        const { options, result } = await setup({ accessToken: 'token' });
        remote.authorizeAndPlay.mockRejectedValueOnce(connectionFailed());

        await act(async () => {
            await result.current.reconnect();
        });

        expect(options.reportConnectionError).toHaveBeenCalledWith('Connection refused');
        expect(options.reportTokenError).not.toHaveBeenCalled();
    });
});
