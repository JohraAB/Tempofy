import React, { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState } from 'react';
import { Alert } from 'react-native';
import AsyncStorage from '@react-native-async-storage/async-storage';
import {
    NO_TAGS,
    NO_TAG_VIEW,
    SavedTags,
    TagInfo,
    TagView,
    addTag as withTag,
    deleteTag as withoutTag,
    deleteUnusedTags,
    newTagProblem,
    parseTags,
    renameProblem,
    renameTag as withName,
    setTrackTag,
    tagIdsOf,
    viewTags,
} from '../helpers/tags';
import { sendChanges, watchTags } from '../helpers/tagsStore';
import { Changes, changesBetween, missingFrom, parseUnsent, serialiseWithUnsent, withChanges, withoutSent } from '../helpers/tagsSync';
import { TrackTags } from '../helpers/types';
import { AppContext } from './SpotifyContext';

// The user's tags, kept for each Spotify user: on the phone, so that they work
// without a network, and in Firebase, so that they are on all devices of the user.
// They stay in both when the user disconnects. Never put their names, or the
// tracks they are on, in analytics or in a log.

/** Where the tags of a user are kept on the phone. */
export const tagsKey = (userId: string) => `@tempofy:tags:${userId}`;

/** Changes that come right after each other are sent together. */
export const SEND_DELAY_MS = 1000;

/** Who was signed in last. The profile comes late, or not at all without a network, and class has begun by then. */
export const LAST_USER_KEY = '@tempofy:tags-user';

interface TagsContextValue {
    /** loading also while it is not known whose tags to show. failed: they are there, but could not be read. Nothing is saved over them then. */
    status: 'loading' | 'ready' | 'failed';
    /** The tags at the top in the order they were made, each followed by its sub tags. */
    tags: readonly TagInfo[];
    /** The tags that were put on a track. The same list as long as they do not change. */
    tagsOf: (trackId: string) => readonly TagInfo[];
    subTagsOf: (tagId: string) => readonly TagInfo[];
    tagOf: (tagId: string) => TagInfo | undefined;
    /** The full name of a tag, also of a deleted one; null when nothing is known of it. */
    nameOf: (tagId: string) => string | null;
    /** Whether the tag is not there (any more). False while the tags are not known. */
    isDeleted: (tagId: string) => boolean;
    /** By track id: its tags and those that they stand under, as the engine and `filterByStep` take them. */
    trackTags: TrackTags;
    /** By tag id: how many tracks have it or a sub tag of it, in all playlists together. A tag without tracks is not there. */
    counts: Readonly<Record<string, number>>;
    /** What goes when a tag is deleted: the tag, its sub tags, and how many tracks have one of them. */
    goesWith: (tagId: string) => { tags: readonly TagInfo[]; trackCount: number };
    /** Makes "Blues" or "Blues/Jazz", or gives the one that is there. Null when it can't: `newTagProblem` says why. */
    addTag: (name: string) => TagInfo | null;
    /** Changes a tag's own part of the name. Why it can't, or null when it is done. */
    renameTag: (tagId: string, name: string) => string | null;
    /** With its sub tags. Steps and setups are left as they are: they pass over a tag that is gone. */
    deleteTag: (tagId: string) => void;
    /** Deletes those of the tags that are on no track, except the ones in use. See `useUnusedTags`. */
    deleteUnused: (tagIds: readonly string[], inUse: ReadonlySet<string>) => void;
    setTag: (trackId: string, tagId: string, on: boolean) => void;
    reload: () => void;
}

const NONE: readonly TagInfo[] = [];
const noop = () => {};

export const TagsContext = createContext<TagsContextValue>({
    status: 'loading',
    tags: NONE,
    tagsOf: () => NONE,
    subTagsOf: () => NONE,
    tagOf: () => undefined,
    nameOf: () => null,
    isDeleted: () => false,
    trackTags: NO_TAG_VIEW.trackTags,
    counts: NO_TAG_VIEW.counts,
    goesWith: () => ({ tags: NONE, trackCount: 0 }),
    addTag: () => null,
    renameTag: () => null,
    deleteTag: noop,
    deleteUnused: noop,
    setTag: noop,
    reload: noop,
});

/** The tags of one user. */
interface Loaded {
    owner: string | null;
    status: TagsContextValue['status'];
    saved: SavedTags;
    view: TagView;
    /** What Firebase does not have yet. Null when that is not known, as on a phone that never sent any. */
    unsent: Changes | null;
}

