import React from 'react';
import { act, renderHook } from '@testing-library/react-native';
import { AppContext } from '../../../context/SpotifyContext';
import { useLoadedCover } from '../useLoadedCover';

jest.mock('../../../context/SpotifyContext', () => ({ AppContext: jest.requireActual<typeof import('react')>('react').createContext({}) }));

const open = async (loadCover: jest.Mock, id: string | undefined, remoteConnected = true) => renderHook(
    ({ id: shown }: { id: string | undefined }) => useLoadedCover(shown),
    {
        initialProps: { id },
        wrapper: ({ children }: { children: React.ReactNode }) => (
            <AppContext.Provider value={{ loadCover, remoteConnected } as any}>{children}</AppContext.Provider>
        ),
    },
);

afterEach(() => jest.restoreAllMocks());

it('gets the cover from the Spotify app, once for each track', async () => {
    const loadCover = jest.fn(async (id: string) => `file:${id}`);
    const { result, rerender } = await open(loadCover, 'one');
    await act(async () => {});
    expect(result.current).toEqual([{ url: 'file:one' }]);
    await rerender({ id: 'one' });
    expect(loadCover).toHaveBeenCalledTimes(1);
    await rerender({ id: 'two' });
    await act(async () => {});
    expect(result.current).toEqual([{ url: 'file:two' }]);
});

it('never shows the cover of the track before', async () => {
    const answers: Record<string, (url: string) => void> = {};
    const loadCover = jest.fn((id: string) => new Promise<string>((resolve) => { answers[id] = resolve; }));
    const { result, rerender } = await open(loadCover, 'one');
    await rerender({ id: 'two' });
    await act(async () => answers.one('file:one'));
    expect(result.current).toEqual([]);
    await act(async () => answers.two('file:two'));
    expect(result.current).toEqual([{ url: 'file:two' }]);
});

it('does without one when there is none to get, or Spotify gives none', async () => {
    jest.spyOn(console, 'log').mockImplementation(() => {});
    const loadCover = jest.fn().mockRejectedValue(new Error('no'));
    expect((await open(loadCover, undefined)).result.current).toEqual([]);
    expect((await open(loadCover, 'one', false)).result.current).toEqual([]);
    expect(loadCover).not.toHaveBeenCalled();
    const { result } = await open(loadCover, 'one');
    await act(async () => {});
    expect(result.current).toEqual([]);
});
