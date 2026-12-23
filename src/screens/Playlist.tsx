import React, { useCallback, useContext, useEffect, useMemo, useRef, useState } from 'react';
import { SectionList, StyleSheet, View, useWindowDimensions } from 'react-native';
import { PlaylistListItem } from '../components/PlaylistListItem';
import {
    AppText,
    Button,
    Icon,
    IconButton,
    IconName,
    ScreenContainer,
    ScreenHeader,
    SearchField,
    SectionHeading,
    SkeletonRow,
    SortChip,
    useOwnHeader,
} from '../components/ui';
import { AppContext } from '../context/SpotifyContext';
import { getUserPlaylists } from '../helpers/data';
import { Playlist, PlaylistSort, buildPlaylistSections } from '../helpers/playlists';
import { usePinnedPlaylists } from '../helpers/usePinnedPlaylists';
import { codeOf } from '../spotify/errors';
import { statusOf } from '../spotify/webApi';
import { colors, radii, spacing } from '../theme';

const SORTS: { value: PlaylistSort; label: string }[] = [
    { value: 'spotify', label: 'Spotify order' },
    { value: 'name', label: 'A to Z' },
    { value: 'tracks', label: 'Most tracks' },
];

const SKELETON_WIDTHS = [180, 140, 200, 120, 168, 150, 190, 130];

type Load =
    | { status: 'loading' }
    | { status: 'failed'; message: string }
    | { status: 'loaded'; items: Playlist[] };

/** What to tell the user. The connection is only blamed when Spotify and its sign-in were not reached at all. */
const describeFailure = (err: unknown): string => {
    const status = statusOf(err);
    if (status !== undefined) {
        return `Spotify answered with an error (${status}). Wait a moment and try again. You're still signed in to Spotify.`;
    }
    if (codeOf(err) === 'TOKEN_SWAP_FAILED') {
        return "Tempofy couldn't renew its access to Spotify. Wait a moment and try again. You're still signed in to Spotify.";
    }
    return "Check your internet connection and try again. You're still signed in to Spotify.";
};

