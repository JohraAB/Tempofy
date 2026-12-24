import React from 'react';
import { StyleSheet, Text, View } from 'react-native';
import { TeacherLayout, lineHeightOf } from '../../helpers/teacherLayout';
import { ColorName, colors, fonts } from '../../theme';
import { PauseProgressBar } from '../PauseProgressBar';
import { NowPlayingStatus } from '../player/useNowPlayingView';
import { Icon } from '../ui';
import { TeacherState } from './useTeacherState';

const BAR = 16;

export interface TeacherPanelProps {
    layout: TeacherLayout;
    status: NowPlayingStatus;
    state: TeacherState;
}

/**
 * What is going on, how long it lasts, and what comes next. A rest fills the
 * panel with blue and the last seconds fill it with white, so that it is seen
 * from where the words are too small to read, and also by those who do not
 * tell the colours apart.
 */
export const TeacherPanel = ({ layout, status, state: { state, icon, time, spoken, then, soon, fill, trackProgress } }: TeacherPanelProps) => {
    const { font, inset, gap } = layout;
    const ink: ColorName = fill ? 'onLight' : 'text';
    const paused = status === 'paused';
    const timeColor: ColorName = fill ? 'onLight' : status === 'playing' ? 'link' : 'textMuted';
    const size = soon ? font.count : time !== null && time.length > 4 ? font.longTime : font.time;
    const barColor: ColorName = fill ? 'onLight' : paused ? 'textSubtle' : 'primary';
    return (
        <View
            accessible
            accessibilityRole="timer"
            accessibilityLabel={spoken}
            testID="teacher-panel"
            style={[styles.panel, { padding: inset, backgroundColor: colors[fill ?? 'raised'] }, paused && styles.outlined]}
        >
            <State layout={layout} icon={icon} text={state} color={ink} />
            <Text
                allowFontScaling={false}
                numberOfLines={1}
                style={[styles.number, { color: colors[timeColor], fontSize: size, lineHeight: lineHeightOf(size) }]}
            >
                {time ?? '–'}
            </Text>
            {/* One line, also when there is nothing to say: what is around it stays where it is. */}
            <Text allowFontScaling={false} numberOfLines={1} style={[styles.then, { color: colors[ink], fontSize: font.then, lineHeight: font.then * 1.25 }]}>{then || ' '}</Text>
            <View style={{ marginTop: gap }}>
                {trackProgress === null ? (
                    <PauseProgressBar height={BAR} color={barColor} style={fill ? styles.onFill : undefined} />
                ) : (
                    <View style={[styles.bar, fill && styles.onFill]}>
                        <View style={[styles.done, { backgroundColor: colors[barColor], width: `${trackProgress * 100}%` }]} />
                    </View>
                )}
            </View>
        </View>
    );
};

/** The music stands still, and why. */
export const TeacherProblem = ({ layout, title, message }: { layout: TeacherLayout; title: string; message: string }) => (
    <View accessible accessibilityRole="alert" accessibilityLabel={`${title}. ${message}`} style={[styles.panel, styles.problem, { padding: layout.inset }]}>
        <State layout={layout} icon="alert-outline" text={title} color="warning" />
        <Text allowFontScaling={false} numberOfLines={4} style={[styles.message, { fontSize: layout.font.then * 0.9, marginTop: layout.gap }]}>{message}</Text>
    </View>
);

const State = ({ layout: { font }, icon, text, color }: { layout: TeacherLayout; icon: TeacherState['icon']; text: string; color: ColorName }) => (
    <View style={[styles.state, { columnGap: font.state * 0.2 }]}>
        <Icon name={icon} size={Math.round(font.state * 0.92)} color={color} />
        <Text allowFontScaling={false} numberOfLines={1} adjustsFontSizeToFit minimumFontScale={0.7} style={[styles.word, { color: colors[color], fontSize: font.state, lineHeight: font.state * 1.15 }]}>{text}</Text>
    </View>
);

const styles = StyleSheet.create({
    panel: { backgroundColor: colors.raised, borderColor: 'transparent', borderRadius: 28, borderWidth: 4, flex: 1, justifyContent: 'center', minHeight: 0, minWidth: 0, overflow: 'hidden' },
    outlined: { borderColor: colors.textSubtle },
    problem: { borderColor: colors.warning },
    state: { alignItems: 'center', flexDirection: 'row' },
    word: { flexShrink: 1, fontFamily: fonts.headingBold },
    number: { fontFamily: fonts.headingBold, fontVariant: ['tabular-nums'], includeFontPadding: false },
    then: { fontFamily: fonts.headingBold },
    message: { color: colors.text, fontFamily: fonts.headingMedium },
    bar: { backgroundColor: colors.borderStrong, borderRadius: BAR / 2, height: BAR, overflow: 'hidden' },
    onFill: { backgroundColor: '#1e1e2f47' },
    done: { height: BAR },
});
