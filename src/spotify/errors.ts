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

/** The SDK takes one attempt to connect at a time, and there was one already. It has no code of its own. */
export function isAttemptInProgress(err: unknown): boolean {
    return messageOf(err).toLowerCase().includes('already in progress');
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
 * The Spotify app on the phone turned Tempofy away. It answers
 * AUTHENTICATION_SERVICE_UNKNOWN_ERROR when it does not accept the app that
 * asks: the build has the wrong client ID, or its package name and signing
 * fingerprint (SHA-1) are not in Spotify's developer dashboard. The SDK passes
 * it on as the message of a plain AUTH_ERROR, so it is found in the message.
 */
export function isRefusedBySpotifyApp(err: unknown): boolean {
    return messageOf(err).includes(AUTH_SERVICE_UNKNOWN_ERROR);
}

/**
 * What to tell the user when the Spotify app does not let Tempofy control the
 * music, or undefined when that is not what went wrong. It checks the app that
 * asks here too, so this can happen to a user who signed in through the
 * browser. Opening Spotify, the advice for any other failed connection, does
 * not help then. Android only: on iOS opening Spotify asks for the approval.
 */
export function describeRemoteRefusal(message: string): string | undefined {
    if (isRefusedBySpotifyApp(message) || message.includes('Explicit user authorization is required')) {
        return `You are signed in, but the Spotify app on this phone doesn't let Tempofy control the music.\n\nSpotify's answer: ${message}`;
    }
    return undefined;
}

/**
 * What to tell the user when signing in failed. When the Spotify app refused
 * (see isRefusedBySpotifyApp) the user gets something they can act on, with
 * the code kept for support.
 */
export function describeAuthError(err: unknown): string {
    const message = messageOf(err);
    if (isRefusedBySpotifyApp(err)) {
        return "Spotify couldn't complete sign-in. Update the Spotify app (or clear its cache), make sure you're logged in there, then try again.\n\nError code: " + AUTH_SERVICE_UNKNOWN_ERROR;
    }
    return message;
}
