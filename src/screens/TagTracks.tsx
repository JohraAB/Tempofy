import React, { ComponentRef, memo, useCallback, useContext, useMemo, useRef, useState } from 'react';
import { FlatList, LayoutChangeEvent, Pressable, ScrollView, StyleSheet, View, useWindowDimensions } from 'react-native';
import { getAnalytics, logEvent } from '@react-native-firebase/analytics';
import { BpmPill } from '../components/BpmPill';
import { BottomButton } from '../components/tags/BottomButton';
import { NewTagField } from '../components/tags/NewTagField';
import { SpotifyLogo } from '../components/spotify/SpotifyLogo';
import { TagButton } from '../components/tags/TagButton';
import { NO_TAGS_YET, TagsNotReady } from '../components/tags/TagsNotReady';
import { TrackDetail, spokenTags } from '../components/tags/TrackDetail';
import { AppText, Button, Icon, ScreenContainer, ScreenHeader, useAnnouncement, useLargeText, useLowWindow } from '../components/ui';
import { TagsContext } from '../context/TagsContext';
import { TempoContext } from '../context/TempoContext';
import { artistsOf, countOf } from '../helpers/format';
import { TagInfo } from '../helpers/tags';
import { withSavedTempos } from '../helpers/tempo';
import { TrackObject } from '../helpers/types';
import { useUnusedTags } from '../helpers/useUnusedTags';
import { MAX_CONTENT_WIDTH, MIN_TOUCH_SIZE, colors, radii, spacing } from '../theme';

/** Three lines of tags and half of the next, which shows that there are more. */
const MOST_TAGS_HEIGHT = 182;

