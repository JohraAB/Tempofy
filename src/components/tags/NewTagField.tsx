import React, { useContext, useState } from 'react';
import { StyleSheet, TextInput, View } from 'react-native';
import { getAnalytics, logEvent } from '@react-native-firebase/analytics';
import { TagsContext } from '../../context/TagsContext';
import { MAX_TAG_LENGTH, TagInfo, newTagProblem } from '../../helpers/tags';
import { colors, fonts, radii, spacing } from '../../theme';
import { AppText, Button, useAnnouncement } from '../ui';

export interface NewTagFieldProps {
    /** Makes sub tags of this one. */
    under?: TagInfo;
    /** Says what to do with it, until there is something else to say. */
    hint?: string;
    /** A tag was made, or the one that has the name already was found. What it gives back is said under the field. */
    onAdded?: (tag: TagInfo, isNew: boolean) => string | void;
    autoFocus?: boolean;
}

/** Two names and the slash between them. */
const LONGEST = 2 * MAX_TAG_LENGTH + 1;

/** Makes a tag. What is wrong with a name is said under it. */
export const NewTagField = ({ under, hint = 'Write Blues/Jazz to put Jazz under Blues.', onAdded, autoFocus }: NewTagFieldProps) => {
    const { tags, addTag } = useContext(TagsContext);
    const [text, setText] = useState('');
    const [said, setSaid] = useState<{ text: string; warning: boolean } | null>(null);
    useAnnouncement(said?.text ?? '');
    const label = under ? 'New sub tag' : 'New tag';
    const own = text.trim().replace(/^#+/, '').trim();

    const change = (value: string) => {
        setText(value);
        setSaid(null);
    };

    const add = () => {
        if (own === '') return;
        const name = under ? `${under.name}/${own}` : own;
        const problem = under && own.includes('/') ? 'A slash can’t be used here.' : newTagProblem(name);
        const tag = problem === null ? addTag(name) : null;
        if (!tag) {
            setSaid({ text: problem ?? 'The tag could not be added. Try again.', warning: true });
            return;
        }
        const isNew = !tags.some(({ id }) => id === tag.id);
        // Never what it is called: a tag is the user's own.
        if (isNew) logEvent(getAnalytics(), 'add_tag');
        setText('');
        setSaid({ text: onAdded?.(tag, isNew) || (isNew ? `${tag.fullName} is added.` : `You already have ${tag.fullName}.`), warning: false });
    };

    return (
        <View>
            <View style={styles.line}>
                <TextInput
                    value={text}
                    onChangeText={change}
                    onSubmitEditing={add}
                    placeholder={label}
                    placeholderTextColor={colors.textMuted}
                    accessibilityLabel={label}
                    maxLength={LONGEST}
                    autoFocus={autoFocus}
                    autoCapitalize="sentences"
                    autoCorrect={false}
                    returnKeyType="done"
                    selectionColor={colors.link}
                    style={styles.input}
                />
                <Button
                    title="Add"
                    variant="tonal"
                    size="medium"
                    onPress={add}
                    disabled={own === ''}
                    accessibilityLabel={under ? 'Add the sub tag' : 'Add the tag'}
                    style={styles.add}
                />
            </View>
            <AppText variant="secondary" color={said?.warning ? 'warning' : 'textMuted'} accessibilityLiveRegion="polite" style={styles.under}>
                {said?.text ?? hint}
            </AppText>
        </View>
    );
};

const styles = StyleSheet.create({
    line: { flexDirection: 'row', gap: spacing.sm },
    // No lineHeight: iOS places the text of a one-line field too low with one.
    input: {
        backgroundColor: colors.raised,
        borderColor: colors.textSubtle,
        borderRadius: radii.control,
        borderWidth: 1,
        color: colors.text,
        flex: 1,
        fontFamily: fonts.body,
        fontSize: 16,
        minHeight: 52,
        minWidth: 0,
        paddingHorizontal: spacing.lg,
        paddingVertical: spacing.sm,
    },
    add: { borderRadius: radii.control, paddingHorizontal: 20 },
    under: { lineHeight: 20, marginHorizontal: spacing.xs, marginTop: spacing.sm },
});
