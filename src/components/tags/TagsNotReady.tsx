import React, { useContext } from 'react';
import { StyleSheet, View } from 'react-native';
import { TagsContext } from '../../context/TagsContext';
import { spacing } from '../../theme';
import { AppText, Button, Message, Spinner } from '../ui';

const FAILED = "Couldn't read your tags";
const SAFE = 'Nothing has been deleted.';

/** For the screens on which there is no tag yet, above the field for the first one. */
export const NO_TAGS_YET = 'No tags yet. A tag is your own word for a track, such as Easy, Blues or Warm-up.';

/** In place of the tags while they are read, or when they could not be. Nothing once they are there. */
export const TagsNotReady = ({ inline = false }: { /** Between other things, instead of a whole screen. */ inline?: boolean }) => {
    const { status, reload } = useContext(TagsContext);
    if (status === 'ready') return null;
    if (status === 'loading') {
        return inline
            ? <AppText variant="line" color="textMuted" style={styles.text}>Loading your tags</AppText>
            : <View style={styles.wait}><Spinner label="Loading your tags" /></View>;
    }
    if (!inline) return <Message icon="alert-outline" warning title={FAILED} text={SAFE} action="Try again" onAction={reload} />;
    return (
        <View>
            <AppText variant="line" color="warning" accessibilityLiveRegion="polite" style={styles.text}>{`${FAILED}. ${SAFE}`}</AppText>
            <Button title="Try again" variant="tonal" size="small" onPress={reload} style={styles.action} />
        </View>
    );
};

const styles = StyleSheet.create({
    wait: { alignItems: 'center', flex: 1, justifyContent: 'center', paddingBottom: 80 },
    text: { lineHeight: 22, marginHorizontal: spacing.xs },
    action: { alignSelf: 'flex-start', marginTop: spacing.sm },
});
