import React, { useCallback, useContext, useState } from 'react';
import { Pressable, StyleSheet, Text, View } from 'react-native';
import { useSafeAreaFrame, useSafeAreaInsets } from 'react-native-safe-area-context';
import { getAnalytics, logEvent } from '@react-native-firebase/analytics';
import { TagChip } from '../components/pattern/TagName';
import { usePatternNow } from '../components/pattern/usePattern';
import { useNoContact } from '../components/player/useNoContact';
import { useNowPlayingView } from '../components/player/useNowPlayingView';
import { useRetry } from '../components/player/useRetry';
import { SpotifyLogo } from '../components/spotify/SpotifyLogo';
import { BigButton } from '../components/teacher/BigButton';
import { BigNumber } from '../components/teacher/BigNumber';
import { TeacherPanel, TeacherProblem } from '../components/teacher/TeacherPanel';
import { TeacherTempo } from '../components/teacher/TeacherTempo';
import { TimeButton, TimeChooser } from '../components/teacher/TimeChooser';
import { useTeacherRoom } from '../components/teacher/useTeacherRoom';
import { useTeacherState } from '../components/teacher/useTeacherState';
import { Artwork, Icon, ScreenContainer, useJustMoved, useWindowControls } from '../components/ui';
import { NowPlayingContext, TimeLeftContext } from '../context/NowPlayingContext';
import { QueueContext } from '../context/QueueContext';
import { AppContext } from '../context/SpotifyContext';
import { TempoContext } from '../context/TempoContext';
import { PatternPlace } from '../engine/engine';
import { REST_PATTERN_LIMITS } from '../engine/patterns';
import { TeacherLayout, teacherLayout } from '../helpers/teacherLayout';
import { coverUrlOf } from '../helpers/playlists';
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
    const pattern = usePatternNow();
    /** What the step asks for besides the tempo. */
    const tagOf = (place: PatternPlace | undefined) => (place && place.step.tag !== null ? pattern?.names(place.step.tag) ?? null : null);
    const { nextTrack, restStartsTrack, skipToNext, skipRest, extendRest, cancelAutoResume, togglePlayPause } = useContext(NowPlayingContext);
    const { restTimeLeft } = useContext(TimeLeftContext);
    const { canSkipNext } = useContext(QueueContext);
    const { allTempos } = useContext(TempoContext);
    const { remoteConnected } = useContext(AppContext);
    const { retry, retrying } = useRetry();
    const [time, chooseTime] = useTeacherTime();
    const controls = useWindowControls();
    const [choosing, setChoosing] = useState(false);
    const closeChooser = useCallback(() => setChoosing(false), []);

    // The app inside the status bar and the home indicator: the window is larger.
    const frame = useSafeAreaFrame();
    const insets = useSafeAreaInsets();
    const layout = teacherLayout(frame.width - insets.left - insets.right, frame.height - insets.top - insets.bottom);

    const { status, title, artist } = view;
    const resting = status === 'resting';
    const waiting = resting && restStartsTrack;
    const disconnected = status === 'disconnected';
    const failed = status === 'failed';
    const noContact = useNoContact(status === 'playing' && !remoteConnected);

    // "+15 s" comes where Next was, and "Stay paused" where the tempo was, and
    // the other way round: a press that was meant for the one before is
    // dropped. The big button has its guard in the engine's context.
    const justMoved = useJustMoved(resting ? 'rest' : disconnected || status === 'none' ? 'other' : 'music');

    const cover = Math.round(layout.tracks * 0.78);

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
                    <Tempo layout={layout} tempo={view.tempo} tag={tagOf(pattern?.place)} next={waiting} dimmed={disconnected || failed || status === 'paused'} />
                    {disconnected ? <TeacherProblem layout={layout} title="Stopped" message="Lost the connection to Spotify." />
                        : failed ? <TeacherProblem layout={layout} title="Stopped" message={`Couldn't play ${title}.`} />
                            : <TeacherPanel layout={layout} status={status} state={state} />}
                </View>
                <View style={[styles.tracks, { columnGap: layout.gap, height: layout.tracks }]}>
                    <View style={[styles.now, { columnGap: layout.gap }, layout.landscape && !waiting ? { width: layout.figure } : styles.share]}>
                        <Artwork title={title} uri={coverUrlOf(view, cover)} size={cover} radius={radii.artwork} />
                        <View accessible style={styles.share}>
                            <Text allowFontScaling={false} numberOfLines={1} style={[styles.title, { fontSize: layout.font.title }]}>{title}</Text>
                            <Text allowFontScaling={false} numberOfLines={1} style={[styles.artist, { fontSize: layout.font.line }, noContact && styles.warning]}>
                                {noContact ? 'No contact with Spotify' : artist}
                            </Text>
                        </View>
                    </View>
                    {/* While the next track waits for the rest to end, that one is named already. */}
                    {!waiting && !disconnected && view.track && nextTrack && (
                        <NextTrack layout={layout} title={nextTrack.name} tempo={tempoOf(nextTrack, allTempos)} tag={tagOf(pattern?.nextPlace)} />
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
        const playing = status === 'playing' || status === 'starting';
        // The keys: a finger that is down while one button takes the place of another presses neither.
        return (
            <>
                {/* No tempo in a rest: the next track is chosen by then, and it would be for the one after it. */}
                <View pointerEvents={justMoved ? 'none' : 'auto'} style={resting && { flexDirection: 'row', width: 2 * layout.step + layout.asked }}>
                    {resting ? (
                        <BigButton key="stay" layout={layout} title="Stay paused" icon="pause" color="border" onPress={cancelAutoResume} />
                    ) : (
                        <TeacherTempo key="tempo" layout={layout} view={view} />
                    )}
                </View>
                {resting ? (
                    <BigButton key="start" layout={layout} title="Start now" icon="play" color="info" on="onLight" share={1.4} label={restStartsTrack ? 'Start the next track now' : 'Start the music now'} onPress={skipRest} />
                ) : failed ? (
                    <BigButton key="retry" layout={layout} title="Try again" icon="play" color="text" on="onLight" share={1.4} loading={retrying} onPress={retry} />
                ) : (
                    <BigButton
                        key="toggle"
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
                        <BigButton key="more" layout={layout} title="+15 s" color="border" label="Rest 15 seconds longer" disabled={(restTimeLeft ?? 0) >= REST_PATTERN_LIMITS.maxLength} onPress={() => extendRest(MORE_REST)} />
                    ) : (
                        <BigButton key="next" layout={layout} title="Next" icon="skip-next" color="border" label="Next track" disabled={!canSkipNext} onPress={skipToNext} />
                    )}
                </View>
            </>
        );
    };

    return (
        <ScreenContainer scroll={false} padded={false}>
            <View
                testID="teacher-view"
                style={[styles.view, { paddingBottom: layout.padding, paddingHorizontal: layout.padding }]}
            >
                <View style={[styles.header, { height: layout.header }]}>
                    <Pressable
                        onPress={() => navigation.goBack()}
                        accessibilityRole="button"
                        accessibilityLabel="All controls"
                        accessibilityHint="Goes back to the player"
                        style={({ pressed }) => [styles.back, { height: layout.header - 16, marginLeft: Math.max(0, controls - layout.padding) }, pressed && styles.pressed]}
                    >
                        <Icon name="chevron-left" size={36} />
                        <Text allowFontScaling={false} style={styles.backText}>All controls</Text>
                    </Pressable>
                    <View style={[styles.logo, { height: layout.header - 16 }]}><SpotifyLogo height={30} /></View>
                    <TimeButton layout={layout} time={time} open={choosing} onPress={() => setChoosing(true)} />
                </View>
                {body()}
                <View style={[styles.buttons, { columnGap: layout.gap, marginTop: layout.gap }]}>{buttons()}</View>
                {choosing && <TimeChooser layout={layout} time={time} onChoose={chooseTime} onClose={closeChooser} />}
            </View>
        </ScreenContainer>
    );
};