export const PlaylistScreen = ({ navigation }: any) => {
    const { isConnected, api, user, setUserPressedConnected } = useContext(AppContext);
    const [load, setLoad] = useState<Load>({ status: 'loading' });
    const [query, setQuery] = useState('');
    const [sort, setSort] = useState<PlaylistSort>('spotify');
    const { pinnedIds, togglePin } = usePinnedPlaylists(user.id);
    useOwnHeader(navigation);

    // The answer to an older request is dropped: another one was made since,
    // or the session it belongs to is over.
    const requestRef = useRef(0);

    const fetchItems = useCallback(async () => {
        requestRef.current += 1;
        const request = requestRef.current;
        setLoad({ status: 'loading' });
        let result: Load;
        try {
            result = { status: 'loaded', items: await getUserPlaylists(api) };
        } catch (err) {
            result = { status: 'failed', message: describeFailure(err) };
        }
        if (request === requestRef.current) {
            setLoad(result);
        }
    }, [api]);

    useEffect(() => {
        if (!isConnected) return;
        fetchItems();
        return () => {
            requestRef.current += 1;
        };
    }, [isConnected, fetchItems]);

    // A session that started offline is signed in before Spotify can be
    // reached, and the first fetch fails. The profile arriving means requests
    // work again, so a failed fetch is tried again then.
    const failed = load.status === 'failed';
    useEffect(() => {
        if (user.id && failed) {
            fetchItems();
        }
        // Only when the profile arrives, not when a fetch fails after it.
        // eslint-disable-next-line react-hooks/exhaustive-deps
    }, [user.id]);

    const items = load.status === 'loaded' ? load.items : undefined;
    const sections = useMemo(
        () => buildPlaylistSections(items ?? [], { query, sort, pinnedIds }),
        [items, query, sort, pinnedIds],
    );

    const openPlaylist = (item: Playlist) => navigation.navigate('Tracks', { parent: item });
    // In landscape, or with large text, the search field and the sort buttons
    // would leave little room for the list, so they scroll away with it.
    const { height, fontScale } = useWindowDimensions();
    const roomy = height >= 560 && fontScale <= 1.5;
    const loading = isConnected && load.status === 'loading';
    const listShown = isConnected && items !== undefined && items.length > 0;

    const search = <SearchField value={query} onChangeText={setQuery} placeholder="Search playlists" style={styles.search} />;
    const sorts = (
        <View accessibilityRole="radiogroup" accessibilityLabel="Sort playlists" style={styles.sorts}>
            {SORTS.map(({ value, label }) => (
                <SortChip key={value} label={label} selected={sort === value} onPress={() => setSort(value)} />
            ))}
        </View>
    );

    const body = () => {
        if (!isConnected) {
            return (
                <Message
                    icon="playlist-music-outline"
                    title="Connect Spotify to see your playlists"
                    text="Tempofy plays the playlists you have in Spotify."
                    action="Connect Spotify"
                    onAction={() => setUserPressedConnected(true)}
                />
            );
        }
        if (load.status === 'loading') {
            return (
                <View style={styles.skeleton}>
                    <SectionHeading title="Loading your playlists from Spotify" />
                    {SKELETON_WIDTHS.map((width, index) => (
                        <SkeletonRow key={width} titleWidth={width} opacity={Math.max(0.2, 1 - index * 0.11)} />
                    ))}
                </View>
            );
        }
        if (load.status === 'failed') {
            return (
                <Message
                    icon="alert-outline"
                    warning
                    title="Couldn't load your playlists"
                    text={load.message}
                    action="Try again"
                    onAction={fetchItems}
                />
            );
        }
        if (load.items.length === 0) {
            return (
                <Message
                    icon="playlist-music-outline"
                    title="No playlists yet"
                    text="Make or follow a playlist in Spotify, then load the list again."
                    action="Load again"
                    onAction={fetchItems}
                />
            );
        }
        return (
            <SectionList
                testID="playlists"
                sections={sections}
                keyExtractor={(item) => item.id}
                keyboardShouldPersistTaps="handled"
                keyboardDismissMode="on-drag"
                stickySectionHeadersEnabled={false}
                style={styles.list}
                contentContainerStyle={styles.listContent}
                ListHeaderComponent={roomy ? null : <>{search}{sorts}</>}
                renderSectionHeader={({ section }) => <SectionHeading title={section.title} />}
                renderItem={({ item }) => (
                    <PlaylistListItem
                        item={item}
                        pinned={pinnedIds.includes(item.id)}
                        onPress={openPlaylist}
                        onTogglePin={() => togglePin(item.id)}
                    />
                )}
                ListEmptyComponent={
                    <View style={styles.noMatch}>
                        <AppText color="textMuted" align="center" accessibilityLiveRegion="polite">
                            No playlists match “{query.trim()}”.
                        </AppText>
                        <Button title="Clear search" variant="quiet" onPress={() => setQuery('')} />
                    </View>
                }
            />
        );
    };

    return (
        <ScreenContainer
            scroll={false}
            padded={false}
            header={
                <ScreenHeader
                    title="Playlists"
                    onBack={navigation.canGoBack() ? () => navigation.goBack() : undefined}
                    actions={<IconButton icon="tune-variant" label="Settings" onPress={() => navigation.navigate('Settings')} />}
                />
            }
        >
            {roomy && (loading || listShown) && search}
            {roomy && listShown && sorts}
            {body()}
        </ScreenContainer>
    );
};

interface MessageProps {
    icon: IconName;
    warning?: boolean;
    title: string;
    text: string;
    action: string;
    onAction: () => void;
}

/** One message in the middle of the screen, with one thing to do about it. */
const Message = ({ icon, warning = false, title, text, action, onAction }: MessageProps) => (
    <ScreenContainer edges={[]} contentStyle={styles.message}>
        <View style={styles.messageIcon}>
            <Icon name={icon} size={28} color={warning ? 'warning' : 'link'} />
        </View>
        <AppText variant="trackTitle" heading align="center" style={styles.messageTitle}>{title}</AppText>
        <AppText variant="line" color="textMuted" align="center" style={styles.messageText}>{text}</AppText>
        <Button title={action} size="medium" onPress={onAction} style={styles.messageAction} />
    </ScreenContainer>
);

const styles = StyleSheet.create({
    search: { marginHorizontal: spacing.lg, marginTop: spacing.sm },
    sorts: { flexDirection: 'row', flexWrap: 'wrap', gap: spacing.sm, paddingHorizontal: spacing.lg, paddingTop: spacing.md },
    list: { flex: 1 },
    listContent: { paddingBottom: spacing.sm, paddingTop: spacing.xs },
    skeleton: { flex: 1, marginTop: spacing.md, overflow: 'hidden' },
    noMatch: { alignItems: 'center', gap: spacing.sm, padding: spacing.xl },
    message: { alignItems: 'center', justifyContent: 'center', paddingBottom: 80, paddingHorizontal: spacing.xxl },
    messageIcon: {
        alignItems: 'center',
        backgroundColor: colors.raised,
        borderRadius: radii.card,
        height: 56,
        justifyContent: 'center',
        width: 56,
    },
    messageTitle: { marginTop: 20 },
    messageText: { lineHeight: 22, marginTop: spacing.sm },
    messageAction: { marginTop: spacing.xl },
});
