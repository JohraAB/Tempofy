import React, { useContext, useState } from 'react';
import { Alert, StyleSheet, View } from 'react-native';
import { SetupSettings } from '../components/SetupSettings';
import { AppText, Button, ScreenContainer, ScreenHeader, TextField } from '../components/ui';
import { SetupsContext } from '../context/SetupsContext';
import { MAX_NAME_LENGTH, Setup, sameSettings, setupNamed } from '../helpers/setups';
import { useKeptDraft } from '../helpers/useKeptDraft';
import { useSettingsNow, useTempoOf } from '../helpers/useSettingsNow';
import { MAX_CONTENT_WIDTH, spacing } from '../theme';

/** Another name or other settings for a saved setup, or away with it. Changes are kept when the screen closes. */
export const ChangeSetupScreen = ({ route, navigation }: any) => {
    const { parent, id }: { parent: { id: string }; id: string } = route.params;
    const { setups, updateSetup, deleteSetup } = useContext(SetupsContext);
    const now = useSettingsNow(useTempoOf(parent.id));
    // It is still on screen for a moment after it was deleted.
    const found = setups.find(setup => setup.id === id);
    const [last, setLast] = useState(found);
    if (found && found !== last) {
        setLast(found);
    }
    const setup = found ?? last;
    if (!setup) return null;
    return (
        <Editor
            setup={setup}
            others={setups.filter(other => other.id !== id)}
            now={now}
            keep={({ name, tempo, timer }) => updateSetup(id, name, { tempo, timer })}
            remove={() => deleteSetup(id)}
            navigation={navigation}
        />
    );
};

interface EditorProps {
    setup: Setup;
    others: Setup[];
    now: ReturnType<typeof useSettingsNow>;
    keep: (setup: Setup) => void;
    remove: () => void;
    navigation: any;
}

const Editor = ({ setup, others, now, keep, remove, navigation }: EditorProps) => {
    const [draft, setDraft] = useKeptDraft(setup, keep, navigation);
    const replaced = !sameSettings(draft, setup);
    const close = () => navigation.goBack();

    const onDelete = () => {
        Alert.alert(`Delete ${setup.name}?`, 'The setup is removed from this phone. The music and the current settings stay as they are.', [
            { text: 'Cancel', style: 'cancel' },
            {
                text: 'Delete',
                style: 'destructive',
                onPress: () => {
                    remove();
                    close();
                },
            },
        ]);
    };

    return (
        <ScreenContainer
            header={<ScreenHeader title="Change a setup" variant="compact" onBack={close} backLabel="Back to the setups" />}
            footer={(
                <View style={styles.footer}>
                    <Button title="Done" onPress={close} />
                </View>
            )}
            contentStyle={styles.content}
        >
            <TextField label="Name" value={draft.name} onChangeText={name => setDraft({ ...draft, name })} maxLength={MAX_NAME_LENGTH} />
            {draft.name.trim() === '' && (
                <AppText variant="secondary" color="textMuted" style={styles.note}>{`Without a name it stays ${setup.name}.`}</AppText>
            )}
            {setupNamed(others, draft.name) && (
                <AppText variant="secondary" color="textMuted" style={styles.note}>Another setup has this name too.</AppText>
            )}
            {/* Above the list, which gets longer or shorter: a second press takes the first one back. */}
            <Button
                title={replaced ? 'Put the saved settings back' : 'Use the current settings instead'}
                variant="tonal"
                size="medium"
                disabled={!replaced && sameSettings(now, setup)}
                onPress={() => setDraft({ ...draft, tempo: (replaced ? setup : now).tempo, timer: (replaced ? setup : now).timer })}
                style={styles.action}
            />
            {!replaced && sameSettings(now, setup) && (
                <AppText variant="secondary" color="textMuted" align="center" style={styles.note}>These are the current settings.</AppText>
            )}
            <SetupSettings settings={draft} />
            <Button title="Delete this setup" variant="secondary" size="medium" onPress={onDelete} style={styles.action} />
        </ScreenContainer>
    );
};

const styles = StyleSheet.create({
    content: { paddingHorizontal: spacing.lg, paddingTop: spacing.sm },
    note: { lineHeight: 20, marginHorizontal: spacing.xs, marginTop: spacing.sm },
    action: { marginTop: spacing.lg },
    footer: {
        alignSelf: 'center',
        maxWidth: MAX_CONTENT_WIDTH,
        paddingBottom: spacing.sm,
        paddingHorizontal: spacing.lg,
        paddingTop: spacing.sm,
        width: '100%',
    },
});
