import React, { memo } from 'react';
import { artistsOf } from '../helpers/format';
import { TrackObject } from '../helpers/types';
import { BpmPill } from './BpmPill';
import { Artwork, ListRow } from './ui';

export interface TrackListItemProps {
    item: TrackObject;
    index: number;
    /** The step of the tempo pattern it is played for, from 0. */
    step?: number | null;
    /** Its tempo in bars a minute of the dance that is chosen. */
    bars?: number | null;
    playing: boolean;
    /** It is the current track, and it stands still. */
    paused: boolean;
    onPress: (item: TrackObject, index: number) => void;
    /** Corrects the track's tempo. */
    onCorrectBpm: (item: TrackObject) => void;
}

/** A track in a playlist: press to play it, hold to correct its tempo. */
export const TrackListItem = memo(({ item, index, step, bars, playing, paused, onPress, onCorrectBpm }: TrackListItemProps) => {
    const artists = artistsOf(item);
    const place = typeof step === 'number' ? `Tempo ${step + 1}` : typeof bars === 'number' ? `${bars} bars` : '';
    const subtitle = [place, artists].filter(Boolean).join(' · ');
    return (
        <ListRow
            title={item.name}
            subtitle={subtitle}
            leading={<Artwork title={item.name} size={44} />}
            end={<BpmPill tempo={item.tempo} />}
            playing={playing}
            paused={paused}
            onPress={() => onPress(item, index)}
            onLongPress={() => onCorrectBpm(item)}
            actions={[{ name: 'correctBpm', label: 'Correct BPM', onPress: () => onCorrectBpm(item) }]}
            accessibilityLabel={[playing && 'Playing', paused && 'Paused', item.name, subtitle, item.tempo ? `${item.tempo} BPM` : 'no BPM'].filter(Boolean).join(', ')}
            accessibilityHint="Plays this track. Hold to correct its BPM."
        />
    );
});
TrackListItem.displayName = 'TrackListItem';
