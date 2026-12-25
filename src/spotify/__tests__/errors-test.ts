import {
    codeOf,
    describeAuthError,
    describeRemoteRefusal,
    describeTokenError,
    isConnectionError,
    isNothingToPause,
    isRefreshTokenRejected,
    isUserCancelled,
    messageOf,
} from '../errors';

// An error the way the SDK throws it: an Error with a code and a namespace.
const sdkError = (code: string, message = code, namespace = 'AppRemote') =>
    Object.assign(new Error(message), { code, namespace });

describe('codeOf and messageOf', () => {
    it('read the code and message of an SDK error', () => {
        const err = sdkError('CONNECTION_FAILED', 'Connection refused');

        expect(codeOf(err)).toBe('CONNECTION_FAILED');
        expect(messageOf(err)).toBe('Connection refused');
    });

    it('cope with things that are not errors', () => {
        expect(codeOf(new Error('plain'))).toBeUndefined();
        expect(codeOf('text')).toBeUndefined();
        expect(codeOf(null)).toBeUndefined();
        expect(messageOf('text')).toBe('text');
        expect(messageOf({ message: 'from an object' })).toBe('from an object');
    });
});

describe('isUserCancelled', () => {
    it('is true only for the cancel code', () => {
        expect(isUserCancelled(sdkError('USER_CANCELLED', 'cancelled', 'Auth'))).toBe(true);
        expect(isUserCancelled(sdkError('AUTH_ERROR', 'the user cancelled', 'Auth'))).toBe(false);
        expect(isUserCancelled(new Error('USER_CANCELLED'))).toBe(false);
    });
});

describe('isRefreshTokenRejected', () => {
    it('is true only when Spotify refused the refresh token itself', () => {
        expect(isRefreshTokenRejected(sdkError('REFRESH_TOKEN_EXPIRED', 'expired', 'Auth'))).toBe(true);
    });

    it('is false for failures after which the token may still be good', () => {
        expect(isRefreshTokenRejected(sdkError('NETWORK_ERROR', 'offline', 'Auth'))).toBe(false);
        expect(isRefreshTokenRejected(sdkError('TOKEN_SWAP_FAILED', 'HTTP 500', 'Auth'))).toBe(false);
        expect(isRefreshTokenRejected(sdkError('UNKNOWN', 'refresh token expired', 'Auth'))).toBe(false);
        expect(isRefreshTokenRejected(new Error('timeout'))).toBe(false);
    });
});

describe('isConnectionError', () => {
    it('goes by the code', () => {
        expect(isConnectionError(sdkError('CONNECTION_FAILED', 'anything'))).toBe(true);
        expect(isConnectionError(sdkError('CONNECTION_LOST', 'anything', 'Player'))).toBe(true);
        expect(isConnectionError(sdkError('NOT_CONNECTED', 'anything', 'Player'))).toBe(true);
    });

    it('does not read the message when there is another code', () => {
        expect(isConnectionError(sdkError('PREMIUM_REQUIRED', 'not connected to premium', 'Player'))).toBe(false);
        expect(isConnectionError(sdkError('INVALID_URI', 'connection refused', 'Player'))).toBe(false);
    });

    it('falls back to the message only when the code was lost', () => {
        expect(isConnectionError(sdkError('UNKNOWN', 'Connection refused'))).toBe(true);
        expect(isConnectionError(sdkError('UNKNOWN', 'Connection attempt failed.'))).toBe(true);
        expect(isConnectionError(new Error('Stream error occurred'))).toBe(true);
        expect(isConnectionError(sdkError('UNKNOWN', 'Something else'))).toBe(false);
        expect(isConnectionError(new Error('The request failed.'))).toBe(false);
    });
});

describe('isNothingToPause', () => {
    it('recognises the request Spotify refuses when nothing is playing', () => {
        expect(isNothingToPause(sdkError('UNKNOWN', 'The request failed.', 'Player'))).toBe(true);
        expect(isNothingToPause(new Error('The request failed.'))).toBe(true);
    });

    it('is false when the SDK names another cause', () => {
        expect(isNothingToPause(sdkError('PREMIUM_REQUIRED', 'The request failed.', 'Player'))).toBe(false);
        expect(isNothingToPause(sdkError('UNKNOWN', 'Something else', 'Player'))).toBe(false);
    });
});

describe('describeAuthError', () => {
    it("explains Spotify's unknown auth-service error and keeps the code", () => {
        const message = describeAuthError(sdkError('AUTH_ERROR', 'AUTHENTICATION_SERVICE_UNKNOWN_ERROR', 'Auth'));

        expect(message).toBe(
            "Spotify couldn't complete sign-in. Update the Spotify app (or clear its cache), make sure you're logged in there, then try again.\n\nError code: AUTHENTICATION_SERVICE_UNKNOWN_ERROR",
        );
    });

    it('passes any other message through', () => {
        expect(describeAuthError(sdkError('NETWORK_ERROR', 'The network is down', 'Auth'))).toBe('The network is down');
        expect(describeAuthError('plain text')).toBe('plain text');
    });
});

describe('describeRemoteRefusal', () => {
    it.each([
        '{"message":"Client authentication failed: AUTHENTICATION_SERVICE_UNKNOWN_ERROR"}',
        '{"message":"Explicit user authorization is required to use Spotify. The user has to complete the auth-flow"}',
    ])('says that Spotify does not let Tempofy control the music, with its answer: %s', (message) => {
        const text = describeRemoteRefusal(message);

        expect(text).toContain("doesn't let Tempofy control the music");
        expect(text).toContain(message);
    });

    it('has nothing to say about a connection that failed for another reason', () => {
        expect(describeRemoteRefusal('Connection attempt failed.')).toBeUndefined();
    });
});

describe('describeTokenError', () => {
    it('says what to do when there is no network', () => {
        const err = sdkError('NETWORK_ERROR', 'The Internet connection appears to be offline.', 'Auth');

        expect(describeTokenError(err)).toBe("Tempofy can't reach Spotify. Check your internet connection, then try again.");
    });

    it('passes any other message through', () => {
        expect(describeTokenError(sdkError('TOKEN_SWAP_FAILED', 'Token swap server returned HTTP 500', 'Auth')))
            .toBe('Token swap server returned HTTP 500');
    });
});
