import React from 'react';
import { Playlist, coverUrlOf, describeTrackCount } from '../helpers/playlists';
import { Artwork, IconButton, ListRow } from './ui';

const COVER_SIZE = 48;

export interface PlaylistListItemProps {
    item: Playlist;
    pinned: boolean;
    onPress: (item: Playlist) => void;
    onTogglePin: (item: Playlist) => void;
}

export const PlaylistListItem = ({ item, pinned, onPress, onTogglePin }: PlaylistListItemProps) => {
    const name = item.name || 'Untitled playlist';
    return (
        <ListRow
            title={name}
            subtitle={describeTrackCount(item)}
            leading={<Artwork title={name} uri={coverUrlOf(item, COVER_SIZE)} size={COVER_SIZE} />}
            onPress={() => onPress(item)}
            trailing={
                <IconButton
                    icon={pinned ? 'pin' : 'pin-outline'}
                    iconSize={22}
                    color={pinned ? 'link' : 'textMuted'}
                    label={`${pinned ? 'Unpin' : 'Pin'} ${name}`}
                    onPress={() => onTogglePin(item)}
                />
            }
        />
    );
};