/** Puts one tag on many tracks of a playlist: choose it, then tap the tracks. A tap plays nothing here. */
export const TagTracksScreen = ({ route, navigation }: any) => {
    const { parent, tracks: given }: { parent: { name: string }; tracks: TrackObject[] } = route.params;
    const { status, tags, tagsOf, setTag } = useContext(TagsContext);
    const { allTempos } = useContext(TempoContext);
    // The tempos may have come since this screen was opened.
    const tracks = useMemo(() => withSavedTempos(given, allTempos), [given, allTempos]);
    const [chosenId, setChosenId] = useState<string | null>(null);
    const [adding, setAdding] = useState(false);
    // The first one until another is chosen, and again when that one is deleted.
    const chosen: TagInfo | undefined = tags.find(({ id }) => id === chosenId) ?? tags[0];
    const tagId = chosen?.id;
    const close = () => navigation.goBack();

    // Of the very tag: a track with Blues/Jazz has no tick for Blues.
    const counts = useMemo(() => {
        const found = new Map<string, number>();
        tracks.forEach(({ id }) => tagsOf(id).forEach((tag) => {
            found.set(tag.id, (found.get(tag.id) ?? 0) + 1);
        }));
        return found;
    }, [tracks, tagsOf]);

    const takenOff = useUnusedTags(navigation);
    const flip = useCallback((track: TrackObject, on: boolean) => {
        if (tagId === undefined) return;
        setTag(track.id, tagId, on);
        if (!on) takenOff(tagId);
        logEvent(getAnalytics(), 'tag_track');
    }, [tagId, setTag, takenOff]);

    const renderItem = useCallback(({ item }: { item: TrackObject }) => {
        const on = tagsOf(item.id);
        return <TagTrackRow track={item} tags={on} ticked={on.some(({ id }) => id === tagId)} onFlip={flip} />;
    }, [tagsOf, tagId, flip]);

    const largeText = useLargeText();
    const lowWindow = useLowWindow();
    const { height } = useWindowDimensions();
    // The tags stay in reach over the list, so they may not fill the screen: a
    // few lines to scroll in, or one line where even that is too much.
    const oneLine = largeText || lowWindow;

    // A tag that was just made is brought into sight.
    const tagsRef = useRef<ComponentRef<typeof ScrollView>>(null);
    const madeRef = useRef<string | null>(null);
    const onTagLayout = (id: string) => ({ nativeEvent: { layout } }: LayoutChangeEvent) => {
        if (madeRef.current !== id) return;
        madeRef.current = null;
        tagsRef.current?.scrollTo({ x: Math.max(0, layout.x - spacing.lg), y: Math.max(0, layout.y - spacing.lg), animated: false });
    };
    const [made, setMade] = useState('');
    useAnnouncement(made);
    const onAdded = (tag: TagInfo, isNew: boolean) => {
        if (isNew) madeRef.current = tag.id;
        setChosenId(tag.id);
        setAdding(false);
        // The field is gone, and with it what it would say.
        setMade(`${tag.fullName} is chosen.`);
    };

    const header = (
        <ScreenHeader
            title="Tag tracks"
            subtitle={largeText ? undefined : parent.name}
            variant="compact"
            onBack={close}
            backLabel="Back to the tracks"
            actions={tags.length > 0 && <Button title="Edit tags" variant="quiet" size="compact" onPress={() => navigation.navigate('YourTags')} />}
        />
    );

    if (status !== 'ready') {
        return <ScreenContainer scroll={false} padded={false} header={header}><TagsNotReady /></ScreenContainer>;
    }

    const footer = <BottomButton title="Done" onPress={close} />;
    if (!chosen) {
        return (
            <ScreenContainer header={header} footer={footer} clearsKeyboard contentStyle={styles.first}>
                <AppText variant="line" color="textMuted" style={styles.intro}>{`${NO_TAGS_YET} Make your first one, then tap every track that should have it.`}</AppText>
                <NewTagField onAdded={onAdded} />
            </ScreenContainer>
        );
    }

    return (
        <ScreenContainer scroll={false} padded={false} header={header} footer={footer}>
            <View style={styles.panel}>
                <View style={styles.column}>
                    {adding ? (
                        // At the top, clear of the keyboard, and the list under it stays where it is.
                        <View style={[styles.side, styles.field]}><NewTagField onAdded={onAdded} autoFocus /></View>
                    ) : !lowWindow && (
                        <AppText variant="line" color="textMuted" style={[styles.side, styles.intro]}>Choose a tag, then tap every track that should have it.</AppText>
                    )}
                    <ScrollView
                        ref={tagsRef}
                        horizontal={oneLine}
                        keyboardShouldPersistTaps="handled"
                        showsHorizontalScrollIndicator={false}
                        accessibilityRole="radiogroup"
                        accessibilityLabel="Tag to put on"
                        style={[styles.tags, !oneLine && { maxHeight: Math.max(120, Math.min(MOST_TAGS_HEIGHT, height * 0.24)) }]}
                        contentContainerStyle={[styles.side, styles.tagsIn, !oneLine && styles.wrap]}
                    >
                        {tags.map(tag => (
                            <View key={tag.id} onLayout={onTagLayout(tag.id)} style={!oneLine && styles.shrink}>
                                <TagButton tag={tag} selected={tag === chosen} count={counts.get(tag.id) ?? 0} onPress={({ id }) => setChosenId(id)} />
                            </View>
                        ))}
                        <Pressable
                            onPress={() => setAdding(open => !open)}
                            accessibilityRole="button"
                            accessibilityLabel={adding ? 'Make no new tag' : 'New tag'}
                            accessibilityState={{ expanded: adding }}
                            style={({ pressed }) => [styles.newTag, pressed && styles.pressed]}
                        >
                            <Icon name={adding ? 'close' : 'plus'} size={20} />
                            <AppText variant="rowTitle">{adding ? 'Cancel' : 'New tag'}</AppText>
                        </Pressable>
                    </ScrollView>
                </View>
            </View>
            <View style={[styles.column, styles.sum]}>
                <AppText variant="secondary" color="textMuted" accessibilityLiveRegion="polite" style={styles.text}>
                    {`${chosen.fullName} is on ${counts.get(chosen.id) ?? 0} of ${countOf(tracks.length, 'track')}`}
                </AppText>
                <SpotifyLogo />
            </View>
            <FlatList<TrackObject>
                testID="tag-tracks"
                data={tracks}
                keyExtractor={({ id }) => id}
                renderItem={renderItem}
                initialNumToRender={12}
                keyboardShouldPersistTaps="handled"
                contentContainerStyle={styles.column}
            />
        </ScreenContainer>
    );
};

