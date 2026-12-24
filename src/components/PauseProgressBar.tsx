import React, { useContext, useEffect, useState } from 'react';
import { Animated, Easing, StyleProp, StyleSheet, View, ViewStyle } from 'react-native';
import { NowPlayingContext, TimeLeftContext } from '../context/NowPlayingContext';
import { ColorName, colors } from '../theme';

export interface PauseProgressBarProps {
    height?: number;
    /** Instead of pink or blue, on a ground that has that colour itself. */
    color?: ColorName;
    style?: StyleProp<ViewStyle>;
}

/**
 * How much of the running play time (pink) or rest (blue) has passed. The time
 * left is in words beside it, so it says nothing to screen readers.
 */
export const PauseProgressBar = ({ height = 6, color, style }: PauseProgressBarProps) => {
    const {
        isAutoPausing, pauseEndsAt, pauseTotal, countdownEndsAt, countdownTotal, countdownEndsWith,
    } = useContext(NowPlayingContext);
    const { timeLeft } = useContext(TimeLeftContext);
    const [progress] = useState(() => new Animated.Value(0));

    const endsAt = isAutoPausing ? pauseEndsAt : countdownEndsAt;
    const total = isAutoPausing ? pauseTotal : countdownTotal;
    // With the timer off the countdown goes round and leads to nothing.
    const shown = total !== null && total > 0 && (isAutoPausing || (countdownEndsWith !== null && countdownEndsWith !== 'repeat'));
    // What is left while it stands still.
    const standing = shown && endsAt === null ? timeLeft ?? total : null;

    useEffect(() => {
        if (!shown || total === null) {
            progress.setValue(0);
            return;
        }
        if (endsAt === null) {
            progress.setValue(1 - Math.min(1, (standing ?? total) / total));
            return;
        }
        // From where it is now, over the time that is really left: right also
        // when it is first shown halfway.
        const left = Math.max(0, endsAt - Date.now());
        progress.setValue(1 - Math.min(1, left / total));
        const animation = Animated.timing(progress, {
            toValue: 1,
            duration: left,
            easing: Easing.linear,
            // On the UI thread: it moves smoothly whatever is rendered meanwhile.
            useNativeDriver: true,
        });
        animation.start();
        return () => animation.stop();
    }, [progress, shown, endsAt, total, standing]);

    return (
        <View
            accessible={false}
            accessibilityElementsHidden
            importantForAccessibility="no-hide-descendants"
            style={[styles.track, { height, borderRadius: height / 2 }, style]}
        >
            <Animated.View style={[styles.fill, { backgroundColor: colors[color ?? (isAutoPausing ? 'info' : 'primary')], transform: [{ scaleX: progress }] }]} />
        </View>
    );
};

const styles = StyleSheet.create({
    track: { backgroundColor: colors.borderStrong, overflow: 'hidden', width: '100%' },
    fill: { height: '100%', transformOrigin: 'left', width: '100%' },
});
