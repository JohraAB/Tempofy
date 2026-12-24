import React, { useContext, useMemo } from 'react';
import { Pressable, StyleSheet, Text, View } from 'react-native';
import { getAnalytics, logEvent } from '@react-native-firebase/analytics';
import { NowPlayingContext } from '../../context/NowPlayingContext';
import { SettingsContext } from '../../context/SettingsContext';
import { TeacherLayout } from '../../helpers/teacherLayout';
import { middleTempo, tempoLimits } from '../../helpers/tempo';
import { filterByTempo } from '../../helpers/trackSelection';
import { useTempoStepper } from '../../helpers/useTempoStepper';
import { ColorName, colors, fonts } from '../../theme';
import { NowPlayingView } from '../player/useNowPlayingView';
import { Icon, usePressAndHold } from '../ui';

/** One press, in BPM, as in the player. */
const STEP = 2;

/** The tempo of the tracks to come, with a button on either side. A tempo pattern only says where it is. */
export const TeacherTempo = ({ layout, view }: { layout: TeacherLayout; view: NowPlayingView }) => {
    const { selection, setSelectedTempo, tempo, restStartsTrack } = useContext(NowPlayingContext);
    const { bpmRange } = useContext(SettingsContext);
    const limits = useMemo(() => tempoLimits(selection.tracks), [selection.tracks]);
    const middle = useMemo(() => middleTempo(selection.tracks), [selection.tracks]);
    const { shown, canLess, canMore, step } = useTempoStepper({
        tempo: tempo.mode === 'single' ? tempo.current : null,
        fallback: view.tempo ?? middle,
        ...limits,
        onChoose: setSelectedTempo,
    });
    const pattern = tempo.mode === 'pattern';
    // Nothing can be asked for before a playlist is played from.
    const hasSource = selection.sourceId !== null;
    const none = useMemo(() => {
        if (!hasSource) return false;
        if (pattern) return selection.listed.length === 0;
        return shown !== null && filterByTempo(selection.tracks, shown, bpmRange).length === 0;
    }, [hasSource, pattern, shown, selection.tracks, selection.listed, bpmRange]);

    const box = { height: layout.buttons, width: 2 * layout.step + layout.asked };
    if (!hasSource) return null;

    if (pattern) {
        const place = tempo.step === null ? 'Tempo pattern' : `Tempo ${tempo.step + 1} of ${tempo.stepCount}`;
        const then = none ? 'No tracks' : tempo.next === null ? '' : `then ${tempo.next}`;
        return (
            <View accessible style={[styles.box, box]}>
                <Words layout={layout} caption={place} value={then} color={none ? 'warning' : 'link'} />
            </View>
        );
    }

    const press = (delta: number) => () => {
        const moved = step(delta);
        if (moved) logEvent(getAnalytics(), 'increment_tempo');
        return moved;
    };
    // The track that waits for the rest to end is cued already: the tempo is for the one after it.
    const caption = none ? 'No tracks at' : view.status === 'resting' && restStartsTrack ? 'After the next' : 'Next tracks';
    const value = shown === null ? 'Any tempo' : `${shown}–${shown + bpmRange}`;
    return (
        <View style={[styles.box, box]}>
            <TempoButton layout={layout} icon="minus" label={`${STEP} BPM slower`} step={press(-STEP)} disabled={!canLess} />
            <View
                accessible
                accessibilityLiveRegion="polite"
                accessibilityLabel={`${caption} ${shown === null ? 'any tempo' : `${shown} to ${shown + bpmRange} BPM`}${none ? '. The tracks from before play on' : ''}`}
                style={{ width: layout.asked }}
            >
                <Words layout={layout} caption={caption} value={value} color={none ? 'warning' : 'link'} />
            </View>
            <TempoButton layout={layout} icon="plus" label={`${STEP} BPM faster`} step={press(STEP)} disabled={!canMore} />
        </View>
    );
};

const Words = ({ layout, caption, value, color }: { layout: TeacherLayout; caption: string; value: string; color: ColorName }) => (
    <View style={styles.words}>
        <Text allowFontScaling={false} numberOfLines={1} style={[styles.caption, { color: colors[color === 'warning' ? 'warning' : 'textMuted'], fontSize: Math.min(layout.font.line, Math.round(layout.asked * 0.14)) }]}>{caption}</Text>
        <Text allowFontScaling={false} numberOfLines={1} adjustsFontSizeToFit minimumFontScale={0.6} style={[styles.value, { color: colors[color], fontSize: layout.font.button }]}>{value}</Text>
    </View>
);

interface TempoButtonProps {
    layout: TeacherLayout;
    icon: 'minus' | 'plus';
    label: string;
    step: () => boolean;
    disabled: boolean;
}

const TempoButton = ({ layout, icon, label, step, disabled }: TempoButtonProps) => {
    const hold = usePressAndHold(step);
    return (
        <Pressable
            {...hold}
            disabled={disabled}
            accessibilityRole="button"
            accessibilityLabel={label}
            accessibilityState={{ disabled }}
            style={({ pressed }) => [styles.step, { height: layout.buttons, width: layout.step }, pressed && styles.pressed, disabled && styles.disabled]}
        >
            <Icon name={icon} size={layout.icon} />
        </Pressable>
    );
};

const styles = StyleSheet.create({
    box: { alignItems: 'center', backgroundColor: colors.raised, borderRadius: 24, flexDirection: 'row', flexShrink: 0, justifyContent: 'center', overflow: 'hidden' },
    words: { alignItems: 'center', paddingHorizontal: 4 },
    caption: { fontFamily: fonts.body },
    value: { fontFamily: fonts.headingBold },
    step: { alignItems: 'center', backgroundColor: colors.border, borderRadius: 24, justifyContent: 'center' },
    pressed: { opacity: 0.6 },
    disabled: { opacity: 0.4 },
});
