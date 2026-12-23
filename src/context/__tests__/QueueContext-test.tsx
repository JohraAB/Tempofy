import React, { useContext } from 'react';
import { act, renderHook } from '@testing-library/react-native';
import { QueueContext, QueueContextProvider } from '../QueueContext';
import { TrackObject } from '../../helpers/types';

const track = (id: string) => ({ id, uri: `spotify:track:${id}`, name: `Track ${id}` }) as unknown as TrackObject;

const a = track('a');
const b = track('b');
const c = track('c');
const d = track('d');

const setup = async () => {
    const wrapper = ({ children }: { children: React.ReactNode }) => (
        <QueueContextProvider>{children}</QueueContextProvider>
    );
    const { result } = await renderHook(() => useContext(QueueContext), { wrapper });

    // What the player does on skip-next / skip-previous: take the track from
    // the queue and make it the current one.
    const playNext = async () => {
        let played: TrackObject | undefined;
        await act(async () => {
            played = result.current.consumeNextInQueue();
            if (played) result.current.setCurrentTrack(played);
        });
        return played;
    };
    const playPrevious = async () => {
        let played: TrackObject | undefined;
        await act(async () => {
            played = result.current.goPrevious();
            if (played) result.current.setCurrentTrack(played);
        });
        return played;
    };
    const setQueue = async (items: TrackObject[]) => {
        await act(async () => {
            result.current.setQueue(items);
        });
    };

    return { result, playNext, playPrevious, setQueue };
};

describe('QueueContext', () => {
    it('starts empty, with nothing to skip to', async () => {
        const { result } = await setup();

        expect(result.current.queue).toEqual([]);
        expect(result.current.currentTrack).toBeUndefined();
        expect(result.current.canSkipNext).toBe(false);
        expect(result.current.canSkipPrevious).toBe(false);
        expect(result.current.peekNext()).toBeUndefined();
        expect(result.current.peekPrevious()).toBeUndefined();
    });

    it('returns undefined when skipping with an empty queue or empty history', async () => {
        const { result, playNext, playPrevious } = await setup();

        expect(await playNext()).toBeUndefined();
        expect(await playPrevious()).toBeUndefined();
        expect(result.current.queue).toEqual([]);
    });

    it('setQueue fills the queue and allows skip-next only', async () => {
        const { result, setQueue } = await setup();

        await setQueue([a, b, c]);

        expect(result.current.queue).toEqual([a, b, c]);
        expect(result.current.canSkipNext).toBe(true);
        expect(result.current.canSkipPrevious).toBe(false);
        expect(result.current.peekNext()).toBe(a);
    });

    it('peekNext does not take the track out of the queue', async () => {
        const { result, setQueue } = await setup();
        await setQueue([a, b]);

        result.current.peekNext();
        result.current.peekNext();

        expect(result.current.queue).toEqual([a, b]);
    });

    it('consumeNextInQueue returns the tracks in order and shortens the queue', async () => {
        const { result, setQueue, playNext } = await setup();
        await setQueue([a, b, c]);

        expect(await playNext()).toBe(a);
        expect(result.current.queue).toEqual([b, c]);
        expect(await playNext()).toBe(b);
        expect(result.current.queue).toEqual([c]);
    });

    it('does not add history when nothing was playing', async () => {
        const { result, setQueue, playNext } = await setup();
        await setQueue([a, b]);

        await playNext();

        expect(result.current.canSkipPrevious).toBe(false);
        expect(result.current.peekPrevious()).toBeUndefined();
    });

    it('pushes the current track onto history on skip-next', async () => {
        const { result, setQueue, playNext } = await setup();
        await setQueue([a, b, c]);

        await playNext();
        await playNext();

        expect(result.current.currentTrack).toBe(b);
        expect(result.current.canSkipPrevious).toBe(true);
        expect(result.current.peekPrevious()).toBe(a);
    });

    it('cannot skip next after the last track', async () => {
        const { result, setQueue, playNext } = await setup();
        await setQueue([a, b]);

        await playNext();
        await playNext();

        expect(result.current.queue).toEqual([]);
        expect(result.current.canSkipNext).toBe(false);
        expect(await playNext()).toBeUndefined();
        expect(result.current.currentTrack).toBe(b);
    });

    it('goPrevious returns the last played track and puts the current one back first in the queue', async () => {
        const { result, setQueue, playNext, playPrevious } = await setup();
        await setQueue([a, b, c]);
        await playNext();
        await playNext();

        expect(await playPrevious()).toBe(a);

        expect(result.current.currentTrack).toBe(a);
        expect(result.current.queue).toEqual([b, c]);
        expect(result.current.canSkipPrevious).toBe(false);
        expect(result.current.canSkipNext).toBe(true);
    });

    it('skip-next after skip-previous returns to the same track', async () => {
        const { result, setQueue, playNext, playPrevious } = await setup();
        await setQueue([a, b, c, d]);
        await playNext();
        await playNext();
        await playNext();

        await playPrevious();
        await playPrevious();
        expect(result.current.currentTrack).toBe(a);
        expect(result.current.queue).toEqual([b, c, d]);

        expect(await playNext()).toBe(b);
        expect(await playNext()).toBe(c);
        expect(result.current.peekPrevious()).toBe(b);
        expect(result.current.queue).toEqual([d]);
    });

    it('setQueue clears the history', async () => {
        const { result, setQueue, playNext } = await setup();
        await setQueue([a, b, c]);
        await playNext();
        await playNext();
        expect(result.current.canSkipPrevious).toBe(true);

        await setQueue([c, d]);

        expect(result.current.canSkipPrevious).toBe(false);
        expect(result.current.peekPrevious()).toBeUndefined();
        expect(result.current.queue).toEqual([c, d]);
    });

    it('setQueue keeps the current track, which becomes history on the next skip', async () => {
        const { result, setQueue, playNext } = await setup();
        await setQueue([a, b]);
        await playNext();

        await setQueue([c, d]);
        expect(result.current.currentTrack).toBe(a);

        await playNext();
        expect(result.current.currentTrack).toBe(c);
        expect(result.current.peekPrevious()).toBe(a);
    });

    it('an empty queue from setQueue cannot be skipped', async () => {
        const { result, setQueue } = await setup();
        await setQueue([a]);

        await setQueue([]);

        expect(result.current.canSkipNext).toBe(false);
        expect(result.current.peekNext()).toBeUndefined();
    });

    it('sees its own changes straight away, before React re-renders', async () => {
        const { result } = await setup();
        const seen: (TrackObject | undefined)[] = [];

        // One act(): no re-render between the calls, as in the player's async
        // flows. The functions must still read the up-to-date queue.
        await act(async () => {
            const queue = result.current;
            queue.setQueue([a, b, c]);
            seen.push(queue.peekNext());
            const first = queue.consumeNextInQueue();
            queue.setCurrentTrack(first);
            seen.push(queue.consumeNextInQueue());
            seen.push(queue.peekPrevious());
            seen.push(queue.peekNext());
        });

        expect(seen).toEqual([a, b, a, c]);
        expect(result.current.queue).toEqual([c]);
        expect(result.current.canSkipPrevious).toBe(true);
    });

    it('setCurrentTrack(undefined) clears the current track, so the next skip adds no history', async () => {
        const { result, setQueue, playNext } = await setup();
        await setQueue([a, b]);
        await playNext();

        await act(async () => {
            result.current.setCurrentTrack(undefined);
        });
        await playNext();

        expect(result.current.currentTrack).toBe(b);
        expect(result.current.canSkipPrevious).toBe(false);
    });
});
