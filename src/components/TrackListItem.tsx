import React, { memo } from 'react';
import { artistsOf } from '../helpers/format';
import { coverUrlOf } from '../helpers/playlists';
import { TagInfo } from '../helpers/tags';
import { TrackObject } from '../helpers/types';
import { BpmPill } from './BpmPill';
import { TrackDetail, spokenTags } from './tags/TrackDetail';
import { Artwork, ListRow } from './ui';

const COVER_SIZE = 44;

export interface TrackListItemProps {
    item: TrackObject;
    index: number;
    /** The step of the pattern it is played for, from 0. */
    step?: number | null;
    /** The tags that were put on it. */
    tags: readonly TagInfo[];
    playing: boolean;
    /** It is the current track, and it stands still. */
    paused: boolean;
    onPress: (item: TrackObject, index: number) => void;
    /** Opens the track's tags and tempo. */
    onEdit: (item: TrackObject) => void;
}

/** A track in a playlist: press to play it, hold for its tags and tempo. */
export const TrackListItem = memo(({ item, index, step, tags, playing, paused, onPress, onEdit }: TrackListItemProps) => {
    const artists = artistsOf(item);
    const stepText = typeof step === 'number' ? `Step ${step + 1}` : '';
    const spoken = [
        playing && 'Playing',
        paused && 'Paused',
        item.name,
        [stepText, artists].filter(Boolean).join(' · '),
        spokenTags(tags),
        item.tempo ? `${item.tempo} BPM` : 'no BPM',
    ];
    return (
        <ListRow
            title={item.name}
            detail={<TrackDetail step={step} tags={tags} artists={artists} />}
            leading={<Artwork title={item.name} uri={coverUrlOf(item, COVER_SIZE)} size={COVER_SIZE} />}
            end={<BpmPill tempo={item.tempo} />}
            playing={playing}
            paused={paused}
            onPress={() => onPress(item, index)}
            onLongPress={() => onEdit(item)}
            actions={[{ name: 'tagsAndBpm', label: 'Tags and BPM', onPress: () => onEdit(item) }]}
            accessibilityLabel={spoken.filter(Boolean).join(', ')}
            accessibilityHint="Plays this track. Hold for its tags and BPM."
        />
    );
});
TrackListItem.displayName = 'TrackListItem';
