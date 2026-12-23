import React, { useContext, useEffect, useState } from 'react';
import { StyleSheet, View } from 'react-native';
import * as Linking from 'expo-linking';
import { getAnalytics, logEvent } from '@react-native-firebase/analytics';
import { AppContext } from '../context/SpotifyContext';
import { Brand } from '../components/connect/Brand';
import { ConnectView } from '../components/connect/ConnectView';
import { ConnectingView } from '../components/connect/ConnectingView';
import { useSpotifySignIn } from '../components/connect/useSpotifySignIn';
import { AppText, Button, IconButton, ScreenContainer, Spinner } from '../components/ui';
import { spacing } from '../theme';

/** On a bad network it can take a minute to find out who is signed in. The screen is not kept from the user for so long. */
export const STARTING_MS = 5000;

export const WelcomeScreen = ({ navigation }: any) => {
    const { isConnected, restoring, user } = useContext(AppContext);
    const [waited, setWaited] = useState(false);
    useEffect(() => {
        const timer = setTimeout(() => setWaited(true), STARTING_MS);
        return () => clearTimeout(timer);
    }, []);
    const { connecting, connect, openAgain, cancel } = useSpotifySignIn();

    const onTapTempo = () => navigation.navigate('Tempo');

    const onReadMore = () => {
        Linking.openURL('https://www.patreon.com/tempofy').catch(() => {});
        logEvent(getAnalytics(), 'read_more');
    };

    // Signed in last time, or not: that is known in a moment. The connect
    // screen would only flash by for somebody who is.
    if (restoring && !waited) {
        return (
            <ScreenContainer contentStyle={styles.content}>
                <View style={styles.top}>
                    <Brand />
                </View>
                <View style={styles.starting}>
                    <Spinner label="Starting Tempofy" />
                </View>
            </ScreenContainer>
        );
    }

    if (!isConnected) {
        return connecting
            ? <ConnectingView onOpenAgain={openAgain} onCancel={cancel} />
            : <ConnectView onConnect={connect} onTapTempo={onTapTempo} />;
    }

    return (
        <ScreenContainer contentStyle={styles.content}>
            <View style={styles.top}>
                <Brand />
                <IconButton icon="tune-variant" label="Settings" onPress={() => navigation.navigate('Settings')} />
            </View>

            <AppText variant="hero" heading style={styles.title}>
                {user.display_name ? `Welcome, ${user.display_name}` : 'Welcome'}
            </AppText>
            <AppText color="textMuted" style={styles.text}>
                Tempofy is free to use and has been from the start. Our community keeps the lights on. If you
                love Tempofy, please consider joining the cause.
            </AppText>
            <Button title="Read more" variant="quiet" onPress={onReadMore} style={styles.readMore} />

            <View style={styles.spacer} />

            <Button title="Show my playlists" onPress={() => navigation.navigate('Playlist')} />
            <Button title="Tap a tempo" variant="secondary" onPress={onTapTempo} style={styles.second} />
        </ScreenContainer>
    );
};

const styles = StyleSheet.create({
    content: { paddingTop: spacing.xxl },
    top: { alignItems: 'center', flexDirection: 'row' },
    starting: { alignItems: 'center', flexGrow: 1, justifyContent: 'center' },
    title: { marginTop: spacing.xxl },
    text: { marginTop: spacing.md },
    readMore: { alignSelf: 'flex-start', marginTop: spacing.sm, paddingHorizontal: 0 },
    spacer: { flexGrow: 1, minHeight: spacing.xl },
    second: { marginTop: spacing.md },
});