interface TempoProps {
    layout: TeacherLayout;
    tempo: number | null;
    /** The tag of the pattern's step. */
    tag: string | null;
    /** Of the track that waits for the rest to end. */
    next: boolean;
    dimmed: boolean;
}

/** The largest thing there is: the tempo of the track. */
const Tempo = ({ layout, tempo, tag, next, dimmed }: TempoProps) => {
    const { font, figure, landscape } = layout;
    const caption = next ? 'Next BPM' : 'BPM';
    // Smaller for a long tag, as far as it can be read across the room. The rest of it is cut.
    const room = landscape ? figure : layout.width;
    const tagSize = tag === null ? 0 : Math.round(Math.min(font.caption, Math.max(font.caption * 0.6, (room - (caption.length + 1.5) * font.caption * 0.62) / (tag.length * 0.56 + 1.1))));
    return (
        <View
            accessible
            accessibilityLabel={[...(next && tempo !== null ? ['Next track'] : []), tempo === null ? 'No BPM yet' : `${tempo} BPM`, ...(tag === null ? [] : [tag])].join(', ')}
            style={[styles.tempo, landscape ? { width: figure } : { height: figure }, dimmed && styles.dimmed]}
        >
            {/* As high without a tag, so that the number stays where it is. */}
            <View style={[styles.captions, { columnGap: font.caption * 0.5, height: font.caption * 1.35, marginBottom: font.caption * 0.05 }]}>
                <Text allowFontScaling={false} style={[styles.caption, { fontSize: font.caption, lineHeight: font.caption * 1.2 }]}>{caption}</Text>
                {tag !== null && <TagChip name={tag} size={tagSize} border={3} scales={false} />}
            </View>
            <BigNumber size={font.tempo}>{tempo === null ? '–' : String(tempo)}</BigNumber>
        </View>
    );
};

