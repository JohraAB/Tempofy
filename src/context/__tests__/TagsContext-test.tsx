import React, { memo, useContext } from 'react';
import { Alert, Text } from 'react-native';
import AsyncStorage from '@react-native-async-storage/async-storage';
import { act, render, renderHook } from '@testing-library/react-native';
import { parseTags } from '../../helpers/tags';
import { AppContext } from '../SpotifyContext';
import { LAST_USER_KEY, TagsContext, TagsContextProvider, tagsKey } from '../TagsContext';

jest.mock('@react-native-async-storage/async-storage', () => (
    jest.requireActual('@react-native-async-storage/async-storage/jest/async-storage-mock')
));
jest.mock('../SpotifyContext', () => ({ AppContext: jest.requireActual<typeof import('react')>('react').createContext({}) }));

const saved = (name: string, tracks: object = {}) => JSON.stringify({ tags: [{ id: `id-${name}`, name }], tracks, gone: {} });
const stored = async (user: string) => parseTags(await AsyncStorage.getItem(tagsKey(user)));

const setup = async (first: { userId?: string; isConnected?: boolean; restoring?: boolean } = { userId: 'anna' }) => {
    const app = { isConnected: true, restoring: false, ...first };
    const wrapper = ({ children }: { children: React.ReactNode }) => (
        <AppContext.Provider value={{ isConnected: app.isConnected, restoring: app.restoring, user: { id: app.userId } } as never}>
            <TagsContextProvider>{children}</TagsContextProvider>
        </AppContext.Provider>
    );
    const { result, rerender, unmount } = await renderHook(() => useContext(TagsContext), { wrapper });
    await act(async () => {});
    return {
        now: () => result.current,
        names: () => result.current.tags.map(({ fullName }) => fullName),
        update: async (change: Partial<typeof app>) => {
            Object.assign(app, change);
            await act(async () => { await rerender(undefined); });
        },
        run: (what: () => void) => act(async () => what()),
        unmount,
    };
};

const realGet = jest.mocked(AsyncStorage.getItem).getMockImplementation()!;
let alert: jest.SpyInstance;
beforeEach(async () => {
    // A test may have replaced it.
    jest.mocked(AsyncStorage.getItem).mockImplementation(realGet);
    alert = jest.spyOn(Alert, 'alert').mockImplementation(() => {});
    await AsyncStorage.clear();
    jest.clearAllMocks();
});

it('makes, puts on, renames and deletes, and keeps it on the phone', async () => {
    const { now, names, run } = await setup();
    expect(now().status).toBe('ready');
    let jazz = '';
    await run(() => {
        // One after the other, before a render.
        jazz = now().addTag('Blues/Jazz')!.id;
        now().setTag('track', jazz, true);
        now().addTag('Easy');
    });
    expect(names()).toEqual(['Blues', 'Blues/Jazz', 'Easy']);
    const [blues] = now().tags;
    expect(now().tagsOf('track').map(({ fullName }) => fullName)).toEqual(['Blues/Jazz']);
    expect(now().trackTags).toEqual({ track: [blues.id, jazz] });
    expect(now().counts).toEqual({ [blues.id]: 1, [jazz]: 1 });
    expect(now().subTagsOf(blues.id).map(({ name }) => name)).toEqual(['Jazz']);
    expect(now().goesWith(blues.id)).toEqual({ tags: now().tags.slice(0, 2), trackCount: 1 });

    await run(() => { expect(now().renameTag(blues.id, 'Swing')).toBeNull(); });
    expect(now().nameOf(jazz)).toBe('Swing/Jazz');
    await run(() => { expect(now().renameTag(blues.id, 'easy')).toBe('You already have a tag called Easy.'); });
    expect(await stored('anna')).toMatchObject({ tags: [{ name: 'Swing' }, { name: 'Jazz' }, { name: 'Easy' }], tracks: { track: [jazz] } });

    await run(() => now().deleteTag(blues.id));
    expect(names()).toEqual(['Easy']);
    expect([now().isDeleted(jazz), now().nameOf(jazz), now().tagOf(jazz)]).toEqual([true, 'Swing/Jazz', undefined]);
    expect([now().nameOf('unknown'), now().isDeleted('unknown')]).toEqual([null, true]);
    expect(await stored('anna')).toMatchObject({ tracks: {}, gone: { [blues.id]: 'Swing', [jazz]: 'Swing/Jazz' } });
});