interface TagTrackRowProps {
    track: TrackObject;
    tags: readonly TagInfo[];
    /** It has the chosen tag. */
    ticked: boolean;
    onFlip: (track: TrackObject, on: boolean) => void;
}

/** A track to tick. Drawn again only when its own tags change, or another tag is chosen. */
const TagTrackRow = memo(({ track, tags, ticked, onFlip }: TagTrackRowProps) => {
    const lines = useLargeText() ? 2 : 1;
    const artists = artistsOf(track);
    return (
        <Pressable
            onPress={() => onFlip(track, !ticked)}
            accessibilityRole="checkbox"
            accessibilityState={{ checked: ticked }}
            accessibilityLabel={[track.name, artists, spokenTags(tags), track.tempo ? `${track.tempo} BPM` : 'no BPM'].filter(Boolean).join(', ')}
            style={({ pressed }) => [styles.row, pressed && styles.rowPressed]}
        >
            <View style={[styles.box, ticked && styles.ticked]}>
                {ticked && <Icon name="check" size={20} color="onLight" />}
            </View>
            <View style={styles.text}>
                <AppText variant="rowTitle" numberOfLines={lines}>{track.name}</AppText>
                <TrackDetail tags={tags} artists={artists} />
            </View>
            <BpmPill tempo={track.tempo} />
        </Pressable>
    );
});
TagTrackRow.displayName = 'TagTrackRow';

const styles = StyleSheet.create({
    first: { gap: spacing.lg, paddingHorizontal: spacing.lg, paddingTop: spacing.sm },
    panel: { borderBottomColor: colors.raised, borderBottomWidth: 1, paddingBottom: spacing.md },
    column: { alignSelf: 'center', maxWidth: MAX_CONTENT_WIDTH, width: '100%' },
    side: { paddingHorizontal: spacing.lg },
    intro: { lineHeight: 22, paddingBottom: 10 },
    field: { paddingBottom: spacing.md, paddingTop: spacing.xs },
    // As high as what is in it, and no higher.
    tags: { flexGrow: 0 },
    tagsIn: { gap: spacing.sm },
    wrap: { flexDirection: 'row', flexWrap: 'wrap' },
    shrink: { maxWidth: '100%' },
    newTag: {
        alignItems: 'center',
        borderColor: colors.textSubtle,
        borderRadius: radii.control,
        borderWidth: 1,
        flexDirection: 'row',
        gap: 6,
        minHeight: MIN_TOUCH_SIZE,
        paddingLeft: 10,
        paddingRight: 14,
    },
    pressed: { opacity: 0.6 },
    sum: { alignItems: 'center', columnGap: spacing.md, flexDirection: 'row', minHeight: MIN_TOUCH_SIZE, paddingHorizontal: 20 },
    row: { alignItems: 'center', flexDirection: 'row', gap: spacing.md, minHeight: 60, paddingHorizontal: spacing.lg, paddingVertical: 6 },
    rowPressed: { backgroundColor: colors.raised },
    box: { alignItems: 'center', borderColor: colors.textSubtle, borderRadius: radii.artwork, borderWidth: 2, height: 28, justifyContent: 'center', width: 28 },
    ticked: { backgroundColor: colors.link, borderColor: colors.link },
    text: { flex: 1, minWidth: 0 },
});
