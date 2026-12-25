import { PixelRatio } from 'react-native';
import { CoverImage } from './types';

export type Playlist = SpotifyApi.PlaylistObjectSimplified;

/** `spotify` is the order Spotify gives. It has no date, so it can't be called "recent". */
export type PlaylistSort = 'spotify' | 'name' | 'tracks';

export interface PlaylistSection {
    key: 'pinned' | 'all';
    title: string;
    data: Playlist[];
}

/**
 * How many tracks a playlist has, or undefined when Spotify did not say. Newer
 * Spotify apps get the number under `items` instead of `tracks`.
 */
export const trackCountOf = (playlist: Playlist): number | undefined => {
    const loose: { tracks?: { total?: number } | null; items?: { total?: number } | null } = playlist;
    const total = loose.tracks?.total ?? loose.items?.total;
    return typeof total === 'number' ? total : undefined;
};

export const describeTrackCount = (playlist: Playlist): string => {
    const count = trackCountOf(playlist);
    if (count === undefined) return '';
    return count === 1 ? '1 track' : `${count} tracks`;
};

/** The smallest cover that is still sharp at `size`, or the largest there is. */
export const coverUrlOf = (item: { images?: readonly CoverImage[] | null }, size: number): string | undefined => {
    const images = item.images ?? [];
    const needed = size * PixelRatio.get();
    const sharp = images.filter(image => (image.width ?? 0) >= needed);
    const smallest = sharp.reduce<CoverImage | undefined>(
        (best, image) => (best === undefined || (image.width ?? 0) < (best.width ?? 0) ? image : best),
        undefined,
    );
    // Spotify lists the largest first, and leaves out the sizes of a cover the
    // user uploaded.
    return (smallest ?? images[0])?.url;
};

const matches = (playlist: Playlist, query: string): boolean => (
    [playlist.name, playlist.description, playlist.owner?.display_name]
        .some(value => !!value && value.toLocaleLowerCase().includes(query))
);

const sorted = (playlists: Playlist[], sort: PlaylistSort): Playlist[] => {
    switch (sort) {
        case 'name':
            return [...playlists].sort((a, b) => (a.name ?? '').localeCompare(b.name ?? ''));
        case 'tracks':
            return [...playlists].sort((a, b) => (trackCountOf(b) ?? -1) - (trackCountOf(a) ?? -1));
        default:
            return playlists;
    }
};

/** The list as it is shown: searched, sorted, and split in pinned and the rest. Empty parts are left out. */
export const buildPlaylistSections = (
    playlists: Playlist[],
    { query, sort, pinnedIds }: { query: string; sort: PlaylistSort; pinnedIds: readonly string[] },
): PlaylistSection[] => {
    const wanted = query.trim().toLocaleLowerCase();
    const found = sorted(wanted === '' ? playlists : playlists.filter(playlist => matches(playlist, wanted)), sort);
    const pinned = new Set(pinnedIds);
    const sections: PlaylistSection[] = [
        { key: 'pinned', title: 'Pinned', data: found.filter(playlist => pinned.has(playlist.id)) },
        { key: 'all', title: 'All playlists', data: found.filter(playlist => !pinned.has(playlist.id)) },
    ];
    return sections.filter(section => section.data.length > 0);
};
