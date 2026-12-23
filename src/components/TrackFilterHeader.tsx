import React, { useContext, useEffect, useMemo, useRef, useState } from "react";
import { TouchableOpacity, View } from "react-native";
import { Slider, Icon, Text, makeStyles } from '@rneui/themed';
import { TrackObject } from "../helpers/types";
import { clampTempo, tempoBounds } from "../helpers/trackSelection";
import { SettingsContext } from "../context/SettingsContext";
import { Background } from "./Background";
import { getAnalytics, logEvent } from '@react-native-firebase/analytics';

// With no track tempos to go by, the slider runs over this.
const DEFAULT_BOUNDS = { min: 0, max: 100 };

export const TrackFilterHeader: React.FC<{
    data: TrackObject[],
    // The chosen tempo, or null when none is: the slider then rests in the middle.
    value: number | null,
    // The slider is being dragged over this tempo.
    onValueChange: (value: number) => void,
    // This tempo was chosen: the slider was let go, or plus or minus was pressed.
    onSlidingComplete: (value: number) => void,
    onShuffle: () => void,
    onSlideValue?: (value: number | null) => void
}> = ({
    data,
    value,
    onValueChange,
    onSlidingComplete,
    onShuffle,
    onSlideValue
  }) => {
    const { autoSkipMode, setAutoSkipMode, autoSkipTime, setAutoSkipTime } = useContext(SettingsContext);
    const styles = useStyles();
    // The slider runs from the slowest to the fastest track of the playlist.
    const knownBounds = useMemo(() => tempoBounds(data), [data]);
    const bounds = knownBounds ?? DEFAULT_BOUNDS;
    const { min, max } = bounds;
    // Where the thumb is while it is being dragged; null when it is not.
    const [dragValue, setDragValue] = useState<number | null>(null);
    const currentValue = dragValue ?? (value === null ? Math.floor((min + max) / 2) : clampTempo(value, bounds));
    // Hides the floating value bubble a moment after a +/- press (a button has
    // no "sliding complete" event to hide it).
    const hideBubbleTimer = useRef<ReturnType<typeof setTimeout> | null>(null);

    useEffect(() => {
        return () => {
            if(hideBubbleTimer.current) {
                clearTimeout(hideBubbleTimer.current);
            }
        };
    }, []);

    // Plus and minus choose a tempo the same way letting go of the slider
    // does, so the queue follows; they stop at the ends of the slider.
    const incrementValue = (increment: number) => {
        if(knownBounds === null) {
            // No track has a tempo: there is nothing to choose between.
            return;
        }
        const newValue = clampTempo(currentValue + increment, bounds);
        if(newValue === currentValue && value !== null) {
            // Already at the end of the slider.
            return;
        }
        onSlidingComplete(newValue);
        // Show the same floating value bubble dragging shows, so the user sees
        // what they're setting, then hide it shortly after.
        if(onSlideValue) {
            onSlideValue(newValue);
            if(hideBubbleTimer.current) {
                clearTimeout(hideBubbleTimer.current);
            }
            hideBubbleTimer.current = setTimeout(() => onSlideValue(null), 1000);
        }
        logEvent(getAnalytics(),'increment_tempo');
    }

    const toggleAutoSkipMode = () => {
        setAutoSkipMode(autoSkipMode === 2 ? 0 : autoSkipMode+1);
        logEvent(getAnalytics(),'toggle_auto_skip_mode');
    }

    const toggleAutoSkipTime = () => {
        const step = 15000;
        const newValue = autoSkipTime + step
        setAutoSkipTime(newValue > 120000 ? step : newValue);
        logEvent(getAnalytics(),'toggle_auto_skip_time');
    }
    
    return (
        <Background>
        <View style={styles.container}>
            <TouchableOpacity onPress={() => incrementValue(-1)}>
                <Text style={styles.number}>{min} (-)</Text>
            </TouchableOpacity>
            <Slider
                maximumValue={max}
                minimumValue={min}
                onValueChange={newValue => {
                    onValueChange(newValue);
                    setDragValue(newValue);
                    onSlideValue && onSlideValue(newValue);
                }}
                onSlidingStart={() => {
                    if(hideBubbleTimer.current) {
                        clearTimeout(hideBubbleTimer.current);
                    }
                    onSlideValue && onSlideValue(currentValue);
                }}
                onSlidingComplete={newValue => {
                    onSlidingComplete(newValue);
                    setDragValue(null);
                    onSlideValue && onSlideValue(null);
                    logEvent(getAnalytics(),'set_tempo', {value: newValue});
                }}
                orientation="horizontal"
                step={1}
                thumbStyle={{ height: 20, width: 20 }}
                style={{flex: 1}}
                thumbProps={{
                    children: (
                    <Icon
                        name="heartbeat"
                        type="font-awesome"
                        size={20}
                        reverse
                        containerStyle={{ bottom: 20, right: 20 }}
                    />
                    )
                }}
                thumbTouchSize={{ width: 40, height: 40 }}
                trackStyle={{ height: 10, borderRadius: 20 }}
                value={currentValue}
            />
            <TouchableOpacity onPress={() => incrementValue(1)}>
                <Text style={styles.number}>{max} (+)</Text>
            </TouchableOpacity>
        </View>
        <View style={styles.actions}>
            <TouchableOpacity style={styles.button} onPress={() => toggleAutoSkipMode()}>
                <View>
                <Icon size={30} name={autoSkipMode > 0 ? (autoSkipMode === 1 ? 'timer' : 'pause') : 'timer-off'}/>
                <Text>{autoSkipMode > 0 ? (autoSkipMode === 1 ? 'Skip' : 'Pause') : 'Play'}</Text>
                </View>
            </TouchableOpacity>
            <TouchableOpacity style={styles.shuffle} onPress={onShuffle}>
                <Icon name='shuffle-variant' type='material-design'/>
                <Text>Play shuffle</Text>
            </TouchableOpacity>
            <TouchableOpacity style={styles.button} onPress={() => toggleAutoSkipTime()}>
                <View>
                <Text h4>{autoSkipTime/1000}</Text>
                <Text>sec</Text>
                </View>
            </TouchableOpacity>
        </View>
        </Background>
    )
}

const useStyles = makeStyles((theme) => ({
    container: {
        paddingTop: 20,
        paddingBottom: 20,
        flexDirection: 'row'
    },
    number: {
        padding: 14
    },
    actions: {
        flexDirection: 'row',
        flex: 1,
        alignItems: 'center',
        alignSelf: 'center'
    },
    shuffle: {
        flex: 2,
        alignItems: 'center',
        backgroundColor: theme.colors.primary
    },
    button: {
        flex: 1,
        alignItems: 'center',
        padding: 5
    }
}));
  