it('gives the tag that is there for a name that is used, and none for one that cannot be', async () => {
    const { now, names, run } = await setup();
    await run(() => { now().addTag('Easy'); });
    const [easy] = now().tags;
    await run(() => {
        expect(now().addTag(' EASY')).toBe(easy);
        expect(now().addTag('a/b/c')).toBeNull();
        now().setTag('track', 'unknown', true);
    });
    expect(names()).toEqual(['Easy']);
    expect(jest.mocked(AsyncStorage.setItem).mock.calls.filter(([key]) => key === tagsKey('anna'))).toHaveLength(1);
});

it('is still there the next time, before the profile has come', async () => {
    const first = await setup();
    await first.run(() => { first.now().addTag('Easy'); });
    await first.unmount();

    const { now, names, run, update } = await setup({ isConnected: false, restoring: true });
    expect(names()).toEqual(['Easy']);
    await update({ isConnected: true, restoring: false });
    expect(names()).toEqual(['Easy']);
    expect(await AsyncStorage.getItem(LAST_USER_KEY)).toBe('anna');
    await run(() => { now().addTag('Hard'); });
    jest.mocked(AsyncStorage.getItem).mockClear();
    await update({ userId: 'anna' });
    expect(names()).toEqual(['Easy', 'Hard']);
    expect(AsyncStorage.getItem).not.toHaveBeenCalled();
    expect((await stored('anna'))?.tags).toHaveLength(2);
});

it('waits for the first profile, and never writes without a user', async () => {
    const { now, run, update } = await setup({});
    expect(now().status).toBe('loading');
    await run(() => { expect(now().addTag('Easy')).toBeNull(); });
    await update({ userId: '' });
    expect(now().status).toBe('loading');
    expect(AsyncStorage.setItem).not.toHaveBeenCalled();
    await update({ userId: 'anna' });
    expect(now().status).toBe('ready');
    expect(await AsyncStorage.getItem(LAST_USER_KEY)).toBe('anna');
});

it('never mixes the tags of two users', async () => {
    await AsyncStorage.setItem(tagsKey('anna'), saved('Annas', { track: ['id-Annas'] }));
    await AsyncStorage.setItem(tagsKey('bob'), saved('Bobs'));
    await AsyncStorage.setItem(LAST_USER_KEY, 'anna');
    const { now, names, run, update } = await setup({});
    expect(names()).toEqual(['Annas']);

    // Somebody else after all.
    await update({ userId: 'bob' });
    expect(names()).toEqual(['Bobs']);
    expect(now().tagsOf('track')).toEqual([]);
    await run(() => { now().addTag('More'); });
    expect((await stored('anna'))?.tags.map(({ name }) => name)).toEqual(['Annas']);
    expect((await stored('bob'))?.tags.map(({ name }) => name)).toEqual(['Bobs', 'More']);
    expect(await AsyncStorage.getItem(LAST_USER_KEY)).toBe('bob');
});

it('shows and changes nothing of a user while the tags of the next one are read', async () => {
    await AsyncStorage.setItem(tagsKey('anna'), saved('Annas'));
    const { now, names, run, update } = await setup();
    let answer = (_: string | null) => {};
    jest.mocked(AsyncStorage.getItem).mockImplementationOnce(() => new Promise((resolve) => { answer = resolve; }));
    await update({ userId: 'bob' });
    expect([now().status, names()]).toEqual(['loading', []]);
    await run(() => { expect(now().addTag('Lost')).toBeNull(); });
    // Back before it was answered: that answer is for nobody.
    await update({ userId: 'anna' });
    await run(() => answer(saved('Bobs')));
    expect(names()).toEqual(['Annas']);
});

it('forgets who it was when they sign out', async () => {
    await AsyncStorage.setItem(tagsKey('anna'), saved('Annas'));
    const { now, names, update } = await setup();
    expect(names()).toEqual(['Annas']);
    await update({ isConnected: false, userId: undefined });
    expect([now().status, names()]).toEqual(['loading', []]);
    expect(await AsyncStorage.getItem(LAST_USER_KEY)).toBeNull();
    await update({ isConnected: true });
    expect(now().status).toBe('loading');
    await update({ userId: 'anna' });
    expect(names()).toEqual(['Annas']);
});

