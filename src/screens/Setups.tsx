import React, { useContext } from 'react';
import { Pressable, StyleSheet, View } from 'react-native';
import { getAnalytics, logEvent } from '@react-native-firebase/analytics';
import { AppText, Button, Card, Icon, IconButton, Message, ScreenContainer, ScreenHeader, useJustMoved } from '../components/ui';
import { NowPlayingContext } from '../context/NowPlayingContext';
import { SettingsContext } from '../context/SettingsContext';
import { SetupsContext } from '../context/SetupsContext';
import { TempoContext } from '../context/TempoContext';
import { Setup, settingsOf, setupInUse, tempoText, timerText, unbroken } from '../helpers/setups';
import { withSavedTempos } from '../helpers/tempo';
import { TrackObject } from '../helpers/types';
import { useSettingsNow, useTempoOf } from '../helpers/useSettingsNow';
import { useCurrentRoute } from '../navigation';
import { MAX_CONTENT_WIDTH, colors, radii, spacing } from '../theme';

const SAVE = 'Save the current settings';

/** The saved class setups, opened from a playlist. Tapping one uses it for that playlist. */
export const SetupsScreen = ({ route, navigation }: any) => {
    const { parent, tracks }: { parent: { id: string; name: string }; tracks: TrackObject[] } = route.params;
    const { setups, lastUsed, status, reload, setupUsed } = useContext(SetupsContext);
    const settings = useContext(SettingsContext);
    const { applySettings } = useContext(NowPlayingContext);
    const { allTempos } = useContext(TempoContext);
    const tempo = useTempoOf(parent.id);
    const now = useSettingsNow(tempo);
    // "Save" and "Done" lie over a setup, or over the button here: their second tap is not for those.
    const justBack = useJustMoved(useCurrentRoute() ?? '');
    const lastId = lastUsed[parent.id];
    const inUse = setupInUse(setups, now, lastId);

    const load = (setup: Setup) => {
        const change = settingsOf(setup);
        const { tempoMode, tempoPattern, bpmRange, dance, danceBars, danceHalfDouble, timerMode, autoSkipTime, restPattern, afterRest } = change;
        settings.setTempoMode(tempoMode);
        if (tempoPattern) settings.setTempoPattern(tempoPattern);
        if (bpmRange !== undefined) settings.setBpmRange(bpmRange);
        if (dance) settings.setDance(dance);
        if (danceBars !== undefined) settings.setDanceBars(danceBars);
        if (danceHalfDouble !== undefined) settings.setDanceHalfDouble(danceHalfDouble);
        settings.setTimerMode(timerMode);
        if (autoSkipTime !== undefined) settings.setAutoSkipTime(autoSkipTime);
        if (restPattern) settings.setRestPattern(restPattern);
        if (afterRest) settings.setAfterRest(afterRest);
        // What plays after the track that is on comes from this playlist from
        // now on, as after any choice of tempo on it. The tempos may have come
        // since this screen was opened.
        applySettings({ ...settings, ...change }, {
            tempo: setup.tempo.mode === 'single' ? setup.tempo.tempo : tempo,
            source: { ...parent, tracks: withSavedTempos(tracks, allTempos) },
        });
        setupUsed(setup.id, parent.id);
        logEvent(getAnalytics(), 'load_setup');
        navigation.goBack();
    };
    const save = () => navigation.navigate('SaveSetup', { parent });

    const header = <ScreenHeader title="Setups" variant="compact" onBack={() => navigation.goBack()} backLabel="Back to the tracks" />;

    if (status !== 'ready' || setups.length === 0) {
        return (
            <ScreenContainer scroll={false} padded={false} header={header}>
                {status === 'ready' && (
                    <Message
                        icon="bookmark-outline"
                        title="Change class in two taps"
                        text="Set the tempo and the timer for a class, then save them here under a name. Next time, tap the name."
                        action={SAVE}
                        onAction={save}
                    />
                )}
                {status === 'failed' && (
                    <Message
                        icon="alert-outline"
                        warning
                        title="Couldn't read your setups"
                        text="Nothing has been deleted."
                        action="Try again"
                        onAction={reload}
                    />
                )}
            </ScreenContainer>
        );
    }

    return (
        <View pointerEvents={justBack ? 'none' : 'auto'} style={styles.screen}>
            <ScreenContainer
                header={header}
                footer={(
                    <View style={styles.footer}>
                        <Button title={SAVE} icon="plus" onPress={save} />
                    </View>
                )}
                contentStyle={styles.content}
            >
                <AppText variant="line" color="textMuted" style={styles.intro}>Tap one to use it. The music plays on.</AppText>
                {setups.map((setup) => {
                    const used = setup === inUse;
                    const last = !used && setup.id === lastId;
                    const texts = [tempoText(setup.tempo), timerText(setup.timer)];
                    return (
                        <Card key={setup.id} style={[styles.setup, used && styles.used]}>
                            <Pressable
                                onPress={() => load(setup)}
                                accessibilityRole="button"
                                accessibilityLabel={[setup.name, ...(used ? ['in use'] : []), ...texts, ...(last ? ['last used with this playlist'] : [])].join(', ')}
                                accessibilityHint="Uses this setup"
                                accessibilityState={{ selected: used }}
                                style={({ pressed }) => [styles.load, pressed && styles.pressed]}
                            >
                                <View style={styles.name}>
                                    <AppText variant="headerTitle" style={styles.shrink}>{setup.name}</AppText>
                                    {used && (
                                        <View style={styles.mark}>
                                            <Icon name="check" size={18} color="link" />
                                            <AppText variant="label" color="link">In use</AppText>
                                        </View>
                                    )}
                                </View>
                                {texts.map(text => <AppText key={text} variant="secondary" color="textMuted" style={styles.text}>{unbroken(text)}</AppText>)}
                                {last && <AppText variant="label" style={styles.last}>Last used with this playlist</AppText>}
                            </Pressable>
                            <IconButton
                                icon="pencil-outline"
                                iconSize={22}
                                color="textMuted"
                                label={`Change ${setup.name}`}
                                size={52}
                                onPress={() => navigation.navigate('ChangeSetup', { parent, id: setup.id })}
                                style={styles.edit}
                            />
                        </Card>
                    );
                })}
            </ScreenContainer>
        </View>
    );
};

