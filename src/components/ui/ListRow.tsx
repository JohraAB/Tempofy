import React from 'react';
import { Pressable, StyleProp, StyleSheet, View, ViewStyle } from 'react-native';
import { colors, spacing } from '../../theme';
import { AppText } from './AppText';
import { useLargeText } from './useLargeText';
import { Icon } from './Icon';

export interface ListRowProps {
    title: string;
    subtitle?: string;
    /** In place of the subtitle, when it is more than words. Give an accessibilityLabel that says it. */
    detail?: React.ReactNode;
    /** In front of the text, such as an Artwork. */
    leading?: React.ReactNode;
    /** After the text and outside the row's own press area, such as an IconButton. */
    trailing?: React.ReactNode;
    /** After the text, as part of the row: pressing it presses the row. */
    end?: React.ReactNode;
    /** The row is not pressable without it. */
    onPress?: () => void;
    onLongPress?: () => void;
    /** What else can be done with the row, for screen readers: a long press alone cannot be found. */
    actions?: { name: string; label: string; onPress: () => void }[];
    /** Marks the track that is playing: an icon, the colour, and in words. */
    playing?: boolean;
    /** Marks the current track while it stands still. */
    paused?: boolean;
    /** Default: the title and the subtitle. */
    accessibilityLabel?: string;
    accessibilityHint?: string;
    style?: StyleProp<ViewStyle>;
}

/** A row in a list, 60 px high and higher when the text is large. */
export const ListRow = ({
    title,
    subtitle,
    detail,
    leading,
    trailing,
    end,
    onPress,
    onLongPress,
    actions,
    playing = false,
    paused = false,
    accessibilityLabel,
    accessibilityHint,
    style,
}: ListRowProps) => {
    // Large text gets a second line instead of losing most of the name.
    const lines = useLargeText() ? 2 : 1;
    const spoken = accessibilityLabel ?? [playing && 'Playing', paused && 'Paused', title, subtitle].filter(Boolean).join(', ');
    const current = playing || paused;
    const pressable = onPress !== undefined || onLongPress !== undefined;
    return (
        <View style={[styles.row, trailing ? styles.withTrailing : styles.withoutTrailing, style]}>
            <Pressable
                onPress={onPress}
                onLongPress={onLongPress}
                disabled={!pressable}
                accessible
                accessibilityRole={pressable ? 'button' : undefined}
                accessibilityLabel={spoken}
                accessibilityHint={accessibilityHint}
                accessibilityActions={actions?.map(({ name, label }) => ({ name, label }))}
                onAccessibilityAction={actions && (({ nativeEvent }) => {
                    actions.find(({ name }) => name === nativeEvent.actionName)?.onPress();
                })}
                accessibilityState={current ? { selected: true } : undefined}
                style={({ pressed }) => [styles.main, pressed && styles.pressed]}
            >
                {leading}
                <View style={styles.text}>
                    <View style={styles.titleLine}>
                        {current && <Icon name={playing ? 'equalizer' : 'pause'} size={16} color="link" />}
                        <AppText variant="rowTitle" color={current ? 'link' : 'text'} numberOfLines={lines} style={styles.title}>
                            {title}
                        </AppText>
                    </View>
                    {detail}
                    {detail === undefined && subtitle !== undefined && subtitle !== '' && (
                        <AppText variant="secondary" color="textMuted" numberOfLines={lines}>{subtitle}</AppText>
                    )}
                </View>
                {end}
            </Pressable>
            {trailing}
        </View>
    );
};

const styles = StyleSheet.create({
    row: { alignItems: 'center', flexDirection: 'row', minHeight: 60, paddingLeft: spacing.lg },
    withTrailing: { paddingRight: spacing.xs },
    withoutTrailing: { paddingRight: spacing.lg },
    main: {
        alignItems: 'center',
        flex: 1,
        flexDirection: 'row',
        gap: spacing.md,
        minHeight: 60,
        paddingVertical: 6,
    },
    pressed: { backgroundColor: colors.raised },
    text: { flex: 1, minWidth: 0 },
    titleLine: { alignItems: 'center', flexDirection: 'row', gap: 6 },
    title: { flexShrink: 1 },
});
