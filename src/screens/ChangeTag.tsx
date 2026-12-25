import React, { useContext, useState } from 'react';
import { Alert, Pressable, StyleSheet, View } from 'react-native';
import { getAnalytics, logEvent } from '@react-native-firebase/analytics';
import { BottomButton } from '../components/tags/BottomButton';
import { NewTagField } from '../components/tags/NewTagField';
import { TagRows } from '../components/tags/TagRows';
import { TagsNotReady } from '../components/tags/TagsNotReady';
import { AppText, Card, Icon, ScreenContainer, ScreenHeader, SectionHeading, TextField, useAnnouncement } from '../components/ui';
import { SettingsContext } from '../context/SettingsContext';
import { SetupsContext } from '../context/SetupsContext';
import { TagsContext } from '../context/TagsContext';
import { stepsUsing } from '../engine/patterns';
import { setupsUsing } from '../helpers/setups';
import { MAX_TAG_LENGTH, NO_TAGS, TagInfo, renameProblem } from '../helpers/tags';
import { deleteText, stepsText } from '../helpers/tagTexts';
import { useKeptDraft } from '../helpers/useKeptDraft';
import { colors, spacing } from '../theme';

/** Another name for a tag, its sub tags, where it is used, or away with it. A new name is kept when the screen closes. */
export const ChangeTagScreen = ({ route, navigation }: any) => {
    const { tagId }: { tagId: string } = route.params;
    const { status, tagOf } = useContext(TagsContext);
    // It is still on screen for a moment after it was deleted.
    const found = tagOf(tagId);
    const [last, setLast] = useState(found);
    if (found && found !== last) {
        setLast(found);
    }
    const tag = found ?? last;
    if (status !== 'ready' || !tag) {
        return (
            <ScreenContainer scroll={false} padded={false} header={<ScreenHeader title="Change a tag" variant="compact" onBack={() => navigation.goBack()} />}>
                {status === 'ready' ? <AppText variant="line" color="textMuted" style={styles.gone}>This tag is deleted.</AppText> : <TagsNotReady />}
            </ScreenContainer>
        );
    }
    return <Editor key={tagId} tag={tag} navigation={navigation} />;
};

