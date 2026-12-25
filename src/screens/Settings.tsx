import React, { useContext, useState } from 'react';
import { Alert, Platform, Pressable, StyleSheet, Switch, View } from 'react-native';
import Constants from 'expo-constants';
import * as Linking from 'expo-linking';
import { getAnalytics, logEvent } from '@react-native-firebase/analytics';
import { useNowPlayingView } from '../components/player/useNowPlayingView';
import {
    AppText, Artwork, Button, Card, Icon, ScreenContainer, ScreenHeader, SectionHeading, SegmentOption, SegmentedControl, Stepper, useFits, useLargeText,
} from '../components/ui';
import { NowPlayingContext } from '../context/NowPlayingContext';
import { SettingsContext } from '../context/SettingsContext';
import { AppContext } from '../context/SpotifyContext';
import { SHORTEST_MS } from '../context/useReconnecting';
import { formatRests, formatSeconds } from '../helpers/format';
import { SIGNAL_MODES, giveSignal, usableSignal } from '../helpers/signal';
import { SignalMode } from '../helpers/types';
import { spotifyFader } from '../spotify/fader';
import { canHearRemote } from '../helpers/remoteKeys';
import { colors, radii, spacing } from '../theme';

/** Intro and outro, in seconds. */
const SKIP = { min: 0, max: 60, step: 5 } as const;
/** The width of the tempo window, in BPM. */
const RANGE = { min: 1, max: 20 } as const;

const SOFT_TRANSITIONS = 'Turns the music down before the timer changes it, and up again after.';

const SIGNALS: readonly SegmentOption<SignalMode>[] = [
    { value: 'off', label: 'Off' },
    { value: 'sound', label: 'Sound' },
    { value: 'vibration', label: 'Vibration' },
    { value: 'both', label: 'Both' },
];

const SIGNAL_TEXT: Record<SignalMode, string> = {
    off: 'Tells you 5\u00a0s before the timer stops, starts or changes the music.',
    sound: 'Two short tones, 5\u00a0s before the timer stops, starts or changes the music. Heard in silent mode too, like the music.',
    vibration: 'The phone vibrates twice, 5\u00a0s before the timer stops, starts or changes the music.',
    both: 'Two short tones, and the phone vibrates twice, 5\u00a0s before the timer stops, starts or changes the music. The tones are heard in silent mode too, like the music.',
};

const seconds = (value: number) => formatSeconds(value * 1000);

