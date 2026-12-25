import React, { useContext } from 'react';
import { StyleSheet, View } from 'react-native';
import { BottomButton } from '../components/tags/BottomButton';
import { NewTagField } from '../components/tags/NewTagField';
import { TagRows } from '../components/tags/TagRows';
import { NO_TAGS_YET, TagsNotReady } from '../components/tags/TagsNotReady';
import { AppText, Icon, ScreenContainer, ScreenHeader } from '../components/ui';
import { TagsContext } from '../context/TagsContext';
import { spacing } from '../theme';

/** All of the user's tags, to open one or make another. */
export const YourTagsScreen = ({ navigation }: any) => {
    const { status, tags } = useContext(TagsContext);
    const close = () => navigation.goBack();
    const header = <ScreenHeader title="Your tags" variant="compact" onBack={close} />;

    if (status !== 'ready') {
        return <ScreenContainer scroll={false} padded={false} header={header}><TagsNotReady /></ScreenContainer>;
    }
    return (
        <ScreenContainer header={header} footer={<BottomButton title="Done" onPress={close} />} clearsKeyboard contentStyle={styles.content}>
            {tags.length > 0
                ? <TagRows tags={tags} onOpen={({ id }) => navigation.push('ChangeTag', { tagId: id })} />
                : <AppText variant="line" color="textMuted" style={styles.none}>{NO_TAGS_YET}</AppText>}
            <View style={styles.newTag}><NewTagField /></View>
            <View style={styles.about}>
                <Icon name="information-outline" size={20} color="textMuted" />
                <AppText variant="secondary" color="textMuted" style={styles.aboutText}>
                    Your tags are saved online for your Spotify account. They work in all your playlists, and on every phone and tablet where you connect that account. A tag goes away when you take it off its last track, unless your pattern or a setup uses it.
                </AppText>
            </View>
        </ScreenContainer>
    );
};

const styles = StyleSheet.create({
    content: { paddingHorizontal: spacing.lg, paddingTop: spacing.sm },
    none: { lineHeight: 22, marginHorizontal: spacing.xs },
    newTag: { marginTop: spacing.md },
    about: { flexDirection: 'row', gap: 10, marginHorizontal: spacing.xs, marginTop: spacing.lg },
    aboutText: { flex: 1, lineHeight: 20 },
});
