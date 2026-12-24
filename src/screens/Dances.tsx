import React, { useContext } from 'react';
import { Pressable, StyleSheet, View } from 'react-native';
import { getAnalytics, logEvent } from '@react-native-firebase/analytics';
import { DANCE_NOTE } from '../components/DanceControls';
import { AppText, Card, Icon, ScreenContainer, ScreenHeader, SectionHeading } from '../components/ui';
import { SettingsContext } from '../context/SettingsContext';
import { DANCES, DANCE_SOURCE, Dance, danceWindow, danceWindows, windowText } from '../helpers/dances';
import { countOf } from '../helpers/format';
import { filterByWindows } from '../helpers/trackSelection';
import { TrackObject } from '../helpers/types';
import { colors, spacing } from '../theme';

const GROUPS = ['Standard', 'Latin'] as const;

/** The dances with their tempos at competitions, and how many tracks of the playlist each has. */
export const DancesScreen = ({ route, navigation }: any) => {
    const { dance: chosen, setDance, setDanceBars, danceHalfDouble } = useContext(SettingsContext);
    const tracks: readonly TrackObject[] | undefined = route.params?.tracks;

    const choose = ({ id, bars }: Dance) => {
        setDance(id);
        // Also the way back from another tempo for the same dance.
        setDanceBars(bars[0]);
        logEvent(getAnalytics(), 'set_dance', { dance: id });
        navigation.goBack();
    };

    return (
        <ScreenContainer
            header={<ScreenHeader title="Choose a dance" variant="compact" onBack={() => navigation.goBack()} />}
            contentStyle={styles.content}
        >
            <AppText variant="line" color="textMuted" style={styles.note}>{`Bars a minute at competitions. ${DANCE_NOTE}${danceHalfDouble ? ' Tracks saved at half or double tempo are counted too.' : ''}`}</AppText>
            {GROUPS.map(group => (
                <View key={group} accessibilityRole="radiogroup" accessibilityLabel={group}>
                    <SectionHeading title={group} style={styles.heading} />
                    <Card style={styles.card}>
                        {DANCES.filter(dance => dance.group === group).map((dance, index) => {
                            const { id, name, bars } = dance;
                            const choice = { dance: id, bars: bars[0], halfDouble: danceHalfDouble };
                            const tempo = `${bars.join(' to ')} bars · ${windowText(danceWindow(choice))}`;
                            const count = tracks && countOf(filterByWindows(tracks, danceWindows(choice)).length, 'track');
                            const selected = id === chosen;
                            return (
                                <Pressable
                                    key={id}
                                    onPress={() => choose(dance)}
                                    accessibilityRole="radio"
                                    accessibilityState={{ checked: selected, selected }}
                                    accessibilityLabel={[name, tempo, count].filter(Boolean).join(', ')}
                                    style={({ pressed }) => [styles.row, index > 0 && styles.divided, pressed && styles.pressed]}
                                >
                                    <View style={styles.check}>{selected && <Icon name="check" size={22} color="link" />}</View>
                                    <View style={styles.text}>
                                        <AppText variant="headerTitle" color={selected ? 'link' : 'text'}>{name}</AppText>
                                        <AppText variant="secondary" color="textMuted">{tempo}</AppText>
                                    </View>
                                    {count && <AppText variant="secondary" color="textMuted">{count}</AppText>}
                                </Pressable>
                            );
                        })}
                    </Card>
                </View>
            ))}
            <AppText variant="secondary" color="textMuted" style={styles.source}>{DANCE_SOURCE}</AppText>
        </ScreenContainer>
    );
};

const styles = StyleSheet.create({
    content: { paddingHorizontal: spacing.lg },
    note: { lineHeight: 22, marginHorizontal: spacing.xs },
    heading: { marginTop: spacing.sm, paddingBottom: 6, paddingHorizontal: spacing.xs },
    card: { paddingHorizontal: spacing.md, paddingVertical: 0 },
    row: { alignItems: 'center', columnGap: spacing.sm, flexDirection: 'row', minHeight: 60, paddingVertical: spacing.sm },
    divided: { borderTopColor: colors.border, borderTopWidth: 1 },
    check: { width: 22 },
    text: { flex: 1 },
    source: { lineHeight: 20, margin: spacing.md },
    pressed: { opacity: 0.6 },
});