export const SettingScreen = ({ navigation }: any) => {
    const {
        introSkipTime, setIntroSkipTime, outroSkipTime, setOutroSkipTime, restPattern, bpmRange, setBpmRange,
        softTransitions, setSoftTransitions,
    } = useContext(SettingsContext);

    return (
        <ScreenContainer
            header={<ScreenHeader title="Settings" variant="compact" onBack={() => navigation.goBack()} />}
            contentStyle={styles.content}
        >
            <SectionHeading title="Playback" style={styles.heading} />
            <Card style={styles.card}>
                <Stepper
                    label="Skip intro"
                    description={introSkipTime > 0
                        ? `Starts each track ${formatSeconds(introSkipTime)} in. From the top when you pick it yourself, or when it follows by itself with the timer off.`
                        : 'Starts each track from the beginning.'}
                    value={introSkipTime / 1000}
                    {...SKIP}
                    unit="seconds"
                    format={seconds}
                    onChange={value => setIntroSkipTime(value * 1000)}
                    style={styles.row}
                />
                <Stepper
                    label="Skip outro"
                    description={outroSkipTime > 0
                        ? `Moves on ${formatSeconds(outroSkipTime)} before a track ends, when the timer is on.`
                        : 'The end of a track is not skipped.'}
                    value={outroSkipTime / 1000}
                    {...SKIP}
                    unit="seconds"
                    format={seconds}
                    onChange={value => setOutroSkipTime(value * 1000)}
                    style={[styles.row, styles.divided]}
                />
                <Stepper
                    label="Tempo range"
                    description={`Tracks up to ${bpmRange} BPM above the tempo you pick are included. A dance has a range of its own.`}
                    value={bpmRange}
                    {...RANGE}
                    unit="BPM"
                    format={value => `${value} BPM`}
                    onChange={setBpmRange}
                    style={[styles.row, styles.divided]}
                />
                <Pressable
                    onPress={() => navigation.push('RestPattern')}
                    accessibilityRole="button"
                    accessibilityLabel={`Rest pattern, ${formatRests(restPattern)}`}
                    accessibilityHint="Opens the rests, to change them"
                    style={({ pressed }) => [styles.link, styles.divided, pressed && styles.pressed]}
                >
                    <View style={styles.linkText}>
                        <AppText variant="rowTitle">Rest pattern</AppText>
                        <AppText variant="secondary" color="textMuted">How long the music rests with Auto-rest.</AppText>
                    </View>
                    <AppText variant="numeral">{formatRests(restPattern)}</AppText>
                    <Icon name="chevron-right" size={20} />
                </Pressable>
                {spotifyFader && (
                    <View style={[styles.link, styles.divided]}>
                        <View accessible={false} importantForAccessibility="no-hide-descendants" accessibilityElementsHidden style={styles.linkText}>
                            <AppText variant="rowTitle">Soft transitions</AppText>
                            <AppText variant="secondary" color="textMuted">{SOFT_TRANSITIONS}</AppText>
                        </View>
                        <Switch
                            value={softTransitions}
                            onValueChange={setSoftTransitions}
                            accessibilityLabel="Soft transitions"
                            accessibilityHint={SOFT_TRANSITIONS}
                            trackColor={{ false: colors.borderStrong, true: colors.primary }}
                            thumbColor={colors.onPrimary}
                            ios_backgroundColor={colors.borderStrong}
                        />
                    </View>
                )}
                {canHearRemote && (
                    <Pressable
                        onPress={() => navigation.push('Remote')}
                        accessibilityRole="button"
                        accessibilityLabel="Remote control"
                        accessibilityHint="Opens what the buttons of a remote do, to change it"
                        style={({ pressed }) => [styles.link, styles.divided, pressed && styles.pressed]}
                    >
                        <View style={styles.linkText}>
                            <AppText variant="rowTitle">Remote control</AppText>
                            <AppText variant="secondary" color="textMuted">Play faster or slower tracks from the floor.</AppText>
                        </View>
                        <Icon name="chevron-right" size={20} />
                    </Pressable>
                )}
            </Card>

            {SIGNAL_MODES.length > 1 && <SignalCard />}

            <SectionHeading title="Spotify" style={styles.heading} />
            <SpotifyAccount />

            <SectionHeading title="About" style={styles.heading} />
            <Card style={styles.card}>
                <Pressable
                    onPress={() => {
                        Linking.openURL('https://www.patreon.com/tempofy').catch(() => {});
                        logEvent(getAnalytics(), 'read_more');
                    }}
                    accessibilityRole="link"
                    accessibilityLabel="Support Tempofy on Patreon"
                    style={({ pressed }) => [styles.line, pressed && styles.pressed]}
                >
                    <AppText variant="rowTitle" style={styles.linkText}>Support Tempofy on Patreon</AppText>
                    <Icon name="chevron-right" size={20} />
                </Pressable>
                <View accessible style={[styles.line, styles.divided]}>
                    <AppText variant="rowTitle" style={styles.linkText}>Version</AppText>
                    <AppText variant="line" color="textMuted">{Constants.expoConfig?.version ?? '–'}</AppText>
                </View>
            </Card>
        </ScreenContainer>
    );
};

const SignalCard = () => {
    const { signalMode: chosen, setSignalMode } = useContext(SettingsContext);
    const signalMode = usableSignal(chosen);
    const largeText = useLargeText();
    // Four words on one line, the longest of them on a quarter of it.
    const oneLine = useFits(296, 72);
    const options = SIGNALS.filter(({ value }) => SIGNAL_MODES.includes(value));

    return (
        <>
            <SectionHeading title="Signal before a change" style={styles.heading} />
            <Card style={styles.signal}>
                <SegmentedControl label="Signal before a change" options={options} value={signalMode} onChange={setSignalMode} onCard stacked={!oneLine || largeText} />
                {/* Under the choices, which stay where they are when it gets longer. */}
                <AppText variant="secondary" color="textMuted">{SIGNAL_TEXT[signalMode]}</AppText>
                {signalMode !== 'off' && (
                    <Button title="Try it now" icon="bell-ring-outline" variant="tonal" size="compact" onPress={() => { giveSignal(signalMode); }} />
                )}
            </Card>
        </>
    );
};