const NextTrack = ({ layout: { font, gap, landscape }, title, tempo, tag }: { layout: TeacherLayout; title: string; tempo: number | null; tag: string | null }) => (
    <View accessible accessibilityLabel={`Next track: ${title}${tempo === null ? '' : `, ${tempo} BPM`}${tag === null ? '' : `, ${tag}`}`} style={[styles.share, styles.next, { columnGap: gap }]}>
        {tempo !== null && (
            <View style={styles.badge}>
                <Text allowFontScaling={false} style={[styles.title, { fontSize: font.badge }]}>{tempo}</Text>
            </View>
        )}
        <View style={styles.share}>
            <View style={[styles.captions, { columnGap: font.line * 0.4, height: font.line * 1.35 }]}>
                <Text allowFontScaling={false} numberOfLines={1} style={[styles.artist, { fontSize: font.line }]}>{tag !== null && !landscape ? 'Next' : 'Next track'}</Text>
                {tag !== null && <TagChip name={tag} size={Math.round(font.line * 0.92)} scales={false} />}
            </View>
            <Text allowFontScaling={false} numberOfLines={1} style={[styles.nextTitle, { fontSize: Math.round(font.title * 0.8) }]}>{title}</Text>
        </View>
    </View>
);

const styles = StyleSheet.create({
    view: { flex: 1 },
    header: { alignItems: 'flex-start', flexDirection: 'row', justifyContent: 'space-between', paddingTop: 4 },
    back: { alignItems: 'center', backgroundColor: colors.raised, borderRadius: radii.full, flexDirection: 'row', paddingLeft: 10, paddingRight: 28 },
    backText: { color: colors.text, fontFamily: fonts.bodySemibold, fontSize: 22 },
    pressed: { opacity: 0.7 },
    main: { flex: 1, minHeight: 0 },
    tempo: { flexShrink: 0, justifyContent: 'center' },
    dimmed: { opacity: 0.4 },
    captions: { alignItems: 'center', flexDirection: 'row' },
    caption: { color: colors.textMuted, fontFamily: fonts.headingBold },
    tracks: { alignItems: 'center', flexDirection: 'row' },
    now: { alignItems: 'center', flexDirection: 'row' },
    logo: { flex: 1, alignItems: 'center', justifyContent: 'center' },
    share: { flex: 1, minWidth: 0 },
    title: { color: colors.text, fontFamily: fonts.headingBold },
    artist: { color: colors.textMuted, fontFamily: fonts.body },
    warning: { color: colors.warning },
    next: { alignItems: 'center', flexDirection: 'row' },
    badge: { backgroundColor: colors.border, borderRadius: 16, paddingHorizontal: 14, paddingVertical: 2 },
    nextTitle: { color: colors.text, fontFamily: fonts.bodySemibold },
    none: { alignItems: 'center', flex: 1, justifyContent: 'center' },
    heading: { color: colors.text, fontFamily: fonts.headingBold, textAlign: 'center' },
    centred: { textAlign: 'center' },
    buttons: { flexDirection: 'row' },
    second: { flexBasis: 0, flexDirection: 'row', flexGrow: 1 },
});
