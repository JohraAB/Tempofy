import React, { useContext, useEffect, useState } from 'react';
import { Platform, Pressable, StyleSheet, View } from 'react-native';
import { AppText, Button, Card, Icon, ScreenContainer, ScreenHeader, SectionHeading, SegmentedControl } from '../components/ui';
import { RemoteContext } from '../context/RemoteContext';
import { REMOTE_ACTIONS, REMOTE_STEPS, RemoteAction, buttonName, buttonsFor } from '../helpers/remote';
import { useRemoteKeys } from '../helpers/remoteKeys';
import { colors, spacing } from '../theme';

/** This long without a press, and something may be wrong. */
export const SILENCE_MS = 10000;

const ACTIONS: Record<RemoteAction, string> = {
    faster: 'Faster',
    slower: 'Slower',
    next: 'Next track',
    playPause: 'Pause and play',
};

const STEPS = REMOTE_STEPS.map(step => ({ value: step, label: `${step} BPM`, tone: 'light' as const }));

/** Android has the media buttons; on iPhone and iPad they go to the app that makes the sound. */
const media = Platform.OS === 'android';
const isMedia = (key: string) => ['next', 'previous'].includes(key);

/** Which button of the remote does what. While it is open a press changes nothing but this. */
export const RemoteScreen = ({ navigation }: any) => {
    const { step, setStep, buttons, assign, resetButtons } = useContext(RemoteContext);
    /** The action that waits for its button. */
    const [choosing, setChoosing] = useState<RemoteAction | null>(null);
    /** The button that was pressed last. */
    const [got, setGot] = useState<string | null>(null);
    const [silent, setSilent] = useState(false);

    // Another screen on top of this one has nothing to do with it.
    const [open, setOpen] = useState(true);
    useEffect(() => {
        const unsubscribes = [
            navigation.addListener('focus', () => setOpen(true)),
            navigation.addListener('blur', () => setOpen(false)),
        ];
        return () => unsubscribes.forEach(unsubscribe => unsubscribe());
    }, [navigation]);

    useRemoteKeys(null, open, ({ key, down }) => {
        if (!down) return;
        if (choosing) assign(choosing, key);
        setChoosing(null);
        setSilent(false);
        setGot(key);
    });

    useEffect(() => {
        if (got !== null && choosing === null) return;
        const timer = setTimeout(() => setSilent(true), SILENCE_MS);
        return () => clearTimeout(timer);
    }, [got, choosing]);

    const choose = (action: RemoteAction) => {
        setSilent(false);
        setChoosing(action);
    };

    const status = () => {
        if (silent) {
            return {
                title: 'Nothing came',
                text: media
                    ? 'Is the remote connected under Bluetooth? If the music skipped or paused, the remote works, but only with Spotify. It can’t change the tempo here.'
                    : 'Is the remote connected under Bluetooth? If the music skipped or paused, the remote works, but only with Spotify. It can’t change the tempo on iPhone or iPad.',
            };
        }
        if (choosing) {
            return { title: `Press the button for ${ACTIONS[choosing]}`, text: `The next button you press on the remote is ${ACTIONS[choosing]}.` };
        }
        if (got !== null) {
            const action = buttons[got];
            return { title: buttonName(got), text: action ? `Tempofy got it. It means ${ACTIONS[action]}.` : 'Tempofy got it. It does nothing yet: choose below what it does.' };
        }
        return { title: 'Press a button on your remote', text: 'Connect it first, under Bluetooth in the settings of your phone or tablet.' };
    };
    const { title, text } = status();

    return (
        <ScreenContainer
            header={<ScreenHeader title="Remote control" variant="compact" onBack={() => navigation.goBack()} />}
            contentStyle={styles.content}
        >
            <Card style={styles.status}>
                <View accessible accessibilityLiveRegion="polite" style={styles.said}>
                    <View style={styles.title}>
                        {got !== null && !choosing && !silent && <Icon name="check" color="link" />}
                        <AppText variant="trackTitle" color={silent ? 'warning' : 'text'} style={styles.shrink}>{title}</AppText>
                    </View>
                    <AppText variant="line" color="textMuted">{text}</AppText>
                </View>
                {choosing && <Button title="Cancel" variant="tonal" size="compact" onPress={() => { setChoosing(null); setSilent(false); }} style={styles.cancel} />}
            </Card>

            <SectionHeading title="What the buttons do" style={styles.heading} />
            <Card style={styles.card}>
                {REMOTE_ACTIONS.map((action, index) => {
                    const keys = buttonsFor(buttons, action).filter(key => media || !isMedia(key)).map(buttonName);
                    const names = keys.length > 0 ? keys.join(', ') : 'No button';
                    const waits = choosing === action;
                    return (
                        <Pressable
                            key={action}
                            onPress={() => choose(action)}
                            accessibilityRole="button"
                            accessibilityLabel={`${ACTIONS[action]}, ${names}`}
                            accessibilityHint="Waits for the button on the remote that is to do this"
                            style={({ pressed }) => [styles.row, index > 0 && styles.divided, pressed && styles.pressed]}
                        >
                            <View style={styles.grow}>
                                <AppText variant="rowTitle">{ACTIONS[action]}</AppText>
                                <AppText variant="secondary" color={waits ? 'link' : 'textMuted'}>{waits ? 'Press the button now…' : names}</AppText>
                            </View>
                            <Icon name="chevron-right" size={20} />
                        </Pressable>
                    );
                })}
            </Card>
            <Button title="Reset the buttons" variant="quiet" size="compact" onPress={() => { setChoosing(null); resetButtons(); }} style={styles.reset} />

            <SectionHeading title="One press" style={styles.heading} />
            <SegmentedControl
                label="How much one press changes the tempo"
                options={STEPS}
                value={step}
                onChange={setStep}
            />

            <AppText variant="secondary" color="textMuted" style={styles.note}>
                {media
                    ? 'Next and Previous of a media remote work here, and so do those of a headset with a cable. Bluetooth headsets and speakers go on controlling Spotify.'
                    : 'A remote for music (play, next, volume) controls Spotify itself on iPhone and iPad. Tempofy can’t receive it. For faster and slower, use a page turner or a presenter that works as a keyboard. The keyboard on the screen stays away while it is connected.'}
                {' The remote works while Tempofy is on the screen. With a tempo pattern, faster and slower move all its tempos, by 5 BPM or more. With a dance, they go one bar a minute at a time.'}
            </AppText>
        </ScreenContainer>
    );
};

const styles = StyleSheet.create({
    content: { paddingBottom: spacing.xl, paddingHorizontal: spacing.lg },
    status: { gap: spacing.sm, justifyContent: 'center', marginTop: spacing.sm, minHeight: 124 },
    said: { gap: 6 },
    title: { alignItems: 'center', flexDirection: 'row', gap: spacing.sm },
    shrink: { flexShrink: 1 },
    cancel: { alignSelf: 'flex-start' },
    heading: { marginTop: spacing.sm, paddingBottom: 6, paddingHorizontal: spacing.xs },
    card: { paddingVertical: 0 },
    row: { alignItems: 'center', columnGap: spacing.sm, flexDirection: 'row', minHeight: 64, paddingVertical: 10 },
    grow: { flex: 1, gap: 2 },
    divided: { borderTopColor: colors.border, borderTopWidth: 1 },
    pressed: { opacity: 0.6 },
    reset: { alignSelf: 'flex-start', paddingHorizontal: spacing.xs },
    note: { marginTop: spacing.md, paddingHorizontal: spacing.xs },
});
