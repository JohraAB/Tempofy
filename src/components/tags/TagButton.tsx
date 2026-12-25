import React from 'react';
import { Pressable, StyleSheet } from 'react-native';
import { TagInfo } from '../../helpers/tags';
import { MIN_TOUCH_SIZE, colors, radii } from '../../theme';
import { AppText, Icon } from '../ui';

export interface TagButtonProps {
    tag: TagInfo;
    selected: boolean;
    onPress: (tag: TagInfo) => void;
    /** Given where one of the tags is chosen: how many tracks here have this very tag. Without it the tag is put on or taken off. */
    count?: number;
}

/** A tag to press, with its full name. */
export const TagButton = ({ tag, selected, onPress, count }: TagButtonProps) => {
    const chooses = count !== undefined;
    const color = selected ? 'onLight' : 'text';
    return (
        <Pressable
            onPress={() => onPress(tag)}
            accessibilityRole={chooses ? 'radio' : 'checkbox'}
            accessibilityLabel={chooses ? `${tag.fullName}, on ${count}` : tag.fullName}
            accessibilityState={{ checked: selected }}
            style={({ pressed }) => [styles.button, chooses ? styles.choice : styles.toggle, selected && styles.selected, pressed && styles.pressed]}
        >
            {!chooses && <Icon name={selected ? 'check' : 'plus'} size={20} color={color} />}
            <AppText variant="rowTitle" color={color} style={styles.name}>
                {tag.fullName}
                {chooses && <AppText variant="line" color={color}>{` ${count}`}</AppText>}
            </AppText>
        </Pressable>
    );
};

const styles = StyleSheet.create({
    button: {
        alignItems: 'center',
        backgroundColor: colors.raised,
        borderColor: colors.borderStrong,
        borderRadius: radii.control,
        flexDirection: 'row',
        gap: 8,
        // A long name goes on on a second line.
        maxWidth: '100%',
        paddingVertical: 6,
    },
    choice: { minHeight: MIN_TOUCH_SIZE, paddingHorizontal: 14 },
    toggle: { borderWidth: 1, minHeight: 48, paddingLeft: 13, paddingRight: 17 },
    selected: { backgroundColor: colors.text, borderColor: colors.text },
    pressed: { opacity: 0.75 },
    name: { flexShrink: 1 },
});
