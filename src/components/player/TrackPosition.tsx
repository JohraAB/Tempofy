import React, { useContext, useEffect, useState } from 'react';
import { StyleSheet, View } from 'react-native';
import { NowPlayingContext } from '../../context/NowPlayingContext';
import { formatClock } from '../../helpers/format';
import { colors } from '../../theme';
import { AppText } from '../ui';

export interface TrackPositionProps {
    duration: number | undefined;
    /** The music stands still for good: a paler bar. */
    stopped?: boolean;
    /** The track has not started yet: only where it is going to. */
    waiting?: boolean;
}

/** How far the track has come. */
export const TrackPosition = ({ duration, stopped = false, waiting = false }: TrackPositionProps) => {
    const { getPosition } = useContext(NowPlayingContext);
    // Asked for again every second, and on every render.
    const [, setTick] = useState(0);
    useEffect(() => {
        const timer = setInterval(() => setTick(tick => tick + 1), 1000);
        return () => clearInterval(timer);
    }, []);

    const position = getPosition() ?? 0;
    const known = duration !== undefined && duration > 0;
    const at = known ? Math.min(position, duration) : position;
    const spoken = known ? `${formatClock(at)} of ${formatClock(duration)}` : formatClock(at);
    return (
        <View accessible accessibilityLabel={waiting ? `Starts at ${formatClock(at)}` : spoken}>
            <View style={styles.track}>
                <View style={[styles.fill, stopped && styles.stopped, { width: `${known && !waiting ? (at / duration) * 100 : 0}%` }]} />
            </View>
            <View style={styles.times}>
                <AppText variant="secondary" color="textMuted">{waiting ? `Starts at ${formatClock(at)}` : formatClock(at)}</AppText>
                {known && <AppText variant="secondary" color="textMuted">{formatClock(duration)}</AppText>}
            </View>
        </View>
    );
};

const styles = StyleSheet.create({
    track: { backgroundColor: colors.borderStrong, borderRadius: 2, height: 4, overflow: 'hidden' },
    fill: { backgroundColor: colors.text, height: 4 },
    stopped: { backgroundColor: colors.textSubtle },
    times: { flexDirection: 'row', justifyContent: 'space-between', marginTop: 2 },
});
