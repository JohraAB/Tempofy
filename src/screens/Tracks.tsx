import React, { useState, useEffect, useContext, useMemo, useRef } from "react";
import { FlatList, View, StyleSheet } from "react-native";
import { Text } from '@rneui/themed';
import { TrackListItem } from "../components/TrackListItem";
import { AppContext} from '../context/SpotifyContext';
import { TempoContext} from '../context/TempoContext';
import { LoadingScreen } from "../components/Loading";
import { ErrorScreen } from "../components/Error";
import { getPlaylistTracks } from "../helpers/data";
import { filterByTempo, queueAfter, sortByTempo } from "../helpers/trackSelection";
import { TrackFilterHeader } from "../components/TrackFilterHeader";
import { TrackObject } from "../helpers/types";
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
    const { allTempos } = useContext(TempoContext);
    const { selectTrack, playShuffled, chooseTempo, selection } = useContext(NowPlayingContext);
    const { bpmRange } = useContext(SettingsContext);
    const [slideValue, setSlideValue] = useState<number | null>(null);
    const playlistId: string = route.params.parent.id;
    // This playlist as the engine takes it: the queue is built from these
    // tracks, and rebuilt from them when the tempo or the range changes,
    // whether or not this screen is still open.
    const source = useMemo(() => ({ id: playlistId, tracks: items }), [playlistId, items]);
    // The engine's selection this screen last showed. It starts as whatever
    // it is when the playlist opens, so opening a playlist changes neither
    // the list nor the queue that is playing.
    const shownRevisionRef = useRef(selection.revision);

    useEffect(() => {
        navigation.setOptions({ title: route.params.parent.name })
    }, [route, navigation]);

    useEffect(() => {
        const fetchItems = async () => {
            setLoading(true);
            setError(undefined);
            try {
                const result = await getPlaylistTracks(api, allTempos, playlistId);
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

    // The engine built the queue again from this playlist: a tempo chosen
    // here, the tempo stepped on the now-playing screen, the range changed in
    // Settings, or a shuffle. Show the tracks it now plays from.
    useEffect(() => {
        if(shownRevisionRef.current === selection.revision) {
            return;
        }
        shownRevisionRef.current = selection.revision;
        if(selection.sourceId !== playlistId) {
            return;
        }
        setTempo(selection.tempo);
        setFilteredItems(selection.listed);
    }, [selection, playlistId]);

    const handleItemClick = async (item: TrackObject, index: number) => {
        selectTrack(item, source, queueAfter(filteredItems, index), tempo, filteredItems);
        logEvent(getAnalytics(),'click_track');
    }

    const handleTempoClick = async (item: TrackObject, index: number) => {
        navigation.navigate('Tempo', {parent: item});
    }

    // "Play shuffle": shuffle what the chosen tempo gives, play the first
    // track and queue the rest. With nothing to play, the queue is left alone.
    const handleShuffle = () => {
        playShuffled(source, tempo);
        logEvent(getAnalytics(),'shuffle');
    }

    // While the slider is dragged: show what the tempo would give. The queue
    // is not touched until the tempo is chosen.
    const handlePreviewTempo = (value: number) => {
        setFilteredItems(filterByTempo(items, value, bpmRange));
    }

    // A tempo was chosen, with the slider or its plus and minus buttons: the
    // matching tracks, shuffled, become the list and the queue. What is
    // playing keeps playing.
    const handleChooseTempo = (value: number) => {
        if(value === tempo && selection.sourceId === playlistId && selection.tempo === value) {
            // The slider was touched and let go where it was: nothing was
            // chosen, so the queue and its history stay as they are. The list
            // goes back from the preview to what the queue plays from.
            setFilteredItems(selection.listed);
            return;
        }
        chooseTempo(value, source);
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