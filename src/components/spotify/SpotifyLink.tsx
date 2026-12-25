import React, { useEffect, useState } from 'react';
import { AppState, Pressable, StyleProp, StyleSheet, ViewStyle } from 'react-native';
import { getAnalytics, logEvent } from '@react-native-firebase/analytics';
import { SpotifyPlace, isSpotifyInstalled, openInSpotify, openSpotifyStore } from '../../helpers/spotifyLinks';
import { MIN_TOUCH_SIZE, spacing } from '../../theme';
import { AppText } from '../ui';
import { SpotifyLogo } from './SpotifyLogo';

/** Asked again when the user comes back, perhaps from the store. */
const useSpotifyInstalled = (): boolean => {
    const [installed, setInstalled] = useState(true);
    useEffect(() => {
        let mounted = true;
        const ask = () => { isSpotifyInstalled().then((there) => { if (mounted) setInstalled(there); }); };
        ask();
        const sub = AppState.addEventListener('change', (state) => { if (state === 'active') ask(); });
        return () => {
            mounted = false;
            sub.remove();
        };
    }, []);
    return installed;
};

export interface SpotifyLinkProps {
    place: SpotifyPlace;
    /** What opens, for screen readers: "this track". */
    what?: string;
    /** stacked: the logo above the words. words: without the logo, where that is already. */
    variant?: 'stacked' | 'words';
    style?: StyleProp<ViewStyle>;
}

/** The way to the song or the playlist in the Spotify app. The words are Spotify's. */
export const SpotifyLink = ({ place, what, variant = 'stacked', style }: SpotifyLinkProps) => {
    const installed = useSpotifyInstalled();
    const words = installed ? 'OPEN SPOTIFY' : 'GET SPOTIFY FREE';
    const stacked = variant === 'stacked';
    return (
        <Pressable
            onPress={() => {
                logEvent(getAnalytics(), 'open_spotify');
                if (installed) openInSpotify(place); else openSpotifyStore();
            }}
            accessibilityRole="link"
            accessibilityLabel={installed ? 'Open Spotify' : 'Get Spotify free'}
            accessibilityHint={installed ? (what && `Shows ${what} in the Spotify app`) : 'Opens the store'}
            hitSlop={stacked ? 0 : { bottom: 13, left: 12, right: 12, top: 13 }}
            style={({ pressed }) => [stacked && styles.stacked, pressed && styles.pressed, style]}
        >
            {stacked && <SpotifyLogo />}
            <AppText variant="label" maxFontSizeMultiplier={1.4} style={styles.words}>{words}</AppText>
        </Pressable>
    );
};

const styles = StyleSheet.create({
    stacked: { alignItems: 'center', gap: 10, justifyContent: 'center', minHeight: MIN_TOUCH_SIZE, paddingVertical: spacing.xs },
    words: { textDecorationLine: 'underline' },
    pressed: { opacity: 0.6 },
});