const Editor = ({ tag, navigation }: { tag: TagInfo; navigation: any }) => {
    const { tags, tagOf, subTagsOf, goesWith, renameTag, deleteTag } = useContext(TagsContext);
    const { patternSteps } = useContext(SettingsContext);
    const { setups: allSetups, status: setupsStatus } = useContext(SetupsContext);
    const [draft, setDraft] = useKeptDraft<{ name: string }>(tag, ({ name }) => { renameTag(tag.id, name); }, navigation);
    const close = () => navigation.goBack();

    const subTags = subTagsOf(tag.id);
    const parent = tag.parent === null ? undefined : tagOf(tag.parent);
    const going = goesWith(tag.id);
    const ids = going.tags.map(({ id }) => id);
    const steps = stepsUsing(patternSteps, ids);
    const setups = setupsUsing(allSetups, ids).map(({ name }) => name);

    // A name that can't be used is not kept, and this says so in time.
    const saved = { ...NO_TAGS, tags: tags.map(({ id, name, parent: above }) => ({ id, name, ...(above !== null && { parent: above }) })) };
    const problem = draft.name === tag.name ? null
        : draft.name.trim() === '' ? `Without a name it stays ${tag.name}.`
            : renameProblem(saved, tag.id, draft.name);
    const warning = problem !== null && draft.name.trim() !== '' ? `${problem} It stays ${tag.name}.` : problem;
    useAnnouncement(warning ?? '');

    const onDelete = () => {
        Alert.alert(`Delete “${tag.fullName}”?`, deleteText(subTags, { trackCount: going.trackCount, steps, setups }), [
            { text: 'Keep it', style: 'cancel' },
            {
                text: 'Delete',
                style: 'destructive',
                onPress: () => {
                    deleteTag(tag.id);
                    logEvent(getAnalytics(), 'delete_tag');
                    close();
                },
            },
        ]);
    };

    const uses = [
        { label: 'Tracks', value: going.trackCount === 0 ? 'None' : String(going.trackCount) },
        { label: 'Pattern now', value: stepsText(steps) || 'Not in it' },
        { label: 'Setups', value: setupsStatus === 'failed' ? "Couldn't be read" : setups.join(', ') || 'None' },
    ];

    return (
        <ScreenContainer
            header={<ScreenHeader title="Change a tag" variant="compact" onBack={close} />}
            footer={<BottomButton title="Done" onPress={close} />}
            clearsKeyboard
            contentStyle={styles.content}
        >
            <TextField label="Name" value={draft.name} onChangeText={name => setDraft({ name })} maxLength={MAX_TAG_LENGTH} />
            <AppText variant="secondary" color={warning ? 'warning' : 'textMuted'} accessibilityLiveRegion="polite" style={styles.note}>
                {warning ?? [
                    parent && `It stands under ${parent.name}, as ${tag.fullName}.`,
                    'A new name shows everywhere: on the tracks, in the pattern and in your setups.',
                    subTags.length > 0 && 'Its sub tags follow.',
                ].filter(Boolean).join(' ')}
            </AppText>

            {tag.depth === 0 && (
                <>
                    <SectionHeading title="Sub tags" style={styles.heading} />
                    {subTags.length > 0 && (
                        // Not navigate: that would show the other tag in this very screen, and Back would skip this one.
                        <View style={styles.subTags}><TagRows tags={subTags} onOpen={({ id }) => navigation.push('ChangeTag', { tagId: id })} /></View>
                    )}
                    <NewTagField
                        under={tag}
                        hint={`A step with ${tag.name} plays its sub tags too. A step with ${subTags[0]?.fullName ?? `${tag.name}/Jazz`} plays only that.`}
                    />
                </>
            )}

            <SectionHeading title="Where it is used" style={styles.heading} />
            <Card style={styles.uses}>
                {uses.map(({ label, value }, index) => (
                    <View key={label} accessible style={[styles.use, index > 0 && styles.divided]}>
                        <AppText variant="rowTitle">{label}</AppText>
                        <AppText variant="line" color="textMuted" align="right" style={styles.value}>{value}</AppText>
                    </View>
                ))}
            </Card>

            <Pressable
                onPress={onDelete}
                accessibilityRole="button"
                accessibilityLabel="Delete this tag"
                style={({ pressed }) => [styles.delete, pressed && styles.pressed]}
            >
                <Icon name="trash-can-outline" color="warning" />
                <AppText variant="rowTitle" color="warning" style={styles.deleteText}>Delete this tag</AppText>
            </Pressable>
        </ScreenContainer>
    );
};

const styles = StyleSheet.create({
    content: { paddingHorizontal: spacing.lg, paddingTop: spacing.sm },
    gone: { padding: spacing.xl, textAlign: 'center' },
    note: { lineHeight: 20, marginHorizontal: spacing.xs, marginTop: spacing.sm },
    heading: { marginTop: spacing.sm, paddingBottom: spacing.sm, paddingHorizontal: spacing.xs, paddingTop: spacing.md },
    subTags: { marginBottom: spacing.md },
    uses: { paddingVertical: 0 },
    // The value goes under its name when they do not fit beside each other.
    use: { alignContent: 'center', alignItems: 'center', columnGap: spacing.md, flexDirection: 'row', flexWrap: 'wrap', minHeight: 52, paddingVertical: spacing.sm },
    divided: { borderTopColor: colors.border, borderTopWidth: 1 },
    value: { flexGrow: 1, flexShrink: 1 },
    delete: {
        alignItems: 'center',
        backgroundColor: colors.raised,
        borderRadius: 16,
        flexDirection: 'row',
        gap: spacing.md,
        marginTop: spacing.lg,
        minHeight: 56,
        paddingHorizontal: spacing.lg,
        paddingVertical: spacing.sm,
    },
    deleteText: { flexShrink: 1 },
    pressed: { opacity: 0.6 },
});
