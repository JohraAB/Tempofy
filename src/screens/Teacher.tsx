import React, { useContext, useState } from 'react';
import { Pressable, StyleSheet, Text, View, useWindowDimensions } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { getAnalytics, logEvent } from '@react-native-firebase/analytics';
import { useNoContact } from '../components/player/useNoContact';
import { useNowPlayingView } from '../components/player/useNowPlayingView';
import { useRetry } from '../components/player/useRetry';
import { BigButton } from '../components/teacher/BigButton';
import { TeacherPanel, TeacherProblem } from '../components/teacher/TeacherPanel';
import { TeacherTempo } from '../components/teacher/TeacherTempo';
import { TimeButton, TimeChooser } from '../components/teacher/TimeChooser';
import { useTeacherRoom } from '../components/teacher/useTeacherRoom';
import { useTeacherState } from '../components/teacher/useTeacherState';
import { Icon, ScreenContainer, useJustMoved } from '../components/ui';
import { NowPlayingContext, TimeLeftContext } from '../context/NowPlayingContext';
import { QueueContext } from '../context/QueueContext';
import { AppContext } from '../context/SpotifyContext';
import { TempoContext } from '../context/TempoContext';
import { REST_PATTERN_LIMITS } from '../engine/patterns';
import { TeacherLayout, lineHeightOf, teacherLayout } from '../helpers/teacherLayout';
import { tempoOf } from '../helpers/tempo';
import { useTeacherTime } from '../helpers/useTeacherTime';
import { colors, fonts, radii } from '../theme';
import { PlayerScreen } from './Player';

/** How much "+15 s" adds to a rest, in ms. */
const MORE_REST = 15000;

/** The class view of an iPad: the tempo and the time left, large enough to read from across the room. */
export const TeacherScreen = ({ navigation }: any) => {
    const room = useTeacherRoom();
    // Another app has come beside this one. The player is under this screen as
    // well, so closing it closes both.
    return room ? <TeacherView navigation={navigation} /> : <PlayerScreen navigation={{ ...navigation, goBack: () => navigation.pop(2) }} />;
};

