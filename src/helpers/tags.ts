import { TrackObject, TrackTags } from './types';

// The user's own tags on tracks. They are kept on the phone and in Firebase, for
// the Spotify user, and hold only track ids and the user's own words. A tag can stand under
// another, one level down: "Blues/Jazz". A track is tagged once, with the tag
// that was put on it; that Jazz is a kind of Blues is worked out here.

export interface Tag {
    id: string;
    /** Of a sub tag only its own part: "Jazz". */
    name: string;
    /** The id of the tag it stands under. */
    parent?: string;
    /** When it was made, in epoch ms: all devices show the tags in the same order. */
    made?: number;
}

export interface SavedTags {
    /** In the order they were made. */
    tags: Tag[];
    /** By Spotify track id: the ids of the tags that were put on it. */
    tracks: Record<string, string[]>;
    /** The full names of deleted tags, for the steps that still ask for them. */
    gone: Record<string, string>;
}

export const NO_TAGS: SavedTags = { tags: [], tracks: {}, gone: {} };

/** Of each part of a name. */
export const MAX_TAG_LENGTH = 20;

const SLASH = '/';

// ---- Names ------------------------------------------------------------------

const plainName = (name: string) => name.trim().normalize('NFC').toLocaleLowerCase();

/** The parts of a name that was written. A "#" in front and spaces around the parts do not count. */
const partsOf = (text: string): string[] => text.trim().replace(/^#+/, '').split(SLASH).map(part => part.trim());

/** Why a part can't be used, or null. */
const partProblem = (part: string): string | null => {
    if (part === '') return 'Write a name first.';
    return part.length > MAX_TAG_LENGTH ? `A name has at most ${MAX_TAG_LENGTH} characters.` : null;
};

/** Why no tag can be made of what was written, or null when one can. */
export const newTagProblem = (text: string): string | null => {
    const parts = partsOf(text);
    if (parts.length > 2) return 'A tag can have one slash only, as in Blues/Jazz.';
    if (parts.length === 2 && parts.includes('')) return 'Write a name on both sides of the slash.';
    return parts.map(partProblem).find(problem => problem !== null) ?? null;
};

const siblingNamed = (tags: readonly Tag[], name: string, parent: string | undefined): Tag | undefined => (
    tags.find(tag => tag.parent === parent && plainName(tag.name) === plainName(name))
);

/** The tag that is there already under a name, or undefined. */
export const tagNamed = (tags: readonly Tag[], text: string): Tag | undefined => {
    const [first, second] = partsOf(text);
    const top = siblingNamed(tags, first, undefined);
    if (second === undefined) return top;
    return top && siblingNamed(tags, second, top.id);
};

const fullName = (tags: readonly Tag[], { name, parent }: Tag): string => {
    const above = parent === undefined ? undefined : tags.find(({ id }) => id === parent);
    return above ? `${above.name}${SLASH}${name}` : name;
};

/** Why a tag can't have a new name, or null when it can. Only its own part changes. */
export const renameProblem = ({ tags }: SavedTags, id: string, text: string): string | null => {
    const tag = tags.find(other => other.id === id);
    if (!tag) return 'This tag is deleted.';
    const parts = partsOf(text);
    if (parts.length > 1) return 'A slash can’t be used here.';
    const twin = siblingNamed(tags, parts[0], tag.parent);
    return partProblem(parts[0]) ?? (twin && twin !== tag ? `You already have a tag called ${fullName(tags, twin)}.` : null);
};

// ---- Changes ----------------------------------------------------------------

/** Two numbers of 32 bits from a text (cyrb53). Not a secret: it only has to be the same everywhere. */
const hash = (text: string): string => {
    let a = 0xdeadbeef;
    let b = 0x41c6ce57;
    for (let index = 0; index < text.length; index++) {
        const code = text.charCodeAt(index);
        a = Math.imul(a ^ code, 2654435761);
        b = Math.imul(b ^ code, 1597334677);
    }
    a = Math.imul(a ^ (a >>> 16), 2246822507) ^ Math.imul(b ^ (b >>> 13), 3266489909);
    b = Math.imul(b ^ (b >>> 16), 2246822507) ^ Math.imul(a ^ (a >>> 13), 3266489909);
    return `${(b >>> 0).toString(36)}-${(a >>> 0).toString(36)}`;
};

/**
 * The ids for the tags of a user. "Blues" that is made on two devices, before
 * they know of each other, is one tag. Steps and setups are kept per phone, so
 * another user on it gets other ids.
 */
export const tagIdsOf = (userId: string) => (name: string): string => `tag-${hash(`${userId}/${plainName(name)}`)}`;

/** Now, and after all others, also when two are made at once or a clock is wrong. */
const nextMade = (tags: readonly Tag[]): number => tags.reduce((latest, { made = 0 }) => Math.max(latest, made + 1), Date.now());

/**
 * Makes a tag, and the one it stands under when that is not there. A name that
 * exists gives the tag that has it. Null when the name can't be used: see
 * `newTagProblem`.
 */
export const addTag = (saved: SavedTags, text: string, makeId = tagIdsOf('')): { saved: SavedTags; tag: Tag } | null => {
    if (newTagProblem(text) !== null) return null;
    let next = saved;
    let tag: Tag | undefined;
    for (const name of partsOf(text)) {
        const above: Tag | undefined = tag;
        const parent = above?.id;
        tag = siblingNamed(next.tags, name, parent);
        if (!tag) {
            let id = makeId(above ? `${above.name}${SLASH}${name}` : name);
            const { tags, gone } = next;
            while (id in gone || tags.some(other => other.id === id)) id += 'x';
            tag = { id, name, ...(parent !== undefined && { parent }), made: nextMade(next.tags) };
            next = { ...next, tags: [...tags, tag] };
        }
    }
    return tag ? { saved: next, tag } : null;
};

/** Gives a tag another name. Nothing changes when that can't be: see `renameProblem`. */
export const renameTag = (saved: SavedTags, id: string, text: string): SavedTags => {
    const [name] = partsOf(text);
    if (renameProblem(saved, id, text) !== null || saved.tags.find(tag => tag.id === id)?.name === name) return saved;
    return { ...saved, tags: saved.tags.map(tag => (tag.id === id ? { ...tag, name } : tag)) };
};

/** A tag and its sub tags: what goes when it is deleted. */
const withSubTags = (tags: readonly Tag[], id: string): Tag[] => tags.filter(tag => tag.id === id || tag.parent === id);

/** Deletes a tag and its sub tags, also from the tracks. Their names are kept in `gone`. */
export const deleteTag = (saved: SavedTags, id: string): SavedTags => {
    const going = withSubTags(saved.tags, id);
    if (going.length === 0) return saved;
    const ids = new Set(going.map(tag => tag.id));
    const tracks = Object.entries(saved.tracks).flatMap(([track, on]): [string, string[]][] => {
        const left = on.filter(tag => !ids.has(tag));
        return left.length === 0 ? [] : [[track, left.length === on.length ? on : left]];
    });
    return {
        tags: saved.tags.filter(tag => !ids.has(tag.id)),
        tracks: Object.fromEntries(tracks),
        gone: { ...saved.gone, ...Object.fromEntries(going.map(tag => [tag.id, fullName(saved.tags, tag)])) },
    };
};

/**
 * Deletes those of the tags that are on no track any more, and the tag above when
 * that has nothing else either. Not one that is in use, or that has sub tags.
 */
export const deleteUnusedTags = (saved: SavedTags, ids: readonly string[], inUse: ReadonlySet<string>): SavedTags => {
    const parents = saved.tags.flatMap(({ id, parent }) => (parent !== undefined && ids.includes(id) ? [parent] : []));
    // Sub tags first, so that the one above can follow.
    const inOrder = [...ids.filter(id => !parents.includes(id)), ...parents];
    return inOrder.reduce((left, id) => {
        const isNeeded = inUse.has(id) || left.tags.some(({ parent }) => parent === id) || Object.values(left.tracks).some(on => on.includes(id));
        return isNeeded ? left : deleteTag(left, id);
    }, saved);
};

/** Puts a tag on a track, or takes it off. A track without tags has no entry. */
export const setTrackTag = (saved: SavedTags, trackId: string, tagId: string, on: boolean): SavedTags => {
    const before = saved.tracks[trackId] ?? [];
    if (trackId === '' || before.includes(tagId) === on || !saved.tags.some(({ id }) => id === tagId)) return saved;
    const { [trackId]: _, ...others } = saved.tracks;
    const after = on ? [...before, tagId] : before.filter(id => id !== tagId);
    return { ...saved, tracks: after.length === 0 ? others : { ...saved.tracks, [trackId]: after } };
};

// ---- For the screens and the engine -----------------------------------------

/** A tag as the screens show it. */
export interface TagInfo {
    id: string;
    /** "Blues/Jazz". On chips, in steps and in setups. */
    fullName: string;
    /** "Jazz". Where it stands under its parent, and where it is renamed. */
    name: string;
    /** The id of the tag it stands under, or null. */
    parent: string | null;
    /** 1 for a sub tag, else 0. */
    depth: 0 | 1;
}

/** Everything that follows from the saved tags. What did not change is the same object as before, so that a row of a long list is not drawn again. */
export interface TagView {
    /** The tags at the top in the order they were made, each followed by its sub tags. */
    list: readonly TagInfo[];
    /** By track id: the tags that were put on it, in the order of `list`. */
    ofTrack: Readonly<Record<string, readonly TagInfo[]>>;
    /** By track id: its tags and those that they stand under. For the engine and for `filterByStep`. */
    trackTags: TrackTags;
    /** By tag id: how many tracks have it or a sub tag of it. */
    counts: Readonly<Record<string, number>>;
}

const sameItems = (a: readonly unknown[] | undefined, b: readonly unknown[]): boolean => (
    a !== undefined && a.length === b.length && a.every((item, index) => item === b[index])
);

/** `next`, with every list in it that is as it was before being that very list. */
const keepSame = <T>(before: Readonly<Record<string, readonly T[]>>, next: Record<string, readonly T[]>): Readonly<Record<string, readonly T[]>> => {
    const keys = Object.keys(next);
    keys.forEach((key) => {
        if (sameItems(before[key], next[key])) next[key] = before[key];
    });
    return keys.length === Object.keys(before).length && keys.every(key => next[key] === before[key]) ? before : next;
};

/** How many of the tracks have each tag, by tag id. Only among `within` when that is given, such as the tracks of a playlist. */
export const countTags = (trackTags: TrackTags, within?: readonly Pick<TrackObject, 'id'>[]): Record<string, number> => {
    const counts: Record<string, number> = {};
    const lists = within ? within.map(({ id }) => trackTags[id] ?? []) : Object.values(trackTags);
    lists.forEach(tags => tags.forEach((tag) => {
        counts[tag] = (counts[tag] ?? 0) + 1;
    }));
    return counts;
};

export const viewTags = ({ tags, tracks }: SavedTags, before?: TagView): TagView => {
    const known = new Map(before?.list.map(info => [info.id, info]));
    const list = tags.filter(({ parent }) => parent === undefined)
        .flatMap(top => [top, ...tags.filter(({ parent }) => parent === top.id)])
        .map((tag): TagInfo => {
            const old = known.get(tag.id);
            const name = fullName(tags, tag);
            // A tag never gets another parent.
            return old?.fullName === name ? old : { id: tag.id, fullName: name, name: tag.name, parent: tag.parent ?? null, depth: tag.parent === undefined ? 0 : 1 };
        });
    const infos = new Map(list.map((info, index) => [info.id, { info, index }]));
    const ofTrack: Record<string, readonly TagInfo[]> = {};
    const trackTags: Record<string, readonly string[]> = {};
    Object.entries(tracks).forEach(([track, ids]) => {
        const on = ids.flatMap(id => infos.get(id) ?? []).sort((a, b) => a.index - b.index).map(({ info }) => info);
        ofTrack[track] = on;
        trackTags[track] = [...new Set(on.flatMap(({ id, parent }) => (parent === null ? [id] : [parent, id])))];
    });
    const all = keepSame(before?.trackTags ?? {}, trackTags);
    return {
        list: before && sameItems(before.list, list) ? before.list : list,
        ofTrack: keepSame(before?.ofTrack ?? {}, ofTrack),
        trackTags: all,
        counts: before && all === before.trackTags ? before.counts : countTags(all),
    };
};

export const NO_TAG_VIEW: TagView = viewTags(NO_TAGS);

// ---- In storage -------------------------------------------------------------

type Fields = Record<string, unknown>;

const isObject = (value: unknown): value is Fields => typeof value === 'object' && value !== null && !Array.isArray(value);

/** A name that no tag beside it has: "Jazz", or else "Jazz 2". */
const freeName = (tags: readonly Tag[], name: string, parent?: string): string => {
    let free = name;
    for (let number = 2; siblingNamed(tags, free, parent); number++) {
        free = `${name.slice(0, MAX_TAG_LENGTH - 1 - String(number).length)} ${number}`;
    }
    return free;
};

const readTagList = (stored: readonly unknown[]): Tag[] => {
    const tags: Tag[] = [];
    for (const value of stored) {
        if (!isObject(value)) continue;
        const { id, name, parent, made } = value;
        if (typeof id !== 'string' || id === '' || typeof name !== 'string' || name.trim() === '' || tags.some(tag => tag.id === id)) continue;
        tags.push({ id, name, ...(typeof parent === 'string' && { parent }), ...(typeof made === 'number' && { made }) });
    }
    const tops = new Set(tags.filter(({ parent }) => parent === undefined).map(({ id }) => id));
    // One whose parent is not there is never dropped: it goes to the top. Two with
    // one name can come from two devices. Those at the top that are in order go first.
    const read: Tag[] = [];
    const place = ({ parent: above, ...tag }: Tag): Tag => {
        const parent = above !== undefined && tops.has(above) ? above : undefined;
        const placed = { ...tag, name: freeName(read, tag.name, parent), ...(parent !== undefined && { parent }) };
        read.push(placed);
        return placed;
    };
    const placedTops = new Map(tags.filter(({ parent }) => parent === undefined).map(tag => [tag.id, place(tag)]));
    return tags.map(tag => placedTops.get(tag.id) ?? place(tag));
};

/** Reads what is stored. Null when it cannot be read: then nothing may be written over it. */
export const parseTags = (raw: string | null): SavedTags | null => {
    if (raw === null) return NO_TAGS;
    let stored: unknown;
    try {
        stored = JSON.parse(raw);
    } catch {
        return null;
    }
    return readTags(stored);
};

/** The same for what was parsed already. */
export const readTags = (stored: unknown): SavedTags | null => {
    if (!isObject(stored) || !Array.isArray(stored.tags) || !isObject(stored.tracks)) return null;
    const tags = readTagList(stored.tags);
    const known = new Set(tags.map(({ id }) => id));
    const tracks = Object.entries(stored.tracks).flatMap(([track, on]): [string, string[]][] => {
        const ids = Array.isArray(on) ? [...new Set(on)].filter((id): id is string => known.has(id as string)) : [];
        return ids.length === 0 ? [] : [[track, ids]];
    });
    const gone = Object.entries(isObject(stored.gone) ? stored.gone : {})
        .filter((entry): entry is [string, string] => typeof entry[1] === 'string' && !known.has(entry[0]));
    return { tags, tracks: Object.fromEntries(tracks), gone: Object.fromEntries(gone) };
};

export const serialiseTags = ({ tags, tracks, gone }: SavedTags): string => JSON.stringify({ tags, tracks, gone });
