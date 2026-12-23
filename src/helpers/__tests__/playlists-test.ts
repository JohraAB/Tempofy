import { PixelRatio } from 'react-native';
import { Playlist, buildPlaylistSections, coverUrlOf, describeTrackCount, trackCountOf } from '../playlists';

const playlist = (id: string, name: string, total: number, extra: object = {}): Playlist => (
    { id, name, tracks: { href: '', total }, images: [], ...extra } as unknown as Playlist
);

const all = [
    playlist('1', 'Thursday spin class', 12),
    playlist('2', 'Sunday long run', 48),
    playlist('3', 'warm-up', 16, { description: 'Slow Salsa' }),
    playlist('4', 'Dance cardio', 31, { owner: { display_name: 'Studio Nord' } }),
];

const build = (options: Partial<Parameters<typeof buildPlaylistSections>[1]> = {}) => (
    buildPlaylistSections(all, { query: '', sort: 'spotify', pinnedIds: [], ...options })
        .map(section => [section.title, section.data.map(item => item.id).join('')])
);

describe('buildPlaylistSections', () => {
    it("keeps Spotify's order to begin with", () => {
        expect(build()).toEqual([['All playlists', '1234']]);
    });

    it('sorts by name whatever the case, and by most tracks', () => {
        expect(build({ sort: 'name' })).toEqual([['All playlists', '4213']]);
        expect(build({ sort: 'tracks' })).toEqual([['All playlists', '2431']]);
    });

    it('does not change the list it was given', () => {
        build({ sort: 'name' });
        expect(all.map(item => item.id).join('')).toBe('1234');
    });

    it('puts the pinned ones first, in the chosen order', () => {
        expect(build({ pinnedIds: ['1', '4', 'gone'] })).toEqual([['Pinned', '14'], ['All playlists', '23']]);
        expect(build({ pinnedIds: ['1', '4'], sort: 'name' })).toEqual([['Pinned', '41'], ['All playlists', '23']]);
    });

    it('leaves out a part with nothing in it', () => {
        expect(build({ pinnedIds: ['1', '2', '3', '4'] })).toEqual([['Pinned', '1234']]);
    });

    it('searches the name, the description and the owner', () => {
        expect(build({ query: '  SUNDAY ' })).toEqual([['All playlists', '2']]);
        expect(build({ query: 'salsa' })).toEqual([['All playlists', '3']]);
        expect(build({ query: 'nord' })).toEqual([['All playlists', '4']]);
        expect(build({ query: 'tango' })).toEqual([]);
    });

    it('searches the pinned ones too', () => {
        expect(build({ query: 'un', pinnedIds: ['2'] })).toEqual([['Pinned', '2']]);
    });
});

describe('trackCountOf', () => {
    it('reads the number from where newer Spotify apps get it', () => {
        const newer = { ...playlist('1', 'a', 0), tracks: undefined, items: { href: '', total: 7 } } as unknown as Playlist;
        expect(trackCountOf(newer)).toBe(7);
    });

    it('says nothing when Spotify gives no number', () => {
        const unknown = { ...playlist('1', 'a', 0), tracks: undefined } as unknown as Playlist;
        expect(trackCountOf(unknown)).toBeUndefined();
        expect(describeTrackCount(unknown)).toBe('');
        expect(buildPlaylistSections([unknown, all[0]], { query: '', sort: 'tracks', pinnedIds: [] })[0].data[1]).toBe(unknown);
    });

    it('counts one track as one', () => {
        expect(describeTrackCount(playlist('1', 'a', 1))).toBe('1 track');
        expect(describeTrackCount(playlist('1', 'a', 0))).toBe('0 tracks');
    });
});

describe('coverUrlOf', () => {
    const images = [{ url: 'big', width: 640 }, { url: 'middle', width: 300 }, { url: 'small', width: 60 }];

    afterEach(() => jest.restoreAllMocks());

    it('takes the smallest one that is sharp enough', () => {
        jest.spyOn(PixelRatio, 'get').mockReturnValue(3);
        expect(coverUrlOf(playlist('1', 'a', 0, { images }), 48)).toBe('middle');
        expect(coverUrlOf(playlist('1', 'a', 0, { images }), 20)).toBe('small');
        expect(coverUrlOf(playlist('1', 'a', 0, { images }), 400)).toBe('big');
    });

    it('takes the first when the sizes are missing, and nothing without images', () => {
        expect(coverUrlOf(playlist('1', 'a', 0, { images: [{ url: 'own', width: null }] }), 48)).toBe('own');
        expect(coverUrlOf(playlist('1', 'a', 0, { images: null }), 48)).toBeUndefined();
    });
});