const TeacherView = ({ navigation }: any) => {
    const view = useNowPlayingView();
    const state = useTeacherState(view);
    const { nextTrack, restStartsTrack, skipToNext, skipRest, extendRest, togglePlayPause } = useContext(NowPlayingContext);
    const { restTimeLeft } = useContext(TimeLeftContext);
    const { canSkipNext } = useContext(QueueContext);
    const { allTempos } = useContext(TempoContext);
    const { remoteConnected } = useContext(AppContext);
    const { retry, retrying } = useRetry();
    const [time, chooseTime] = useTeacherTime();
    const [choosing, setChoosing] = useState(false);

    // What the view itself measures. Until then: the window without the safe area.
    const window = useWindowDimensions();
    const insets = useSafeAreaInsets();
    const [measured, setMeasured] = useState<{ width: number; height: number } | null>(null);
    const layout = teacherLayout(measured?.width ?? window.width - insets.left - insets.right, measured?.height ?? window.height - insets.top - insets.bottom);

    const { status, title, artist } = view;
    const resting = status === 'resting';
    const waiting = resting && restStartsTrack;
    const disconnected = status === 'disconnected';
    const failed = status === 'failed';
    const noContact = useNoContact(status === 'playing' && !remoteConnected);

    // "+15 s" comes where Next was, and the other way round: a press that was
    // meant for the one before is dropped. The big button has its guard in the
    // engine's context.
    const justMoved = useJustMoved(resting ? 'rest' : disconnected || status === 'none' ? 'other' : 'music');

    const body = () => {
        if (status === 'none') {
            return (
                <View style={[styles.none, { rowGap: layout.gap }]}>
                    <Icon name="music-off" size={layout.font.state * 1.5} color="textMuted" />
                    <Text allowFontScaling={false} accessibilityRole="header" style={[styles.heading, { fontSize: layout.font.state }]}>Nothing is playing</Text>
                    <Text allowFontScaling={false} style={[styles.artist, styles.centred, { fontSize: layout.font.line + 4 }]}>Pick a track in one of your playlists, then come back here.</Text>
                </View>
            );
        }
        return (
            <>
                <View style={[styles.main, { columnGap: layout.gap, flexDirection: layout.landscape ? 'row' : 'column', rowGap: layout.gap }]}>
                    <Tempo layout={layout} tempo={view.tempo} next={waiting} dimmed={disconnected || failed} />
                    {disconnected ? <TeacherProblem layout={layout} title="Stopped" message="Lost the connection to Spotify." />
                        : failed ? <TeacherProblem layout={layout} title="Stopped" message={`Couldn't play ${title}.`} />
                            : <TeacherPanel layout={layout} status={status} state={state} />}
                </View>
                <View style={[styles.tracks, { columnGap: layout.gap, height: layout.tracks }]}>
                    <View accessible style={layout.landscape && !waiting ? { width: layout.figure } : styles.share}>
                        <Text allowFontScaling={false} numberOfLines={1} style={[styles.title, { fontSize: layout.font.title }]}>{title}</Text>
                        <Text allowFontScaling={false} numberOfLines={1} style={[styles.artist, { fontSize: layout.font.line }, noContact && styles.warning]}>
                            {noContact ? 'No contact with Spotify' : artist}
                        </Text>
                    </View>
                    {/* While the next track waits for the rest to end, that one is named already. */}
                    {!waiting && !disconnected && view.track && nextTrack && (
                        <NextTrack layout={layout} title={nextTrack.name} tempo={tempoOf(nextTrack, allTempos)} />
                    )}
                </View>
            </>
        );
    };

    const buttons = () => {
        if (status === 'none') {
            return <BigButton layout={layout} title="Choose music" color="primary" on="onPrimary" onPress={() => navigation.navigate('Playlist')} />;
        }
        if (disconnected) {
            return <BigButton layout={layout} title="Reconnect" color="primary" on="onPrimary" loading={retrying} onPress={retry} />;
        }
        const playing = status === 'playing';
        return (
            <>
                <TeacherTempo layout={layout} view={view} />
                {resting ? (
                    <BigButton layout={layout} title="Start now" icon="play" color="info" on="onLight" share={1.4} label={restStartsTrack ? 'Start the next track now' : 'Start the music now'} onPress={skipRest} />
                ) : failed ? (
                    <BigButton layout={layout} title="Try again" icon="play" color="text" on="onLight" share={1.4} loading={retrying} onPress={retry} />
                ) : (
                    <BigButton
                        layout={layout}
                        title={playing ? 'Pause' : 'Play'}
                        icon={playing ? 'pause' : 'play'}
                        color="text"
                        on="onLight"
                        share={1.4}
                        loading={status === 'starting'}
                        onPress={() => {
                            togglePlayPause();
                            logEvent(getAnalytics(), 'toggle_play_pause');
                        }}
                    />
                )}
                <View pointerEvents={justMoved ? 'none' : 'auto'} style={styles.second}>
                    {resting ? (
                        <BigButton layout={layout} title="+15 s" color="border" label="Rest 15 seconds longer" disabled={(restTimeLeft ?? 0) >= REST_PATTERN_LIMITS.maxLength} onPress={() => extendRest(MORE_REST)} />
                    ) : (
                        <BigButton layout={layout} title="Next" icon="skip-next" color="border" label="Next track" disabled={!canSkipNext} onPress={skipToNext} />
                    )}
                </View>
            </>
        );
    };

    return (
        <ScreenContainer scroll={false} padded={false}>
            <View
                testID="teacher-view"
                onLayout={({ nativeEvent: { layout: { width, height } } }) => setMeasured({ width, height })}
                style={[styles.view, { paddingBottom: layout.padding, paddingHorizontal: layout.padding }]}
            >
                <View style={[styles.header, { height: layout.header }]}>
                    <Pressable
                        onPress={() => navigation.goBack()}
                        accessibilityRole="button"
                        accessibilityLabel="All controls"
                        accessibilityHint="Goes back to the player"
                        style={({ pressed }) => [styles.back, { height: layout.header - 16 }, pressed && styles.pressed]}
                    >
                        <Icon name="chevron-left" size={36} />
                        <Text allowFontScaling={false} style={styles.backText}>All controls</Text>
                    </Pressable>
                    <TimeButton layout={layout} time={time} open={choosing} onPress={() => setChoosing(true)} />
                </View>
                {body()}
                <View style={[styles.buttons, { columnGap: layout.gap, marginTop: layout.gap }]}>{buttons()}</View>
                {choosing && <TimeChooser layout={layout} time={time} onChoose={chooseTime} onClose={() => setChoosing(false)} />}
            </View>
        </ScreenContainer>
    );
};

