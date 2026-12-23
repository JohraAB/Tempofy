import React, { useEffect, useRef, useState } from 'react';
import { LayoutChangeEvent, PanResponder, StyleProp, StyleSheet, View, ViewStyle } from 'react-native';
import { MIN_TOUCH_SIZE, colors, radii } from '../../theme';

export interface SliderProps {
    /** What is being set, for screen readers. */
    label: string;
    value: number;
    min: number;
    max: number;
    /** How far one swipe of a screen reader moves it. */
    step?: number;
    /** The value in words, for screen readers. */
    valueText?: string;
    /** The thumb is being dragged over this whole number. */
    onSlide: (value: number) => void;
    /** The thumb was let go, or a screen reader moved it. */
    onSlideEnd: (value: number) => void;
    /** Nothing is chosen yet: the thumb only shows where it would start. */
    muted?: boolean;
    style?: StyleProp<ViewStyle>;
}

const THUMB = 28;

/**
 * A slider that is moved by its thumb only: a touch on the track while the
 * page is scrolled changes nothing.
 */
export const Slider = ({ label, value, min, max, step = 1, valueText, onSlide, onSlideEnd, muted = false, style }: SliderProps) => {
    const [width, setWidth] = useState(0);
    const shown = Math.min(max, Math.max(min, value));
    const fraction = max > min ? (shown - min) / (max - min) : 0;

    // What the gesture reads: its handlers are made once.
    const latestRef = useRef({ shown, min, max, width, onSlide, onSlideEnd });
    useEffect(() => {
        latestRef.current = { shown, min, max, width, onSlide, onSlideEnd };
    });

    // The ref is read by the gesture, never while rendering.
    // eslint-disable-next-line react-hooks/refs
    const [responder] = useState(() => {
        let from = 0;
        let moved = false;
        const valueAt = (dx: number) => {
            const { min: low, max: high, width: length } = latestRef.current;
            return length > 0 ? Math.round(Math.min(high, Math.max(low, from + (dx / length) * (high - low)))) : from;
        };
        const end = (dx: number) => {
            if (moved) latestRef.current.onSlideEnd(valueAt(dx));
        };
        return PanResponder.create({
            onStartShouldSetPanResponder: () => true,
            onPanResponderTerminationRequest: () => false,
            onPanResponderGrant: () => {
                from = latestRef.current.shown;
                moved = false;
            },
            onPanResponderMove: (_event, { dx }) => {
                if (!moved && Math.abs(dx) < 2) return;
                moved = true;
                latestRef.current.onSlide(valueAt(dx));
            },
            onPanResponderRelease: (_event, { dx }) => end(dx),
            onPanResponderTerminate: (_event, { dx }) => end(dx),
        });
    });

    const nudge = (delta: number) => {
        const next = Math.min(max, Math.max(min, shown + delta));
        if (next !== shown || muted) onSlideEnd(next);
    };

    return (
        <View
            accessible
            accessibilityRole="adjustable"
            accessibilityLabel={label}
            accessibilityValue={{ min, max, now: shown, text: valueText }}
            accessibilityActions={[{ name: 'increment' }, { name: 'decrement' }]}
            onAccessibilityAction={({ nativeEvent }) => {
                if (nativeEvent.actionName === 'increment') nudge(step);
                if (nativeEvent.actionName === 'decrement') nudge(-step);
            }}
            style={[styles.slider, style]}
        >
            <View style={styles.track} />
            {!muted && <View style={[styles.fill, { width: `${fraction * 100}%` }]} />}
            {/* The thumb's middle runs from one end of this to the other. */}
            <View style={styles.rail} onLayout={(event: LayoutChangeEvent) => setWidth(event.nativeEvent.layout.width)}>
                <View {...responder.panHandlers} testID="slider-thumb" style={[styles.touch, { left: `${fraction * 100}%` }]}>
                    <View style={[styles.thumb, muted && styles.mutedThumb]} />
                </View>
            </View>
        </View>
    );
};

const styles = StyleSheet.create({
    slider: { height: MIN_TOUCH_SIZE, justifyContent: 'center' },
    track: { backgroundColor: colors.borderStrong, borderRadius: 2, height: 4 },
    fill: { backgroundColor: colors.primary, borderRadius: 2, height: 4, position: 'absolute' },
    rail: { bottom: 0, left: THUMB / 2, position: 'absolute', right: THUMB / 2, top: 0 },
    touch: {
        alignItems: 'center',
        height: MIN_TOUCH_SIZE,
        justifyContent: 'center',
        marginLeft: -MIN_TOUCH_SIZE / 2,
        position: 'absolute',
        width: MIN_TOUCH_SIZE,
    },
    thumb: { backgroundColor: colors.text, borderRadius: radii.full, height: THUMB, width: THUMB },
    mutedThumb: { backgroundColor: colors.textSubtle },
});
