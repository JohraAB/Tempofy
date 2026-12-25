import React, { useContext } from 'react';
import { Platform, StyleSheet, View } from 'react-native';
import { BottomButton } from '../components/tags/BottomButton';
import { NewTagField } from '../components/tags/NewTagField';
import { TagRows } from '../components/tags/TagRows';
import { NO_TAGS_YET, TagsNotReady } from '../components/tags/TagsNotReady';
import { AppText, Icon, ScreenContainer, ScreenHeader } from '../components/ui';
import { TagsContext } from '../context/TagsContext';
import { spacing } from '../theme';

/** Android's own backup takes the app's storage along when the user has it on. iOS leaves it out of its backup. */
const howLongTheyLast = () => (Platform.OS === 'android'
    ? 'They can come along to a new phone if this phone is backed up to Google. Without a backup, they are gone if you delete Tempofy.'
    : 'They do not come along to another phone, and are gone if you delete Tempofy.');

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
                    Your tags are kept on this phone, for your Spotify account. They work in all your playlists. {howLongTheyLast()}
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
