import React from 'react';
import { Image, StyleProp, ImageStyle } from 'react-native';

// Spotify's own files (developer.spotify.com, design guidelines), made smaller
// and not changed. White, because green is only allowed on black and white.
const FULL = require('../../../assets/spotify-logo.png');
const ICON = require('../../../assets/spotify-icon.png');

/** How wide the full logo is for its height. */
const RATIO = 3432 / 940;

export interface SpotifyLogoProps {
    /** The symbol without the name: only where the full logo has no room. */
    icon?: boolean;
    /** At least 20 (the full logo is 70 wide or more) and 21 for the symbol. */
    height?: number;
    style?: StyleProp<ImageStyle>;
}

/** Says that the songs and playlists beside it come from Spotify. Keep half its height free around it. */
export const SpotifyLogo = ({ icon = false, height = 21, style }: SpotifyLogoProps) => (
    <Image
        testID={icon ? 'spotify-icon' : 'spotify-logo'}
        source={icon ? ICON : FULL}
        accessible
        accessibilityRole="image"
        accessibilityLabel="Spotify"
        resizeMode="contain"
        style={[{ flexShrink: 0, height, width: icon ? height : Math.round(height * RATIO) }, style]}
    />
);
