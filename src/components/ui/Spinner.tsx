import React, { useEffect, useState } from 'react';
import { Animated, Easing, StyleSheet } from 'react-native';
import { colors } from '../../theme';

export interface SpinnerProps {
    /** What is being waited for, for screen readers. */
    label: string;
    size?: number;
}

/** A turning ring, for a screen that waits. */
export const Spinner = ({ label, size = 56 }: SpinnerProps) => {
    const [turn] = useState(() => new Animated.Value(0));

    useEffect(() => {
        const loop = Animated.loop(
            Animated.timing(turn, { toValue: 1, duration: 1000, easing: Easing.linear, useNativeDriver: true }),
        );
        loop.start();
        return () => loop.stop();
    }, [turn]);

    return (
        <Animated.View
            accessible
            accessibilityRole="progressbar"
            accessibilityLabel={label}
            style={[
                styles.ring,
                {
                    width: size,
                    height: size,
                    borderRadius: size / 2,
                    transform: [{ rotate: turn.interpolate({ inputRange: [0, 1], outputRange: ['0deg', '360deg'] }) }],
                },
            ]}
        />
    );
};

const styles = StyleSheet.create({
    ring: { borderColor: colors.border, borderTopColor: colors.primary, borderWidth: 4 },
});
