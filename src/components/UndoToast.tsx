import React, { useContext } from 'react';
import { StyleSheet, View } from 'react-native';
import { NowPlayingContext } from '../context/NowPlayingContext';
import { formatClock } from '../helpers/format';
import { spacing } from '../theme';
import { Toast, useJustMoved } from './ui';

/** The way back after a Play, a Shuffle or a tap on a track that was not meant. It lies over the end of the list, so nothing moves. */
export const UndoToast = ({ hidden }: { hidden: boolean }) => {
    const { replaced, undoPlay } = useContext(NowPlayingContext);
    const shown = replaced !== null && !hidden;
    // The second tap of a double tap on the row under it is not an Undo.
    const justCame = useJustMoved(shown ? 'there' : 'gone');
    if (!shown) return null;
    const { track, position, resting } = replaced;
    const message = resting ? 'The rest was stopped' : position ? `${track.name} stopped at ${formatClock(position)}` : `${track.name} was stopped`;
    return (
        <View pointerEvents={justCame ? 'none' : 'box-none'} style={styles.place}>
            <Toast message={message} actionLabel="Undo" onAction={undoPlay} />
        </View>
    );
};

const styles = StyleSheet.create({
    place: { bottom: spacing.sm, left: spacing.lg, position: 'absolute', right: spacing.lg },
});