const NOT_LOADED: Loaded = { owner: null, status: 'loading', saved: NO_TAGS, view: NO_TAG_VIEW, unsent: null };

const isEmpty = (changes: Changes) => Object.keys(changes).length === 0;

/** Whose tags to use: the user who is signed in, and until that is known the one who was last. */
const useOwner = (): string | null => {
    const { user, isConnected, restoring } = useContext(AppContext);
    const userId = user?.id || null;
    // At launch it takes a moment to know that somebody still is signed in, also without a network.
    const isSignedOut = !isConnected && !restoring;
    const [owner, setOwner] = useState<string | null>(null);
    if (isSignedOut) {
        // The next one to sign in may be somebody else.
        if (owner !== null) setOwner(null);
    } else if (isConnected && userId !== null && userId !== owner) {
        setOwner(userId);
    }

    // What is stored follows, once it is known who is signed in, or that nobody is.
    const storedRef = useRef<string | null | undefined>(undefined);
    useEffect(() => {
        if ((owner === null && !isSignedOut) || owner === storedRef.current) return;
        storedRef.current = owner;
        const store = async () => (owner === null ? AsyncStorage.removeItem(LAST_USER_KEY) : AsyncStorage.setItem(LAST_USER_KEY, owner));
        // Not stored: the tags come with the profile then, as for a new user.
        store().catch(noop);
    }, [owner, isSignedOut]);

    useEffect(() => {
        let mounted = true;
        AsyncStorage.getItem(LAST_USER_KEY).then((last) => {
            // Not when it turned out meanwhile that nobody is signed in.
            if (mounted && last && storedRef.current === undefined) setOwner(last);
        }, noop);
        return () => {
            mounted = false;
        };
    }, []);
    return owner;
};