const SpotifyAccount = () => {
    const { isConnected, remoteConnected, isPremium, user, authenticate, authenticating, disconnect } = useContext(AppContext);
    const { reconnect } = useContext(NowPlayingContext);
    const [reconnecting, setReconnecting] = useState(false);

    // The mini-player offers it then, and plays the track again too.
    const connectionLost = useNowPlayingView().status === 'disconnected';

    const onReconnect = async () => {
        setReconnecting(true);
        // Long enough to be seen, also when it fails at once.
        await Promise.all([reconnect(), new Promise(resolve => setTimeout(resolve, SHORTEST_MS))]);
        setReconnecting(false);
    };

    const onDisconnect = () => {
        Alert.alert(
            'Disconnect Spotify?',
            'You will need to connect again to keep using Tempofy. Music that is playing goes on in the Spotify app.',
            [
                { text: 'Cancel', style: 'cancel' },
                { text: 'Disconnect', style: 'destructive', onPress: () => { disconnect(); } },
            ],
        );
    };

    if (!isConnected) {
        return (
            <Card style={styles.account}>
                <AppText variant="line" color="textMuted">Not connected. Tempofy plays through Spotify Premium.</AppText>
                <Button title="Connect Spotify" size="medium" loading={authenticating} onPress={() => { authenticate(); }} />
            </Card>
        );
    }

    const name = user.display_name || 'Your Spotify account';
    const plan = isPremium === undefined ? '' : isPremium ? ' · Premium' : ' · Not Premium';
    return (
        <Card style={styles.card}>
            <View style={styles.person}>
                <Artwork title={name} size={40} radius={radii.full} />
                <View accessible style={styles.linkText}>
                    <AppText variant="rowTitle">{name}</AppText>
                    {/* The Spotify app closes the connection by itself after a while without music. */}
                    <AppText variant="secondary" color="textMuted">
                        {remoteConnected ? `Connected${plan}` : `Signed in${plan}. The Spotify app is asleep.`}
                    </AppText>
                </View>
                {!remoteConnected && !connectionLost && (
                    <Button
                        title="Reconnect"
                        variant="tonal"
                        size="compact"
                        accessibilityHint={Platform.OS === 'ios'
                            ? 'Wakes the Spotify app. It may open for a moment.'
                            : 'Wakes the Spotify app. The music starts.'}
                        loading={reconnecting}
                        onPress={onReconnect}
                    />
                )}
            </View>
            <Pressable
                onPress={onDisconnect}
                accessibilityRole="button"
                accessibilityLabel="Disconnect Spotify"
                style={({ pressed }) => [styles.line, styles.divided, pressed && styles.pressed]}
            >
                <AppText variant="rowTitle" color="warning">Disconnect</AppText>
            </Pressable>
        </Card>
    );
};

const styles = StyleSheet.create({
    content: { paddingBottom: spacing.xl, paddingHorizontal: spacing.lg },
    heading: { marginTop: spacing.sm, paddingBottom: 6, paddingHorizontal: spacing.xs },
    card: { paddingVertical: 0 },
    account: { gap: spacing.md, paddingVertical: spacing.lg },
    signal: { gap: spacing.md, paddingVertical: spacing.lg },
    row: { minHeight: 76, paddingVertical: 10 },
    divided: { borderTopColor: colors.border, borderTopWidth: 1 },
    link: { alignItems: 'center', columnGap: spacing.sm, flexDirection: 'row', flexWrap: 'wrap', minHeight: 76, paddingVertical: 10 },
    linkText: { flexBasis: 120, flexGrow: 1, flexShrink: 1 },
    line: { alignItems: 'center', columnGap: spacing.sm, flexDirection: 'row', minHeight: 52, paddingVertical: spacing.sm },
    person: { alignContent: 'center', alignItems: 'center', columnGap: spacing.md, flexDirection: 'row', flexWrap: 'wrap', minHeight: 68, paddingVertical: spacing.sm, rowGap: spacing.sm },
    pressed: { opacity: 0.6 },
});
