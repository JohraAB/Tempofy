import React from 'react';
import { StyleSheet, View, useWindowDimensions } from 'react-native';
import { TagInfo } from '../../helpers/tags';
import { colors, fonts, spacing } from '../../theme';
import { AppText, useLargeText } from '../ui';

/** More would leave no room for the artist. The others are counted. */
const MOST_CHIPS = 2;

// About how wide things are at normal text size, in points. What is not the
// text of a row, a step, a chip without its name, and a letter.
const AROUND = 152;
const STEP = 62;
const CHIP = 20;
const LETTER = 7;

/** Two names that can be read, or else one of them: two that are cut say nothing. */
const useChipCount = (tags: readonly TagInfo[], hasStep: boolean): number => {
    const { width, fontScale } = useWindowDimensions();
    const first = tags.slice(0, MOST_CHIPS);
    const needed = first.reduce((sum, { fullName }) => sum + CHIP + LETTER * fullName.length, hasStep ? STEP : 0);
    return first.length < 2 || needed * fontScale <= width - AROUND ? first.length : 1;
};

export interface TrackDetailProps {
    /** The step of the pattern the track is played for, from 0. */
    step?: number | null;
    tags: readonly TagInfo[];
    artists: string;
}

/** The second line of a track's row: its step, its tags and who made it. */
export const TrackDetail = ({ step, tags, artists }: TrackDetailProps) => {
    const largeText = useLargeText();
    const hasStep = typeof step === 'number';
    const fitting = useChipCount(tags, hasStep);
    // Large text goes on on more lines.
    const count = largeText ? Math.min(MOST_CHIPS, tags.length) : fitting;
    const artist = artists !== '' && (
        <AppText variant="secondary" color="textMuted" numberOfLines={largeText ? 2 : 1} style={styles.artist}>{artists}</AppText>
    );
    if (!hasStep && tags.length === 0) return artist || null;
    const marks = (
        <>
            {hasStep && <AppText variant="label" color="textMuted" style={styles.fixed}>{`Step ${step + 1} ·`}</AppText>}
            {tags.slice(0, count).map(tag => <TagChip key={tag.id} tag={tag} />)}
            {tags.length > count && <AppText variant="label" style={styles.fixed}>{`+${tags.length - count}`}</AppText>}
        </>
    );
    if (largeText) {
        return (
            <>
                <View style={[styles.line, styles.wrap]}>{marks}</View>
                {artist}
            </>
        );
    }
    return <View style={styles.line}>{marks}{artist}</View>;
};

/** A tag with its full name. What stands before the slash is cut first, so that the sub tag can be read. */
const TagChip = ({ tag: { fullName, name, depth } }: { tag: TagInfo }) => (
    <View testID="tag-chip" style={styles.chip}>
        {depth === 1 && (
            <AppText variant="secondary" numberOfLines={1} style={[styles.name, styles.above]}>{fullName.slice(0, -name.length - 1)}</AppText>
        )}
        <AppText variant="secondary" numberOfLines={1} style={styles.name}>{depth === 1 ? `/${name}` : name}</AppText>
    </View>
);

/** The tags of a track for screen readers, all of them. Empty without tags. */
export const spokenTags = (tags: readonly TagInfo[]): string => (
    tags.length === 0 ? '' : `tagged ${tags.map(({ fullName }) => fullName).join(', ')}`
);

// Of what is too wide, the one with the most to give is made narrower until
// nothing is left of it, and only then the others.
const FIRST = 1000;

const styles = StyleSheet.create({
    line: { alignItems: 'center', flexDirection: 'row', gap: 6, marginTop: 1 },
    wrap: { flexWrap: 'wrap' },
    fixed: { flexShrink: 0 },
    artist: { flexShrink: FIRST },
    chip: {
        borderColor: colors.link,
        borderRadius: 6,
        borderWidth: 1,
        flexDirection: 'row',
        flexShrink: 1,
        maxWidth: '100%',
        overflow: 'hidden',
        paddingHorizontal: spacing.xs + 2,
    },
    name: { flexShrink: 1, fontFamily: fonts.bodyMedium },
    // Room for the dots that say something is cut.
    above: { flexShrink: FIRST, minWidth: 14 },
});
