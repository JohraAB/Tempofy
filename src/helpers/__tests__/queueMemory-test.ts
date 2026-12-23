import AsyncStorage from '@react-native-async-storage/async-storage';
import { readQueued, rememberQueued } from '../queueMemory';

jest.mock('@react-native-async-storage/async-storage', () =>
    jest.requireActual('@react-native-async-storage/async-storage/jest/async-storage-mock'),
);

const KEY = '@tempofy:spotify-queue';

describe('the tracks left in Spotify\'s queue', () => {
    beforeEach(() => AsyncStorage.clear());
    afterEach(() => jest.restoreAllMocks());

    it('are there the next time', async () => {
        rememberQueued(['spotify:track:a', 'spotify:track:b']);
        expect(await readQueued()).toEqual(['spotify:track:a', 'spotify:track:b']);
        rememberQueued([]);
        expect(await readQueued()).toEqual([]);
    });

    it('are forgotten the next day', async () => {
        rememberQueued(['spotify:track:a']);
        const now = Date.now();
        jest.spyOn(Date, 'now').mockReturnValue(now + 13 * 60 * 60 * 1000);
        expect(await readQueued()).toEqual([]);
    });

    it.each([null, 'not json', '[]', '{"uris":3,"at":1}', '5'])('are none when %s is stored', async (stored) => {
        if (stored !== null) await AsyncStorage.setItem(KEY, stored);
        expect(await readQueued()).toEqual([]);
    });

    it('are none when the storage cannot be read', async () => {
        jest.mocked(AsyncStorage.getItem).mockRejectedValueOnce(new Error('No'));
        expect(await readQueued()).toEqual([]);
    });
});
