import React from 'react';
import { ActivityIndicator, Pressable, StyleProp, StyleSheet, Text, View, ViewStyle } from 'react-native';
import { TeacherLayout } from '../../helpers/teacherLayout';
import { ColorName, colors, fonts } from '../../theme';
import { Icon, IconName } from '../ui';

export interface BigButtonProps {
    layout: TeacherLayout;
    title: string;
    icon?: IconName;
    onPress: () => void;
    color: ColorName;
    /** The colour of the words. */
    on?: ColorName;
    label?: string;
    disabled?: boolean;
    loading?: boolean;
    /** Its share of the row. */
    share?: number;
    style?: StyleProp<ViewStyle>;
}

/** A button that can be hit without looking twice. As high as the row. */
export const BigButton = ({ layout, title, icon, onPress, color, on = 'text', label, disabled = false, loading = false, share = 1, style }: BigButtonProps) => (
    <Pressable
        onPress={onPress}
        disabled={disabled || loading}
        accessibilityRole="button"
        accessibilityLabel={label ?? title}
        accessibilityState={{ disabled: disabled || loading, busy: loading }}
        style={({ pressed }) => [
            styles.button,
            { backgroundColor: colors[color], columnGap: layout.gap * 0.6, flexGrow: share, height: layout.buttons },
            pressed && styles.pressed,
            disabled && styles.disabled,
            style,
        ]}
    >
        {loading ? <View style={{ width: layout.icon }}><ActivityIndicator size="large" color={colors[on]} /></View> : icon && <Icon name={icon} size={layout.icon} color={on} />}
        <Text allowFontScaling={false} numberOfLines={1} style={[styles.title, { color: colors[on], fontSize: layout.font.button }]}>{title}</Text>
    </Pressable>
);

const styles = StyleSheet.create({
    button: {
        alignItems: 'center',
        borderRadius: 24,
        flexBasis: 0,
        flexDirection: 'row',
        justifyContent: 'center',
        minWidth: 0,
        overflow: 'hidden',
        paddingHorizontal: 8,
    },
    title: { flexShrink: 1, fontFamily: fonts.headingBold },
    pressed: { opacity: 0.7 },
    disabled: { opacity: 0.4 },
});
