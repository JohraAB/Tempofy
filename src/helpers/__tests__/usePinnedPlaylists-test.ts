import AsyncStorage from '@react-native-async-storage/async-storage';
import { act, renderHook } from '@testing-library/react-native';
import { usePinnedPlaylists } from '../usePinnedPlaylists';

jest.mock('@react-native-async-storage/async-storage', () => (
    jest.requireActual('@react-native-async-storage/async-storage/jest/async-storage-mock')
));

const KEY = '@tempofy:pinned-playlists:anna';

const setup = async (userId?: string) => (
    renderHook(({ id }: { id?: string }) => usePinnedPlaylists(id), { initialProps: { id: userId } })
);

const stored = async (key = KEY) => JSON.parse((await AsyncStorage.getItem(key)) ?? 'null');

beforeEach(async () => {
    jest.restoreAllMocks();
    await AsyncStorage.clear();
});

it('shows the saved pins, and saves a change', async () => {
    await AsyncStorage.setItem(KEY, '["a"]');
    const { result } = await setup('anna');
    expect(result.current.pinnedIds).toEqual(['a']);

    await act(async () => result.current.togglePin('b'));
    expect(result.current.pinnedIds).toEqual(['a', 'b']);
    expect(await stored()).toEqual(['a', 'b']);

    await act(async () => result.current.togglePin('a'));
    expect(await stored()).toEqual(['b']);
});

it('is still there the next time', async () => {
    const first = await setup('anna');
    await act(async () => first.result.current.togglePin('a'));
    await first.unmount();

    const second = await setup('anna');
    expect(second.result.current.pinnedIds).toEqual(['a']);
});

it('adds a pin made before the user is known to the saved ones', async () => {
    await AsyncStorage.setItem(KEY, '["a"]');
    const { result, rerender } = await setup(undefined);
    await act(async () => result.current.togglePin('b'));
    expect(result.current.pinnedIds).toEqual(['b']);

    await rerender({ id: 'anna' });
    expect(result.current.pinnedIds).toEqual(['a', 'b']);
    expect(await stored()).toEqual(['a', 'b']);
});

it('keeps a saved pin that is pinned again before the user is known', async () => {
    await AsyncStorage.setItem(KEY, '["a"]');
    const { result, rerender } = await setup(undefined);
    await act(async () => result.current.togglePin('a'));
    await rerender({ id: 'anna' });
    expect(result.current.pinnedIds).toEqual(['a']);
    expect(await stored()).toEqual(['a']);
});

it("does not show or save one user's pins for another", async () => {
    await AsyncStorage.setItem(KEY, '["a"]');
    const { result, rerender } = await setup('anna');
    await rerender({ id: 'ben' });
    expect(result.current.pinnedIds).toEqual([]);

    await act(async () => result.current.togglePin('x'));
    expect(await stored()).toEqual(['a']);
    expect(await stored('@tempofy:pinned-playlists:ben')).toEqual(['x']);

    await rerender({ id: undefined });
    expect(result.current.pinnedIds).toEqual([]);
});

it.each(['not json', '{"a":1}', 'null'])('starts empty when what is saved is %s', async (saved) => {
    await AsyncStorage.setItem(KEY, saved);
    const { result } = await setup('anna');
    expect(result.current.pinnedIds).toEqual([]);
});

it('does not save over pins it could not read', async () => {
    await AsyncStorage.setItem(KEY, '["a"]');
    jest.spyOn(AsyncStorage, 'getItem').mockRejectedValueOnce(new Error('disk'));
    const { result } = await setup('anna');

    await act(async () => result.current.togglePin('b'));
    expect(result.current.pinnedIds).toEqual(['b']);
    expect(await stored()).toEqual(['a']);
});
