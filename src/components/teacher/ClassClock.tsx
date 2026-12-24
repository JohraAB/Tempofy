import { useContext } from 'react';
import { NowPlayingContext } from '../../context/NowPlayingContext';
import { useClassClock } from '../../helpers/classClock';

/** Shows nothing. A class goes on whether or not the teacher view is open. */
export const ClassClock = () => {
    const { phase } = useContext(NowPlayingContext);
    useClassClock(phase === 'playing' || phase === 'resting');
    return null;
};
