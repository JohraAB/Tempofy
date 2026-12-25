import { ATTEMPT_MS, BACK_MS, RELEASE_MS, createRemoteLink } from '../remote';

jest.mock('@wwdrew/expo-spotify-sdk', () => ({ AppRemote: {} }));

const failed = (message: string) => Object.assign(new Error(message), { code: 'CONNECTION_FAILED' });
const advance = (ms: number) => jest.advanceTimersByTimeAsync(ms);

/** The SDK on iOS: one attempt at a time, open until `answer` or `disconnect`. */
const setup = () => {
    let pending: { resolve: () => void; reject: (err: unknown) => void } | null = null;
    let connected = false;
    let inFront = true;
    const listeners = new Set<(inFront: boolean) => void>();
    const begin = () => new Promise<void>((resolve, reject) => {
        if (pending) {
            reject(failed('A connection attempt is already in progress'));
            return;
        }
        pending = { resolve, reject };
    });
    const answer = (err?: unknown) => {
        const attempt = pending;
        pending = null;
        connected = err === undefined;
        if (err === undefined) attempt?.resolve(); else attempt?.reject(err);
    };
    const native = {
        isConnected: () => connected,
        connect: jest.fn(begin),
        authorizeAndPlay: jest.fn(async (_token: string, _uri?: string) => {
            if (!connected) await begin();
        }),
        disconnect: jest.fn(async () => {
            if (pending) answer(failed('Disconnected before connection completed'));
            connected = false;
        }),
    };
    const link = createRemoteLink(native, {
        isInFront: () => inFront,
        subscribe: (listener) => {
            listeners.add(listener);
            return () => { listeners.delete(listener); };
        },
    });
    const go = (to: boolean) => {
        inFront = to;
        [...listeners].forEach(listen => listen(to));
    };
    return { native, link, answer, go, listeners };
};

const outcome = (promise: Promise<void>) => {
    const result: { is: string } = { is: 'open' };
    promise.then(() => { result.is = 'done'; }, (err) => { result.is = err.message; });
    return result;
};

beforeEach(() => { jest.useFakeTimers(); });
afterEach(() => { jest.useRealTimers(); });

it('waits for as long as the user is in Spotify', async () => {
    const { link, native, answer, go, listeners } = setup();
    const result = outcome(link.authorizeAndPlay('t', 'a'));
    go(false);
    await advance(10 * 60000);
    expect(result.is).toBe('open');
    go(true);
    await advance(1000);
    answer();
    await advance(0);
    expect(result.is).toBe('done');
    expect(native.disconnect).not.toHaveBeenCalled();
    expect(listeners.size).toBe(0);
});

it('ends an attempt that is not answered, so that the next one can start', async () => {
    const { link, native, answer } = setup();
    const result = outcome(link.connect('t'));
    await advance(ATTEMPT_MS + RELEASE_MS);
    expect(result.is).toBe('Spotify did not answer.');
    const next = outcome(link.connect('t'));
    await advance(0);
    expect(native.connect).toHaveBeenCalledTimes(2);
    answer();
    await advance(0);
    expect(next.is).toBe('done');
});

it('clears an attempt that was left behind when the JavaScript was loaded anew', async () => {
    const { link, native, answer } = setup();
    native.connect().catch(() => {});
    const result = outcome(link.authorizeAndPlay('t', 'a'));
    await advance(RELEASE_MS);
    answer();
    await advance(0);
    expect(result.is).toBe('done');
});

it('says so, and does not open Spotify by itself again, when Spotify cannot be reached after all', async () => {
    const { link, native, answer, go } = setup();
    const result = outcome(link.authorizeAndPlay('t', 'a'));
    go(false);
    go(true);
    await advance(BACK_MS + RELEASE_MS);
    answer(failed('Connection refused'));
    await advance(0);
    expect(result.is).toBe('Connection refused');
    expect(native.authorizeAndPlay).toHaveBeenCalledTimes(1);
    expect(link.hasFailedToWake()).toBe(true);
    const later = outcome(link.connect('t'));
    await advance(0);
    answer();
    await advance(0);
    expect(later.is).toBe('done');
    expect(link.hasFailedToWake()).toBe(false);
});

it('opens Spotify once for the same track, and plays another one over the connection it got', async () => {
    const { link, native, answer } = setup();
    const results = [outcome(link.authorizeAndPlay('t', 'a')), outcome(link.authorizeAndPlay('t', 'a')), outcome(link.authorizeAndPlay('t', 'b'))];
    await advance(0);
    expect(native.authorizeAndPlay).toHaveBeenCalledTimes(1);
    answer();
    await advance(0);
    expect(results.map(({ is }) => is)).toEqual(['done', 'done', 'done']);
    expect(native.authorizeAndPlay.mock.calls.map(([, uri]) => uri)).toEqual(['a', 'b']);
});

it('does not open Spotify for a command that was replaced while it waited', async () => {
    const { link, native, answer } = setup();
    outcome(link.connect('t'));
    let wanted = true;
    const result = outcome(link.authorizeAndPlay('t', 'a', () => wanted));
    wanted = false;
    answer(failed('Connection refused'));
    await advance(0);
    expect(result.is).toBe('Not wanted any more');
    expect(native.authorizeAndPlay).not.toHaveBeenCalled();
});
