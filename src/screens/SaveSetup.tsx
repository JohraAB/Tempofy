import React, { useContext, useState } from 'react';
import { StyleSheet } from 'react-native';
import { getAnalytics, logEvent } from '@react-native-firebase/analytics';
import { SetupSettings } from '../components/SetupSettings';
import { AppText, Button, ScreenContainer, ScreenHeader, TextField } from '../components/ui';
import { SetupsContext } from '../context/SetupsContext';
import { MAX_NAME_LENGTH, setupNamed } from '../helpers/setups';
import { useSettingsNow, useTempoOf } from '../helpers/useSettingsNow';
import { spacing } from '../theme';

/** Saves the settings of now under a name. */
export const SaveSetupScreen = ({ route, navigation }: any) => {
    const { parent }: { parent: { id: string } } = route.params;
    const { setups, saveSetup } = useContext(SetupsContext);
    const now = useSettingsNow(useTempoOf(parent.id));
    const [name, setName] = useState('');
    const isEmpty = name.trim() === '';
    const old = isEmpty ? undefined : setupNamed(setups, name);

    const save = () => {
        if (isEmpty) return;
        saveSetup(name, now, parent.id);
        logEvent(getAnalytics(), 'save_setup');
        navigation.goBack();
    };

    return (
        <ScreenContainer
            header={<ScreenHeader title="Save a setup" variant="compact" onBack={() => navigation.goBack()} backLabel="Back to the setups" />}
            contentStyle={styles.content}
        >
            <TextField
                label="Name"
                value={name}
                onChangeText={setName}
                // The return key would do more than close the keyboard when it replaces one.
                onSubmitEditing={old ? undefined : save}
                placeholder="For example Children 17:00"
                maxLength={MAX_NAME_LENGTH}
                autoFocus
            />
            {/* Above the list and not at the bottom, where the keyboard is. */}
            <Button title={old ? 'Replace it' : 'Save'} onPress={save} disabled={isEmpty} style={styles.save} />
            <AppText variant="secondary" color="textMuted" accessibilityLiveRegion="polite" style={styles.note}>
                {old ? `You have a setup called ${old.name}. It gets these settings.` : 'Works with every playlist. Kept on this phone only.'}
            </AppText>
            <SetupSettings settings={now} />
        </ScreenContainer>
    );
};

const styles = StyleSheet.create({
    content: { paddingHorizontal: spacing.lg, paddingTop: spacing.sm },
    save: { marginTop: spacing.md },
    note: { lineHeight: 20, marginHorizontal: spacing.xs, marginTop: spacing.md },
});
