import React, { useState } from 'react';
import { Image, StyleSheet, View } from 'react-native';
import { artworkColors, fonts, radii } from '../../theme';
import { AppText } from './AppText';

export interface ArtworkProps {
    /** The name of what it pictures: its first letter fills in for a missing picture. */
    title: string;
    uri?: string;
    size?: number;
    radius?: number;
}

/** The first letter or digit of a name, whatever script or emoji it starts with. */
const initialOf = (title: string): string => {
    const characters = Array.from(title.trim());
    const letter = characters.find(character => /[\p{L}\p{N}]/u.test(character)) ?? characters[0] ?? '';
    return letter.toLocaleUpperCase();
};

/** The same name always gets the same colour. */
const colorOf = (title: string): string => {
    let hash = 0;
    for (const character of title) {
        hash = (hash * 31 + (character.codePointAt(0) ?? 0)) % 1_000_003;
    }
    return artworkColors[hash % artworkColors.length];
};

/** A cover. Without a picture, or when it fails to load, a coloured tile with a letter. */
export const Artwork = ({ title, uri, size = 48, radius = radii.cover }: ArtworkProps) => {
    const [failedUri, setFailedUri] = useState<string | undefined>(undefined);
    const box = { width: size, height: size, borderRadius: radius };
    const showImage = uri !== undefined && uri !== failedUri;
    return (
        <View
            accessible={false}
            accessibilityElementsHidden
            importantForAccessibility="no-hide-descendants"
            style={[styles.tile, box, { backgroundColor: colorOf(title) }]}
        >
            {showImage ? (
                <Image testID="artwork-image" source={{ uri }} resizeMode="contain" style={box} onError={() => setFailedUri(uri)} />
            ) : (
                <AppText
                    allowFontScaling={false}
                    style={{ fontFamily: fonts.headingBold, fontSize: size * 0.375, lineHeight: size * 0.5 }}
                >
                    {initialOf(title)}
                </AppText>
            )}
        </View>
    );
};

const styles = StyleSheet.create({
    tile: { alignItems: 'center', flexShrink: 0, justifyContent: 'center', overflow: 'hidden' },
});