const styles = StyleSheet.create({
    screen: { flex: 1 },
    content: { gap: spacing.sm, paddingHorizontal: spacing.lg },
    intro: { lineHeight: 22, marginBottom: spacing.sm, marginHorizontal: spacing.xs },
    // The border is there on all of them, so that none is larger than the others.
    setup: { borderColor: colors.raised, borderWidth: 2, flexDirection: 'row', overflow: 'hidden', paddingHorizontal: 0, paddingVertical: 0 },
    used: { borderColor: colors.link },
    load: { borderRadius: radii.control, flex: 1, minHeight: 72, paddingLeft: 14, paddingVertical: spacing.md },
    name: { alignItems: 'center', columnGap: 10, flexDirection: 'row', flexWrap: 'wrap' },
    shrink: { flexShrink: 1 },
    mark: { alignItems: 'center', columnGap: spacing.xs, flexDirection: 'row' },
    text: { lineHeight: 20, marginTop: 2 },
    last: { marginTop: spacing.xs },
    // All of the height at that end of the card.
    edit: { alignSelf: 'stretch', height: undefined },
    footer: {
        alignSelf: 'center',
        maxWidth: MAX_CONTENT_WIDTH,
        paddingBottom: spacing.sm,
        paddingHorizontal: spacing.lg,
        paddingTop: spacing.sm,
        width: '100%',
    },
    pressed: { opacity: 0.6 },
});
