import React, { useContext } from 'react';
import { Pressable, StyleSheet, View } from 'react-native';
import { TagsContext } from '../../context/TagsContext';
import { TagInfo } from '../../helpers/tags';
import { tagCountText } from '../../helpers/tagTexts';
import { colors, spacing } from '../../theme';
import { AppText, Card, Icon } from '../ui';

export interface TagRowsProps {
    tags: readonly TagInfo[];
    onOpen: (tag: TagInfo) => void;
}

/** Tags to open, each sub tag under its tag, with how many tracks have them. */
export const TagRows = ({ tags, onOpen }: TagRowsProps) => {
    const { counts, subTagsOf } = useContext(TagsContext);
    return (
        <Card style={styles.card}>
            {tags.map((tag, index) => {
                const { id, name, fullName, depth } = tag;
                const count = tagCountText(counts[id] ?? 0, subTagsOf(id).length > 0);
                return (
                    <Pressable
                        key={id}
                        onPress={() => onOpen(tag)}
                        accessibilityRole="button"
                        accessibilityLabel={`${fullName}, ${count}`}
                        accessibilityHint="Changes this tag"
                        style={({ pressed }) => [styles.row, depth === 1 ? styles.sub : index > 0 && styles.divided, pressed && styles.pressed]}
                    >
                        <View style={styles.text}>
                            <AppText variant="rowTitle">
                                {depth === 1 && <AppText variant="line" color="textMuted">{'/ '}</AppText>}
                                {name}
                            </AppText>
                            <AppText variant="secondary" color="textMuted">{count}</AppText>
                        </View>
                        <Icon name="chevron-right" color="textMuted" />
                    </Pressable>
                );
            })}
        </Card>
    );
};

const styles = StyleSheet.create({
    card: { overflow: 'hidden', paddingHorizontal: 0, paddingVertical: 0 },
    row: { alignItems: 'center', flexDirection: 'row', gap: spacing.sm, minHeight: 60, paddingLeft: spacing.lg, paddingRight: spacing.md, paddingVertical: 6 },
    sub: { minHeight: 52, paddingLeft: 40 },
    divided: { borderTopColor: colors.border, borderTopWidth: 1 },
    text: { flex: 1, minWidth: 0 },
    pressed: { opacity: 0.6 },
});