it.each([
    ['before the phone says who was last', true],
    ['after it', false],
])('forgets who it was when their session turns out to be over at launch, %s', async (_, isLate) => {
    await AsyncStorage.setItem(tagsKey('anna'), saved('Annas'));
    await AsyncStorage.setItem(tagsKey('bob'), saved('Bobs'));
    await AsyncStorage.setItem(LAST_USER_KEY, 'anna');
    let answer = () => {};
    if (isLate) jest.mocked(AsyncStorage.getItem).mockImplementationOnce(() => new Promise((resolve) => { answer = () => resolve('anna'); }));
    const { now, run, update, names } = await setup({ isConnected: false, restoring: true });
    await update({ restoring: false });
    // Somebody else signs in, and the profile is on its way.
    await update({ isConnected: true });
    await run(answer);
    expect([now().status, names()]).toEqual(['loading', []]);
    expect(await AsyncStorage.getItem(LAST_USER_KEY)).toBeNull();
    await run(() => { expect(now().addTag('Lost')).toBeNull(); });
    await update({ userId: 'bob' });
    expect(names()).toEqual(['Bobs']);
    expect((await stored('anna'))?.tags).toHaveLength(1);
});

it.each([
    ['the phone does not give them', null],
    ['they are damaged', '{"tags":'],
])('writes nothing over tags that could not be read: %s', async (_, raw) => {
    if (raw) await AsyncStorage.setItem(tagsKey('anna'), raw);
    else jest.mocked(AsyncStorage.getItem).mockImplementation(async (key) => { throw new Error(key); });
    const { now, run } = await setup();
    expect(now().status).toBe('failed');
    jest.mocked(AsyncStorage.setItem).mockClear();
    await run(() => {
        expect(now().addTag('Easy')).toBeNull();
        expect(now().renameTag('x', 'y')).toMatch(/not loaded/);
    });
    expect(now().isDeleted('x')).toBe(false);
    expect(AsyncStorage.setItem).not.toHaveBeenCalled();

    jest.mocked(AsyncStorage.getItem).mockImplementation(async () => saved('Easy'));
    await run(() => now().reload());
    expect(now().status).toBe('ready');
    expect(now().tags).toHaveLength(1);
});

it('says so when a change could not be stored, and keeps it while the app is open', async () => {
    const { now, names, run } = await setup();
    jest.mocked(AsyncStorage.setItem).mockRejectedValueOnce(new Error('full'));
    await run(() => { now().addTag('Easy'); });
    expect(alert).toHaveBeenCalledWith('Not saved on the phone', expect.not.stringContaining('Easy'));
    expect(names()).toEqual(['Easy']);
    await run(() => { now().addTag('Hard'); });
    expect((await stored('anna'))?.tags).toHaveLength(2);
    expect(alert).toHaveBeenCalledTimes(1);
});

it('writes one change after the other, so that the last one stays', async () => {
    const { now, run } = await setup();
    const real = jest.mocked(AsyncStorage.setItem).getMockImplementation()!;
    let write = () => {};
    jest.mocked(AsyncStorage.setItem).mockImplementationOnce(async (...args) => {
        await new Promise<void>((resolve) => { write = resolve; });
        return real(...args);
    });
    await run(() => { now().addTag('Easy'); });
    await run(() => { now().addTag('Hard'); });
    expect(await stored('anna')).toEqual({ tags: [], tracks: {}, gone: {} });
    await run(() => write());
    expect((await stored('anna'))?.tags).toHaveLength(2);
});

it('draws only the row of a track that is tagged', async () => {
    const drawn: string[] = [];
    let context: React.ContextType<typeof TagsContext>;
    const Row = memo(({ id, tags }: { id: string; tags: readonly { fullName: string }[] }) => {
        drawn.push(id);
        return <Text>{tags.map(({ fullName }) => fullName).join()}</Text>;
    });
    Row.displayName = 'Row';
    const List = () => {
        const now = useContext(TagsContext);
        context = now;
        return ['a', 'b', 'c'].map(id => <Row key={id} id={id} tags={now.tagsOf(id)} />);
    };
    await render(
        <AppContext.Provider value={{ isConnected: true, user: { id: 'anna' } } as never}><TagsContextProvider><List /></TagsContextProvider></AppContext.Provider>,
    );
    await act(async () => {
        context.setTag('a', context.addTag('Easy')!.id, true);
    });
    drawn.length = 0;
    await act(async () => { context.setTag('b', context.tags[0].id, true); });
    expect(drawn).toEqual(['b']);
    await act(async () => { context.addTag('Hard'); });
    expect(drawn).toEqual(['b']);
});
