import React, { useContext } from 'react';
import { getAnalytics, logEvent } from '@react-native-firebase/analytics';
import { NowPlayingContext } from '../../context/NowPlayingContext';
import { IconButton } from '../ui';
import { NowPlayingStatus } from './useNowPlayingView';

export interface PlayPauseButtonProps {
    status: NowPlayingStatus;
    size: number;
    iconSize: number;
}

/** Play, pause, and a spinner while a track is on its way. */
export const PlayPauseButton = ({ status, size, iconSize }: PlayPauseButtonProps) => {
    const { togglePlayPause } = useContext(NowPlayingContext);
    const playing = status === 'playing';
    const label = status === 'starting' ? 'Starting the track' : playing ? 'Pause' : status === 'failed' ? 'Try again' : 'Play';
    return (
        <IconButton
            icon={playing ? 'pause' : 'play'}
            label={label}
            variant="solid"
            size={size}
            iconSize={iconSize}
            loading={status === 'starting'}
            onPress={() => {
                togglePlayPause();
                logEvent(getAnalytics(), 'toggle_play_pause');
            }}
        />
    );
};
