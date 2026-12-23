import React, { useContext, useEffect, useState } from 'react';
import { StyleSheet, View } from 'react-native';
import * as Linking from 'expo-linking';
import { getAnalytics, logEvent } from '@react-native-firebase/analytics';
import { AppContext } from '../context/SpotifyContext';
import { BpmCounter } from '../components/BpmCounter';
import { AppText, Artwork, Button, FullScreenModal, Icon, ScreenContainer } from '../components/ui';
import { colors, radii, spacing } from '../theme';

// Shown when the user authenticated successfully but their Spotify account is
// not Premium. Spotify's App Remote only allows on-demand playback for Premium
// accounts, so without this a free user reaches the app and every "play" is a
// silent no-op. This blocks that dead-end with an explanation and a way out.
export const PremiumRequiredScreen = () => {
    const { isConnected, isPremium, user, disconnect } = useContext(AppContext);
    const [counting, setCounting] = useState(false);

    const visible = isConnected && isPremium === false;

    useEffect(() => {
        if (visible) {
            logEvent(getAnalytics(), 'spotify_not_premium', { product: user?.product ?? 'unknown' });
        }
    }, [visible, user?.product]);

    // The account stays on the card while the screen slides away after "Use
    // another account", when the session and its user are already gone.
    const [shownUser, setShownUser] = useState(user);
    if (visible && user !== shownUser) {
        setShownUser(user);
    }

    // Spotify calls the free plan "free" or "open". Anything else is not
    // called free here, because it may not be.
    const free = shownUser.product === 'free' || shownUser.product === 'open';
    const name = shownUser.display_name || 'Your Spotify account';

    const useAnotherAccount = () => {
        setCounting(false);
        disconnect();
    };

    return (
        <FullScreenModal visible={visible} onRequestClose={() => setCounting(false)}>
            {counting ? (
                <BpmCounter onBack={() => setCounting(false)} />
            ) : (
                <ScreenContainer contentStyle={styles.content}>
                    <View style={styles.icon}>
                        <Icon name="lock-outline" size={28} color="link" />
                    </View>
                    <AppText variant="message" heading style={styles.title}>Spotify Premium is needed</AppText>
                    <AppText color="textMuted" style={styles.text}>
                        Spotify only lets apps like Tempofy control playback on Premium accounts.{' '}
                        {free ? 'The account you connected is on the free plan.' : 'The account you connected is not on Premium.'}
                    </AppText>

                    <View style={styles.account}>
                        <Artwork title={name} size={44} radius={radii.full} />
                        <View style={styles.accountText}>
                            <AppText variant="rowTitle">{name}</AppText>
                            <AppText variant="secondary" color="textMuted">{free ? 'Spotify Free' : 'Not Premium'}</AppText>
                        </View>
                    </View>

                    <View style={styles.spacer} />

                    <Button
                        title="See Premium plans"
                        accessibilityHint="Opens Spotify's website"
                        onPress={() => { Linking.openURL('https://www.spotify.com/premium/').catch(() => {}); }}
                    />
                    <Button title="Use another account" variant="secondary" onPress={useAnotherAccount} style={styles.second} />
                    <Button title="BPM counter only, no music" variant="quiet" onPress={() => setCounting(true)} style={styles.third} />
                </ScreenContainer>
            )}
        </FullScreenModal>
    );
};

const styles = StyleSheet.create({
    content: { paddingTop: spacing.xxl },
    icon: {
        alignItems: 'center',
        backgroundColor: colors.raised,
        borderRadius: radii.card,
        height: 56,
        justifyContent: 'center',
        width: 56,
    },
    title: { marginTop: spacing.xl },
    text: { marginTop: spacing.md },
    account: {
        alignItems: 'center',
        backgroundColor: colors.raised,
        borderRadius: radii.card,
        flexDirection: 'row',
        gap: spacing.md,
        marginTop: spacing.xl,
        paddingHorizontal: spacing.lg,
        paddingVertical: 14,
    },
    accountText: { flex: 1 },
    spacer: { flexGrow: 1, minHeight: spacing.xl },
    second: { marginTop: spacing.md },
    third: { marginTop: spacing.xs },
});
