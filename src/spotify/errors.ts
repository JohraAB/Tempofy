// What a Spotify SDK error means for the app. Every error the SDK throws
// (AuthError, AppRemoteError, PlayerError) carries a `code`; the decisions here
// are made on that code. The two places where the SDK has no code for the case
// are marked, and are the only ones that still read the message.
//
// Nothing here imports the SDK, so it runs in tests without the native module.

/** The SDK's code on an error, when it has one. */
export function codeOf(err: unknown): string | undefined {
    if (typeof err !== 'object' || err === null) {
        return undefined;
    }
    const code = (err as { code?: unknown }).code;
    return typeof code === 'string' ? code : undefined;
}

export function messageOf(err: unknown): string {
    if (err instanceof Error) {
        return err.message;
    }
    if (typeof err === 'object' && err !== null && typeof (err as { message?: unknown }).message === 'string') {
        return (err as { message: string }).message;
    }
    return String(err);
}

/** The user closed Spotify's sign-in without finishing it. */
export function isUserCancelled(err: unknown): boolean {
    return codeOf(err) === 'USER_CANCELLED';
}

/**
 * Spotify refused the refresh token itself (expired or revoked): the only
 * refresh failure after which signing in again is the way forward. Being
 * offline (NETWORK_ERROR) or a failing token server (TOKEN_SWAP_FAILED) are
 * not: the token may be perfectly good.
 */
export function isRefreshTokenRejected(err: unknown): boolean {
    return codeOf(err) === 'REFRESH_TOKEN_EXPIRED';
}

const CONNECTION_CODES = new Set(['CONNECTION_FAILED', 'CONNECTION_LOST', 'NOT_CONNECTED']);

// What a failed connection looked like when the native side did not pass its
// code on (iOS before Expo SDK 57 dropped it, leaving code UNKNOWN and only the
// message). Consulted only when there is no usable code. Whether a current
// build still needs it can only be seen on a device; once CONNECTION_FAILED is
// seen to arrive there, this list can go.
const UNCODED_CONNECTION_SIGNATURES = [
    'connection refused',
    'connection attempt failed',
    'stream error',
    'not connected',
];

/** The Spotify app could not be reached: not running, suspended, or the link dropped. */
export function isConnectionError(err: unknown): boolean {
    const code = codeOf(err);
    if (code !== undefined && CONNECTION_CODES.has(code)) {
        return true;
    }
    if (code !== undefined && code !== 'UNKNOWN') {
        return false;
    }
    const message = messageOf(err).toLowerCase();
    return UNCODED_CONNECTION_SIGNATURES.some(signature => message.includes(signature));
}

/**
 * Spotify refused a pause because nothing is playing. The SDK has no code for
 * this: the App Remote's "request failed" reaches JS as a PlayerError with
 * code UNKNOWN, so the message is all there is to go on.
 */
export function isNothingToPause(err: unknown): boolean {
    const code = codeOf(err);
    if (code !== undefined && code !== 'UNKNOWN') {
        return false;
    }
    return messageOf(err).toLowerCase().includes('the request failed');
}

/**
 * What to tell the user when no access token could be had, so nothing could
 * be sent to Spotify. Without network (the usual cause: the app was started
 * offline and is still offline) the SDK's message is the platform's own, so
 * it is replaced by one that says what to do.
 */
export function describeTokenError(err: unknown): string {
    if (codeOf(err) === 'NETWORK_ERROR') {
        return "Tempofy can't reach Spotify. Check your internet connection, then try again.";
    }
    return messageOf(err);
}

const AUTH_SERVICE_UNKNOWN_ERROR = 'AUTHENTICATION_SERVICE_UNKNOWN_ERROR';

/**
 * What to tell the user when signing in failed. Spotify's auth service answers
 * AUTHENTICATION_SERVICE_UNKNOWN_ERROR when it rejects the sign-in (an outdated
 * or broken Spotify app, or a build or account Spotify does not accept). The
 * SDK passes that on as the message of a plain AUTH_ERROR, so it is found in
 * the message; the user gets something they can act on, with the code kept for
 * support.
 */
export function describeAuthError(err: unknown): string {
    const message = messageOf(err);
    if (message.includes(AUTH_SERVICE_UNKNOWN_ERROR)) {
        return "Spotify couldn't complete sign-in. Update the Spotify app (or clear its cache), make sure you're logged in there, then try again.\n\nError code: " + AUTH_SERVICE_UNKNOWN_ERROR;
    }
    return message;
}
