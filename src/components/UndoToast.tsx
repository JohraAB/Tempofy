import React, { useContext, useState } from 'react';
import { StyleSheet, View } from 'react-native';
import { NowPlayingContext } from '../context/NowPlayingContext';
import { formatClock } from '../helpers/format';
import { spacing } from '../theme';
import { Toast, useJustMoved } from './ui';

export interface UndoToastProps {
    hidden: boolean;
    /** Just before what was playing is brought back. */
    onUndo: () => void;
}

/** The way back after a Play, a Shuffle or a tap on a track that was not meant. It lies over the end of the list, so nothing moves. */
export const UndoToast = ({ hidden, onUndo }: UndoToastProps) => {
    const { replaced, undoPlay } = useContext(NowPlayingContext);
    const [height, setHeight] = useState(0);
    const shown = replaced !== null && !hidden;
    // The second tap of a double tap on the row under it is not an Undo, and
    // an Undo that comes a moment too late is not a tap on that row.
    const justMoved = useJustMoved(shown ? 'there' : 'gone');
    if (!shown) {
        return justMoved ? <View testID="undo-gone" collapsable={false} style={[styles.place, { height }]} /> : null;
    }
    const { track, position, resting } = replaced;
    const message = resting ? 'The rest was stopped'
        : position !== null && position >= 1000 ? `${track.name} stopped at ${formatClock(position)}` : `${track.name} was stopped`;
    const undo = () => {
        onUndo();
        undoPlay();
    };
    return (
        <View
            pointerEvents={justMoved ? 'none' : 'box-none'}
            onLayout={({ nativeEvent }) => setHeight(nativeEvent.layout.height)}
            style={styles.place}
        >
            <Toast message={message} actionLabel="Undo" onAction={undo} />
        </View>
    );
};

const styles = StyleSheet.create({
    place: { bottom: spacing.sm, left: spacing.lg, position: 'absolute', right: spacing.lg },
});
