import React from 'react';
import { StyleSheet, View } from 'react-native';
import Constants from 'expo-constants';
import { colors, radii, spacing } from '../../theme';
import { AppText, Button, Icon, IconButton, IconName, ScreenContainer } from '../ui';
import { Brand } from './Brand';

export interface ConnectViewProps {
    onConnect: () => void;
    onTapTempo: () => void;
    /** Shows a close button: the way out when this covers the app. */
    onClose?: () => void;
}

const POINTS: { icon: IconName; text: string }[] = [
    { icon: 'filter-variant', text: "Plays only the tracks at the tempo you pick. It never changes a track's speed." },
    { icon: 'timer-outline', text: 'A timer goes on to the next track by itself, with a rest first if you want one' },
    { icon: 'circle-double', text: 'Tap in the tempo of any track' },
];

/** What Tempofy does and needs, and the way in. */
export const ConnectView = ({ onConnect, onTapTempo, onClose }: ConnectViewProps) => (
    <ScreenContainer contentStyle={styles.content}>
        <View style={styles.top}>
            <Brand />
            {onClose && <IconButton icon="close" label="Not now" onPress={onClose} />}
        </View>

        <AppText variant="hero" heading style={styles.title}>Your playlists, at your tempo</AppText>
        <AppText color="textMuted" style={styles.intro}>
            Tempofy plays your Spotify playlists by BPM, with a timer that skips or rests between tracks.
        </AppText>

        <View style={styles.points}>
            {POINTS.map(({ icon, text }) => (
                <View key={icon} style={styles.point}>
                    <View style={styles.pointIcon}>
                        <Icon name={icon} size={22} color="link" />
                    </View>
                    <AppText variant="line" style={styles.pointText}>{text}</AppText>
                </View>
            ))}
        </View>

        <View style={styles.spacer} />

        <AppText variant="rowTitle" align="center">Needs Spotify Premium.</AppText>
        <Button title="Connect Spotify" onPress={onConnect} style={styles.connect} />
        <AppText variant="secondary" color="textMuted" align="center" style={styles.note}>
            You also need the Spotify app on this phone.
        </AppText>
        <Button title="Tap a tempo without connecting" variant="quiet" onPress={onTapTempo} style={styles.tapTempo} />
        <AppText variant="secondary" color="textMuted" align="center" style={styles.version}>
            Tempofy {Constants.expoConfig?.version ?? ''}
        </AppText>
    </ScreenContainer>
);

const styles = StyleSheet.create({
    content: { paddingTop: spacing.xxl },
    top: { alignItems: 'center', flexDirection: 'row' },
    title: { marginTop: spacing.xxl },
    intro: { marginTop: spacing.md },
    points: { gap: spacing.md, marginTop: spacing.xxl },
    point: { alignItems: 'center', flexDirection: 'row', gap: 14 },
    pointIcon: {
        alignItems: 'center',
        backgroundColor: colors.raised,
        borderRadius: radii.control,
        height: 44,
        justifyContent: 'center',
        width: 44,
    },
    pointText: { flex: 1 },
    spacer: { flexGrow: 1, minHeight: spacing.xl },
    connect: { marginTop: spacing.md },
    note: { marginTop: spacing.md },
    tapTempo: { marginTop: spacing.xs },
    version: { marginTop: spacing.sm },
});