interface TempoProps {
    layout: TeacherLayout;
    tempo: number | null;
    /** Of the track that waits for the rest to end. */
    next: boolean;
    dimmed: boolean;
}

/** The largest thing there is: the tempo of the track. */
const Tempo = ({ layout, tempo, next, dimmed }: TempoProps) => {
    const { font, figure, landscape } = layout;
    const caption = next ? 'Next BPM' : 'BPM';
    return (
        <View
            accessible
            accessibilityLabel={tempo === null ? 'No BPM yet' : `${next ? 'Next track, ' : ''}${tempo} BPM`}
            style={[styles.tempo, landscape ? { width: figure } : { height: figure }, dimmed && styles.dimmed]}
        >
            <Text allowFontScaling={false} style={[styles.caption, { fontSize: font.caption, lineHeight: font.caption * 1.2 }]}>{caption}</Text>
            <Text allowFontScaling={false} numberOfLines={1} style={[styles.number, { fontSize: font.tempo, lineHeight: lineHeightOf(font.tempo) }]}>{tempo ?? '–'}</Text>
        </View>
    );
};

const NextTrack = ({ layout: { font, gap }, title, tempo }: { layout: TeacherLayout; title: string; tempo: number | null }) => (
    <View accessible accessibilityLabel={`Next track: ${title}${tempo === null ? '' : `, ${tempo} BPM`}`} style={[styles.share, styles.next, { columnGap: gap }]}>
        {tempo !== null && (
            <View style={styles.badge}>
                <Text allowFontScaling={false} style={[styles.title, { fontSize: font.title }]}>{tempo}</Text>
            </View>
        )}
        <View style={styles.share}>
            <Text allowFontScaling={false} style={[styles.artist, { fontSize: font.line }]}>Next track</Text>
            <Text allowFontScaling={false} numberOfLines={1} style={[styles.nextTitle, { fontSize: Math.round(font.title * 0.8) }]}>{title}</Text>
        </View>
    </View>
);

const styles = StyleSheet.create({
    view: { flex: 1 },
    header: { alignItems: 'center', flexDirection: 'row', justifyContent: 'space-between' },
    back: { alignItems: 'center', backgroundColor: colors.raised, borderRadius: radii.full, flexDirection: 'row', paddingLeft: 10, paddingRight: 28 },
    backText: { color: colors.text, fontFamily: fonts.bodySemibold, fontSize: 22 },
    pressed: { opacity: 0.7 },
    main: { flex: 1, minHeight: 0 },
    tempo: { flexShrink: 0, justifyContent: 'center' },
    dimmed: { opacity: 0.4 },
    caption: { color: colors.textMuted, fontFamily: fonts.headingBold },
    number: { color: colors.text, fontFamily: fonts.headingBold, fontVariant: ['tabular-nums'], includeFontPadding: false },
    tracks: { alignItems: 'center', flexDirection: 'row' },
    share: { flex: 1, minWidth: 0 },
    title: { color: colors.text, fontFamily: fonts.headingBold },
    artist: { color: colors.textMuted, fontFamily: fonts.body },
    warning: { color: colors.warning },
    next: { alignItems: 'center', flexDirection: 'row' },
    badge: { backgroundColor: colors.border, borderRadius: 16, paddingHorizontal: 18, paddingVertical: 8 },
    nextTitle: { color: colors.text, fontFamily: fonts.bodySemibold },
    none: { alignItems: 'center', flex: 1, justifyContent: 'center' },
    heading: { color: colors.text, fontFamily: fonts.headingBold, textAlign: 'center' },
    centred: { textAlign: 'center' },
    buttons: { flexDirection: 'row' },
    second: { flexBasis: 0, flexDirection: 'row', flexGrow: 1 },
});