/** The user's tags, for the screens that show and change them and for the engine. */
export const TagsContextProvider = ({ children }: { children: React.ReactNode }) => {
    const owner = useOwner();
    const [state, setState] = useState(NOT_LOADED);
    const [attempt, setAttempt] = useState(0);
    // What the changes start from: two can come before a render. Null until the tags of the owner were read.
    const loadedRef = useRef<Loaded | null>(null);
    // One write after the other, so that the last one is what stays.
    const writingRef = useRef<Promise<unknown>>(Promise.resolve());
    // Tells the exchange with Firebase that the user changed something.
    const onChangedRef = useRef(noop);

    /** Shows and stores tags that were changed here or on another device. False when they could not be stored. */
    const keep = useCallback((next: Loaded & { owner: string }): Promise<boolean> => {
        const isShown = next.saved === loadedRef.current?.saved;
        loadedRef.current = next;
        if (!isShown) setState(next);
        const written = writingRef.current
            .then(() => AsyncStorage.setItem(tagsKey(next.owner), serialiseWithUnsent(next.saved, next.unsent)))
            .then(() => true, () => false);
        writingRef.current = written;
        return written;
    }, []);

    useEffect(() => {
        if (owner === null) return;
        let current = true;
        // What was changed a moment ago is written before it is read again.
        writingRef.current.then(() => AsyncStorage.getItem(tagsKey(owner))).then(raw => ({ saved: parseTags(raw), unsent: parseUnsent(raw) })).catch(() => null).then((read) => {
            if (!current) return;
            const saved = read?.saved;
            const loaded: Loaded = saved
                ? { owner, status: 'ready', saved, view: viewTags(saved), unsent: read.unsent }
                : { ...NOT_LOADED, owner, status: 'failed' };
            loadedRef.current = saved ? loaded : null;
            setState(loaded);
        });
        return () => {
            current = false;
            loadedRef.current = null;
        };
    }, [owner, attempt]);

    // The exchange with Firebase, once the tags of the phone are there. What comes in
    // is shown with the changes that were not sent yet on top.
    const isReady = owner !== null && state.owner === owner && state.status === 'ready';
    useEffect(() => {
        if (owner === null || !isReady) return;
        let current = true;
        let heard = false;
        let sending = false;
        // Not tried again and again. The next change does, or the next start of the app.
        let refused = false;
        let timer: ReturnType<typeof setTimeout> | undefined;

        const send = () => {
            timer = undefined;
            const sent = loadedRef.current?.unsent;
            if (!current || !heard || sending || refused || !sent || isEmpty(sent)) return;
            sending = true;
            sendChanges(owner, sent).then(() => {
                sending = false;
                const now = loadedRef.current;
                if (!current || !now?.unsent) return;
                keep({ ...now, owner, unsent: withoutSent(now.unsent, sent) });
                send();
            }, () => {
                sending = false;
                refused = true;
            });
        };
        const sendSoon = () => {
            timer ??= setTimeout(send, SEND_DELAY_MS);
        };
        const stop = watchTags(owner, (stored) => {
            const now = loadedRef.current;
            if (!current || !now) return;
            heard = true;
            // Nothing there: all of it goes up, also when it was there before.
            const unsent = now.unsent === null || stored === null ? missingFrom(stored, now.saved) : now.unsent;
            const merged = withChanges(stored, unsent);
            const saved = isEmpty(changesBetween(now.saved, merged)) ? now.saved : merged;
            if (saved !== now.saved || unsent !== now.unsent) {
                keep({ ...now, owner, saved, unsent, view: saved === now.saved ? now.view : viewTags(saved, now.view) });
            }
            sendSoon();
        });
        onChangedRef.current = () => {
            refused = false;
            sendSoon();
        };
        return () => {
            current = false;
            clearTimeout(timer);
            onChangedRef.current = noop;
            stop();
        };
    }, [owner, isReady, keep]);

    const reload = useCallback(() => {
        setState(NOT_LOADED);
        setAttempt(count => count + 1);
    }, []);

    const commands = useMemo(() => {
        const change = (make: (old: SavedTags) => SavedTags): Loaded | null => {
            const before = loadedRef.current;
            if (!before?.owner) return null;
            const saved = make(before.saved);
            if (saved === before.saved) return before;
            const unsent = before.unsent && { ...before.unsent, ...changesBetween(before.saved, saved) };
            const next = { ...before, owner: before.owner, saved, view: viewTags(saved, before.view), unsent };
            keep(next).then((isStored) => {
                if (!isStored) Alert.alert('Not saved on the phone', 'The change to your tags may be lost when Tempofy closes. The phone may be full.');
            });
            onChangedRef.current();
            return next;
        };
        return {
            addTag: (name: string): TagInfo | null => {
                let id: string | undefined;
                const after = newTagProblem(name) === null ? change((old) => {
                    const made = withTag(old, name, tagIdsOf(loadedRef.current?.owner ?? ''));
                    id = made?.tag.id;
                    return made?.saved ?? old;
                }) : null;
                return after?.view.list.find(tag => tag.id === id) ?? null;
            },
            renameTag: (tagId: string, name: string): string | null => {
                const now = loadedRef.current;
                if (!now) return 'Your tags are not loaded.';
                const problem = renameProblem(now.saved, tagId, name);
                if (problem === null) change(old => withName(old, tagId, name));
                return problem;
            },
            deleteTag: (tagId: string) => {
                change(old => withoutTag(old, tagId));
            },
            deleteUnused: (tagIds: readonly string[], inUse: ReadonlySet<string>) => {
                change(old => deleteUnusedTags(old, tagIds, inUse));
            },
            setTag: (trackId: string, tagId: string, on: boolean) => {
                change(old => setTrackTag(old, trackId, tagId, on));
            },
        };
    }, [keep]);

    // Never those of the user before.
    const { status, saved, view } = state.owner === owner ? state : NOT_LOADED;
    const { gone } = saved;
    const value = useMemo<TagsContextValue>(() => {
        const { list, ofTrack, trackTags, counts } = view;
        const byId = new Map(list.map(tag => [tag.id, tag]));
        return {
            ...commands,
            reload,
            status,
            tags: list,
            trackTags,
            counts,
            tagsOf: trackId => ofTrack[trackId] ?? NONE,
            subTagsOf: tagId => list.filter(({ parent }) => parent === tagId),
            tagOf: tagId => byId.get(tagId),
            nameOf: tagId => byId.get(tagId)?.fullName ?? gone[tagId] ?? null,
            isDeleted: tagId => status === 'ready' && !byId.has(tagId),
            // A track with a sub tag counts for the tag above it, so that is all of them.
            goesWith: tagId => ({ tags: list.filter(({ id, parent }) => id === tagId || parent === tagId), trackCount: counts[tagId] ?? 0 }),
        };
    }, [commands, reload, status, view, gone]);

    return <TagsContext.Provider value={value}>{children}</TagsContext.Provider>;
};
