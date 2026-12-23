import React, { useState, useEffect, useContext, useRef, useCallback } from "react";
import { FlatList, View, StyleSheet } from "react-native";
import { Text } from '@rneui/themed';
import { TrackListItem } from "../components/TrackListItem";
import { AppContext} from '../context/SpotifyContext';
import { TempoContext} from '../context/TempoContext';
import { LoadingScreen } from "../components/Loading";
import { ErrorScreen } from "../components/Error";
import { getPlaylistTracks } from "../helpers/data";
import { buildTrackSelection, filterByTempo, queueAfter, sortByTempo } from "../helpers/trackSelection";
import { TrackFilterHeader } from "../components/TrackFilterHeader";
import { TrackObject } from "../helpers/types";
import { QueueContext } from "../context/QueueContext";
import { NowPlayingContext } from "../context/NowPlayingContext";
import { SettingsContext } from "../context/SettingsContext";
import { getAnalytics, logEvent } from '@react-native-firebase/analytics';

export const TrackScreen = ({ route, navigation }: any) => {
    const { api } = useContext(AppContext);
    const [loading, setLoading] = useState(false);
    const [error, setError] = useState<string | undefined>(undefined);
    // Every track of the playlist, slowest first.
    const [items, setItems] = useState<TrackObject[]>([]);
    // The tracks on screen: `items` narrowed to the tempo, in playing order.
    const [filteredItems, setFilteredItems] = useState<TrackObject[]>([]);
    // The tempo chosen on this screen. None when the playlist opens, so it
    // opens with all its tracks whatever was chosen in the last one.
    const [tempo, setTempo] = useState<number | null>(null);
    const { allTempos, selectedTempo, setSelectedTempo } = useContext(TempoContext);
    const { setQueue, } = useContext(QueueContext);
    const { userSelectedTrack } = useContext(NowPlayingContext);
    const { bpmRange } = useContext(SettingsContext);
    const [slideValue, setSlideValue] = useState<number | null>(null);
    // The shared tempo and the range this screen last acted on. They start as
    // whatever they are when the playlist opens, so opening a playlist changes
    // neither the list nor the queue that is playing.
    const appliedRef = useRef({ tempo: selectedTempo, range: bpmRange });

    useEffect(() => {
        navigation.setOptions({ title: route.params.parent.name })
    }, [route, navigation]);

    useEffect(() => {
        const fetchItems = async () => {
            setLoading(true);
            setError(undefined);
            try {
                const result = await getPlaylistTracks(api, allTempos, route.params.parent.id);
                const sortedItems = sortByTempo(result);
                setItems(sortedItems);
                setFilteredItems(sortedItems);
            } catch (err: any) {
                setError(err.message);
            }
            setLoading(false);
        };
        fetchItems();
        // Once, when the playlist opens. Not again when the tempo data changes:
        // that happens whenever anyone saves a tempo, and would reload the
        // list under the user.
        // eslint-disable-next-line react-hooks/exhaustive-deps
    }, []);

    // Narrows the list to a tempo, shuffles it, and makes it the queue. What
    // is playing keeps playing; the tracks after it now come from this list.
    const applySelection = useCallback((value: number) => {
        const selection = buildTrackSelection({ tracks: items, tempo: value, range: bpmRange, shuffle: true });
        setTempo(value);
        setFilteredItems(selection.filtered);
        // A tempo no track has shows an empty list, but must not stop the
        // music: the queue is kept until there is something to replace it with.
        if(selection.queue.length > 0) {
            setQueue(selection.queue);
        }
    }, [items, bpmRange, setQueue]);

    // The tempo was stepped on the now-playing screen, or the range was
    // changed in Settings, while this playlist is open: narrow the list again
    // and rebuild the queue, from the full list of tracks.
    useEffect(() => {
        const applied = appliedRef.current;
        if(applied.tempo === selectedTempo && applied.range === bpmRange) {
            return;
        }
        if(items.length === 0) {
            // Still loading: the change is applied once the tracks are here.
            return;
        }
        appliedRef.current = { tempo: selectedTempo, range: bpmRange };
        // A new shared tempo becomes this screen's tempo. A new range applies
        // to the tempo already chosen here; with none chosen every track is
        // listed and there is nothing to narrow.
        const nextTempo = applied.tempo !== selectedTempo ? selectedTempo : tempo;
        if(nextTempo === null) {
            return;
        }
        applySelection(nextTempo);
    }, [selectedTempo, bpmRange, tempo, items, applySelection]);

    const handleItemClick = async (item: TrackObject, index: number) => {
        userSelectedTrack(item);
        setQueue(queueAfter(filteredItems, index));
        logEvent(getAnalytics(),'click_track');
    }

    const handleTempoClick = async (item: TrackObject, index: number) => {
        navigation.navigate('Tempo', {parent: item});
    }

    // "Play shuffle": shuffle what the chosen tempo gives, play the first
    // track and queue the rest. With nothing to play, the queue is left alone.
    const handleShuffle = () => {
        const selection = buildTrackSelection({ tracks: items, tempo, range: bpmRange, shuffle: true });
        setFilteredItems(selection.filtered);
        const [firstItem, ...rest] = selection.queue;
        if(firstItem) {
            userSelectedTrack(firstItem);
            setQueue(rest);
        }
        logEvent(getAnalytics(),'shuffle');
    }

    // While the slider is dragged: show what the tempo would give. The queue
    // is not touched until the tempo is chosen.
    const handlePreviewTempo = (value: number) => {
        setFilteredItems(filterByTempo(items, value, bpmRange));
    }

    // A tempo was chosen, with the slider or its plus and minus buttons.
    const handleChooseTempo = (value: number) => {
        if(value === tempo && appliedRef.current.range === bpmRange) {
            // The slider was touched and let go where it was: nothing was
            // chosen, so the queue and its history stay as they are.
            return;
        }
        appliedRef.current = { tempo: value, range: bpmRange };
        applySelection(value);
        setSelectedTempo(value);
    }

    if(loading) {
        return <LoadingScreen />
    }

    if(error) {
        return <ErrorScreen message={error} />
    }

    return (
        <View style={styles.container}>
            <FlatList
                ListHeaderComponent={
                    <TrackFilterHeader
                        data={items}
                        value={tempo}
                        onValueChange={handlePreviewTempo}
                        onSlidingComplete={handleChooseTempo}
                        onShuffle={handleShuffle}
                        onSlideValue={setSlideValue}
                    />
                }
                keyExtractor={(item: TrackObject) => item.id}
                data={filteredItems}
                renderItem={({ item, index, separators }) => <TrackListItem
                    onPress={() => handleItemClick(item, index)}
                    onPressTempo={() => handleTempoClick(item, index)}
                    item={item}
                />}
            />
            {slideValue !== null && (
                <View style={styles.bubble} pointerEvents="none">
                    <Text style={styles.bubbleValue}>{Math.round(slideValue)}</Text>
                    <Text style={styles.bubbleUnit}>BPM</Text>
                </View>
            )}
        </View>
    )
}

const styles = StyleSheet.create({
    container: {
        flex: 1
    },
    bubble: {
        position: 'absolute',
        top: '50%',
        alignSelf: 'center',
        transform: [{ translateY: -70 }],
        backgroundColor: 'rgba(0, 0, 0, 0.85)',
        borderRadius: 16,
        paddingVertical: 24,
        paddingHorizontal: 40,
        alignItems: 'center'
    },
    bubbleValue: {
        fontSize: 64,
        fontWeight: 'bold'
    },
    bubbleUnit: {
        fontSize: 18,
        opacity: 0.7
    }
});