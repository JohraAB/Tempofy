import React from 'react';
import { StyleSheet, View } from 'react-native';
import { spacing } from '../../theme';
import { AppText, Button, ScreenContainer, Spinner } from '../ui';
import { Brand } from './Brand';

export interface ConnectingViewProps {
    /** Starts the sign-in once more. Left out where that is not possible. */
    onOpenAgain?: () => void;
    onCancel: () => void;
}

/** While Spotify's sign-in is open. */
export const ConnectingView = ({ onOpenAgain, onCancel }: ConnectingViewProps) => (
    <ScreenContainer contentStyle={styles.content}>
        <View style={styles.top}>
            <Brand />
        </View>

        <View style={styles.middle}>
            <Spinner label="Waiting" />
            <AppText variant="stateTitle" heading align="center" style={styles.title}>Waiting for Spotify</AppText>
            <AppText color="textMuted" align="center" style={styles.text}>
                Approve the connection in the Spotify app, then come back here.
            </AppText>
        </View>

        {onOpenAgain && <Button title="Open Spotify again" onPress={onOpenAgain} />}
        <Button title="Cancel" variant="secondary" onPress={onCancel} style={styles.cancel} />
        {onOpenAgain && (
            <AppText variant="secondary" color="textMuted" align="center" style={styles.note}>
                Nothing happening? Cancel and connect again.
            </AppText>
        )}
    </ScreenContainer>
);

const styles = StyleSheet.create({
    content: { paddingTop: spacing.xxl },
    top: { flexDirection: 'row' },
    middle: { alignItems: 'center', flexGrow: 1, justifyContent: 'center', paddingVertical: spacing.xl },
    title: { marginTop: spacing.xl },
    text: { marginTop: spacing.sm },
    cancel: { marginTop: spacing.md },
    note: { marginTop: spacing.md },
});
