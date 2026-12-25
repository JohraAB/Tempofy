import React from 'react';
import { Pressable, StyleSheet, View, useWindowDimensions } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { TagName } from '../pattern/TagName';
import { SpotifyLogo } from '../spotify/SpotifyLogo';
import { AppText, Icon, IconName, useAnnouncement } from '../ui';
import { cutTag } from '../../helpers/patternTexts';
import { listOf } from '../../helpers/tagTexts';
import { colors, fonts, spacing } from '../../theme';

export interface TempoAnnouncementProps {
    icon: IconName;
    headline: string;
    /** The tempo, or the tempos of a pattern. */
    tempos: readonly number[];
    /** The tag of each of them, by its place. */
    tags?: readonly (string | null)[];
    /** Under one tempo: how far it goes. */
    unit?: string;
    /** What the steps without a tempo play: they stay as they are. */
    still?: readonly string[];
    /** From when it counts, or what happens instead. */
    when: string;
    /** The track that comes next, once it is known. */
    next?: { tempo: number | null; tag?: string | null; title: string };
    warning?: boolean;
    onDismiss: () => void;
}

/** Of a tag that stays as it is, in characters. */
const LONGEST_TAG = 18;

/** "Blues, Swing and Waltz as before". */
const asBefore = (names: readonly string[]): string => `${listOf(names)} as before`;

/** The width of a digit as a part of its height, in Space Grotesk Bold. */
const DIGIT = 0.65;

/**
 * The tempo that was just chosen with the remote, as large as the screen
 * allows, for somebody who stands several metres away. It lies over every
 * screen. A tap takes it away and does nothing else: nobody can see what is
 * under it.
 */
export const TempoAnnouncement = ({ icon, headline, tempos, tags = [], unit, still = [], when, next, warning = false, onDismiss }: TempoAnnouncementProps) => {
    const window = useWindowDimensions();
    // On Android this reaches under the status bar and a notch at the side.
    const insets = useSafeAreaInsets();
    const width = window.width - insets.left - insets.right;
    const height = window.height - insets.top;
    const beside = width > height;
    const side = beside ? spacing.xxl : spacing.xl;
    // With a tag each tempo has a line of its own, for the two to be read together.
    const tagged = tags.some(tag => tag !== null);
    const lines = tagged ? tempos.map(String) : tempos.length === 0 ? [] : tempos.length > 3
        ? [tempos.slice(0, 3).join(' '), tempos.slice(3).join(' ')]
        : tempos.length > 1 && !beside ? tempos.map(String) : [tempos.join(' ')];
    const digits = Math.max(3, ...lines.map(line => line.length)) + (tagged ? 2.2 : 0);
    const room = beside ? width * 0.45 : width - 2 * side;
    const number = Math.floor(Math.min(room / (digits * DIGIT), (height * (beside ? 0.55 : 0.32)) / Math.max(1, lines.length)));
    const longestTag = Math.max(1, ...tags.map(tag => tag?.length ?? 0));
    // As large as the longest one can be, and never too small to be read from a few metres: it is cut then.
    const tagSize = Math.floor(Math.max(24, Math.min(number * 0.45, (room - number * 2.3) / (longestTag * 0.6))));
    // What stands around the number follows the screen, not the number.
    // Upright it leaves room for a headline and a title of two lines each.
    const heading = Math.floor(beside ? Math.min(width * 0.07, height * 0.13, 92) : Math.min(width * 0.135, height * 0.065));
    const small = Math.max(24, Math.floor(heading * 0.58));

    // The height Space Grotesk asks for: with less, iOS cuts the digits off.
    const text = (family: string, fontSize: number) => ({ fontFamily: family, fontSize, lineHeight: Math.ceil(fontSize * 1.28) });
    const nextText = next && `Next: ${next.tempo === null ? 'no BPM yet' : `${next.tempo} BPM`}${next.tag ? `, ${next.tag}` : ''}`;
    const spokenTempos = tagged ? tempos.map((tempo, index) => [`${tempo} BPM`, tags[index]].filter(Boolean).join(' ')).join(', ') : `${tempos.join(', ')} ${unit ?? 'BPM'}`;
    const spoken = [headline, ...(tempos.length > 0 ? [spokenTempos] : []), ...(still.length > 0 ? [asBefore(still)] : []), when].join('. ');
    useAnnouncement(spoken);

    const title = (
        <View style={styles.title}>
            <Icon name={icon} size={heading} color={warning ? 'warning' : 'text'} />
            <AppText maxFontSizeMultiplier={1} color={warning ? 'warning' : 'text'} style={[text(fonts.headingBold, heading), styles.shrink]}>{headline}</AppText>
        </View>
    );
    return (
        <Pressable
            accessible
            accessibilityRole="button"
            accessibilityLabel={nextText ? `${spoken}. ${nextText}, ${next.title}` : spoken}
            accessibilityHint="Closes this"
            accessibilityLiveRegion="polite"
            accessibilityViewIsModal
            focusable={false}
            onPress={onDismiss}
            style={[StyleSheet.absoluteFill, styles.fill, beside ? styles.row : styles.column, {
                paddingLeft: insets.left + side,
                paddingRight: insets.right + side,
                paddingTop: insets.top,
            }]}
        >
            {!beside && title}
            {lines.length > 0 && <View style={beside && styles.numbers}>
                {lines.map((line, index) => (
                    <View key={index} style={styles.tempo}>
                        <AppText maxFontSizeMultiplier={1} color="link" style={text(fonts.headingBold, number)}>{line}</AppText>
                        {tagged && tags[index] && <TagName name={tags[index]} scales={false} textStyle={text(fonts.headingBold, tagSize)} style={{ marginLeft: number * 0.22 }} />}
                    </View>
                ))}
                {unit !== undefined && <AppText maxFontSizeMultiplier={1} color="link" style={text(fonts.headingBold, heading)}>{unit}</AppText>}
                {still.length > 0 && <AppText maxFontSizeMultiplier={1} color="textMuted" numberOfLines={2} style={text(fonts.headingBold, Math.max(24, Math.round(heading * 0.8)))}>{asBefore(still.map(name => cutTag(name, LONGEST_TAG)))}</AppText>}
            </View>}
            <View style={[beside && styles.shrink, { gap: small / 2 }]}>
                {beside && title}
                <AppText maxFontSizeMultiplier={1} style={text(fonts.bodySemibold, small)}>{when}</AppText>
                {next && (
                    <View>
                        <AppText maxFontSizeMultiplier={1} color="textMuted" style={text(fonts.bodyMedium, small)}>{nextText}</AppText>
                        <View style={styles.next}>
                            <AppText maxFontSizeMultiplier={1} color="textMuted" numberOfLines={beside && height < 480 ? 1 : 2} style={[text(fonts.bodyMedium, small), styles.shrink]}>{next.title}</AppText>
                            <SpotifyLogo icon height={small} />
                        </View>
                    </View>
                )}
            </View>
        </Pressable>
    );
};

const styles = StyleSheet.create({
    fill: { backgroundColor: colors.ground },
    column: { justifyContent: 'center', gap: spacing.xl },
    row: { alignItems: 'center', flexDirection: 'row', gap: spacing.xxl },
    // No more than its half, however long a tag is.
    numbers: { maxWidth: '55%' },
    tempo: { alignItems: 'center', flexDirection: 'row' },
    title: { alignItems: 'center', flexDirection: 'row', gap: spacing.md },
    next: { alignItems: 'center', columnGap: spacing.md, flexDirection: 'row' },
    shrink: { flexShrink: 1 },
});
