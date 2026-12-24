import React, { useEffect, useState } from 'react';
import { BackHandler, Pressable, StyleSheet, Text, View } from 'react-native';
import { restartClass } from '../../helpers/classClock';
import { TeacherLayout } from '../../helpers/teacherLayout';
import { TeacherTime, useTimesNow } from '../../helpers/useTeacherTime';
import { colors, fonts, radii, spacing } from '../../theme';
import { AppText, Icon } from '../ui';

const CHOICES: readonly { value: TeacherTime; label: string }[] = [
    { value: 'none', label: 'Nothing' },
    { value: 'clock', label: 'Clock' },
    { value: 'class', label: 'Class time' },
];

export interface TimeButtonProps {
    layout: TeacherLayout;
    time: TeacherTime;
    open: boolean;
    onPress: () => void;
}

/** The time, large. Pressing it opens the choice of what it shows. */
export const TimeButton = ({ layout, time, open, onPress }: TimeButtonProps) => {
    const times = useTimesNow();
    // "In": a time alone could as well be what is left.
    const text = time === 'none' ? null : time === 'class' ? `${times.class} in` : times.clock;
    const label = { none: 'Show the time', clock: `Clock, ${times.clock}`, class: `Class time, ${times.class}` }[time];
    return (
        <Pressable
            onPress={onPress}
            accessibilityRole="button"
            accessibilityLabel={label}
            accessibilityHint="Chooses between nothing, the clock and how long the class has gone on"
            accessibilityState={{ expanded: open }}
            style={({ pressed }) => [styles.pill, { height: layout.header - 16 }, pressed && styles.pressed]}
        >
            <Icon name={time === 'class' ? 'timer-outline' : 'clock-outline'} size={Math.round(layout.font.clock * 0.72)} color={text ? 'text' : 'textMuted'} />
            {text ? (
                <Text allowFontScaling={false} style={[styles.time, { fontSize: layout.font.clock }]}>{text}</Text>
            ) : (
                <Text allowFontScaling={false} style={styles.show}>Show time</Text>
            )}
        </Pressable>
    );
};

export interface TimeChooserProps {
    layout: TeacherLayout;
    time: TeacherTime;
    onChoose: (time: TeacherTime) => void;
    onClose: () => void;
}

/** What to show of the time. It lies over the view, and anywhere else closes it. */
export const TimeChooser = ({ layout, time, onChoose, onClose }: TimeChooserProps) => {
    const times = useTimesNow();
    const [restarted, setRestarted] = useState(false);
    // Back on Android closes this, and not the view behind it.
    useEffect(() => {
        const back = BackHandler.addEventListener('hardwareBackPress', () => {
            onClose();
            return true;
        });
        return () => back.remove();
    }, [onClose]);
    return (
        <View accessibilityViewIsModal onAccessibilityEscape={onClose} style={StyleSheet.absoluteFill}>
            <Pressable accessibilityRole="button" accessibilityLabel="Close" onPress={onClose} style={[StyleSheet.absoluteFill, styles.backdrop]} />
            <View style={[styles.card, { right: layout.padding, top: layout.header }]}>
                <Text accessibilityRole="header" maxFontSizeMultiplier={1.3} style={styles.heading}>Show at the top</Text>
                <View accessibilityRole="radiogroup" accessibilityLabel="Time to show" style={styles.choices}>
                    {CHOICES.map(({ value, label }) => {
                        const selected = value === time;
                        return (
                            <Pressable
                                key={value}
                                onPress={() => {
                                    onChoose(value);
                                    onClose();
                                }}
                                accessibilityRole="radio"
                                accessibilityLabel={value === 'none' ? label : `${label}, ${times[value]}`}
                                accessibilityState={{ checked: selected, selected }}
                                style={({ pressed }) => [styles.choice, selected && styles.selected, pressed && styles.pressed]}
                            >
                                <Text maxFontSizeMultiplier={1.3} style={[styles.label, selected && styles.onSelected]}>{label}</Text>
                                {value !== 'none' && <Text maxFontSizeMultiplier={1.3} style={[styles.example, selected && styles.onSelected]}>{times[value]}</Text>}
                                {selected && <Icon name="check" size={32} color="onLight" />}
                            </Pressable>
                        );
                    })}
                </View>
                <AppText variant="body" color="textMuted" maxFontSizeMultiplier={1.3} style={styles.note}>Class time counts from the first music of the class.</AppText>
                <Pressable
                    onPress={() => {
                        restartClass();
                        setRestarted(true);
                    }}
                    accessibilityRole="button"
                                        style={({ pressed }) => [styles.restart, pressed && styles.pressed]}
                >
                    <Text maxFontSizeMultiplier={1.3} style={styles.restartText}>{restarted ? 'Class time is 0 now' : 'Restart class time from 0'}</Text>
                </Pressable>
            </View>
        </View>
    );
};

const styles = StyleSheet.create({
    pill: { alignItems: 'center', backgroundColor: colors.raised, borderRadius: radii.full, columnGap: 12, flexDirection: 'row', paddingHorizontal: spacing.xl },
    time: { color: colors.text, fontFamily: fonts.headingBold, fontVariant: ['tabular-nums'] },
    show: { color: colors.text, fontFamily: fonts.bodySemibold, fontSize: 22 },
    pressed: { opacity: 0.7 },
    // Also behind the status bar and the home indicator.
    backdrop: { backgroundColor: '#141420b8', bottom: -100, top: -100 },
    card: { backgroundColor: colors.raised, borderRadius: 28, maxWidth: '100%', padding: 20, position: 'absolute', width: 500 },
    heading: { color: colors.textMuted, fontFamily: fonts.bodySemibold, fontSize: 20, marginBottom: spacing.md, marginHorizontal: spacing.sm },
    choices: { rowGap: spacing.md },
    choice: { alignItems: 'center', backgroundColor: colors.border, borderRadius: 20, columnGap: spacing.md, flexDirection: 'row', minHeight: 80, paddingHorizontal: spacing.xl },
    selected: { backgroundColor: colors.text },
    label: { color: colors.text, flex: 1, fontFamily: fonts.bodySemibold, fontSize: 26 },
    example: { color: colors.text, fontFamily: fonts.headingBold, fontSize: 30 },
    onSelected: { color: colors.onLight },
    note: { marginHorizontal: spacing.sm, marginVertical: spacing.md },
    restart: { alignItems: 'center', borderColor: colors.textSubtle, borderRadius: 20, borderWidth: 2, justifyContent: 'center', minHeight: 68, paddingHorizontal: spacing.lg },
    restartText: { color: colors.text, fontFamily: fonts.bodySemibold, fontSize: 22 },
});
