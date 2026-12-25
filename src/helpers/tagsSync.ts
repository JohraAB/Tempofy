import { NO_TAGS, SavedTags, Tag, readTags } from './tags';

// The tags are also kept in Firebase, for each Spotify user, so that they are on
// all of the user's devices. Every tag, and every tag on a track, is an entry of
// its own there: what was changed on two devices is then put together, instead of
// the one replacing the other. Pure functions; the phone's side is in TagsContext.

type Entry = string | true | { name: string; made: number; parent?: string };

/** By place under the user: what is there now, or null for what was taken away. As `update` of the database takes it. */
export type Changes = Readonly<Record<string, Entry | null>>;

type Fields = Record<string, unknown>;

const isObject = (value: unknown): value is Fields => typeof value === 'object' && value !== null && !Array.isArray(value);

/** The database takes no . $ # [ ] or / in a key, and a Spotify user can have a dot in the id. */
export const toKey = (id: string): string => id.replace(/[^A-Za-z0-9-]/g, char => `_${char.charCodeAt(0).toString(16)}_`);

const fromKey = (key: string): string => key.replace(/_([0-9a-f]+)_/g, (_, code) => String.fromCharCode(parseInt(code, 16)));

const entryOf = ({ name, made, parent }: Tag): Entry => ({ name, made: made ?? 0, ...(parent !== undefined && { parent }) });

const sameTag = (a: Tag | undefined, b: Tag): boolean => a !== undefined && a.name === b.name && (a.made ?? 0) === (b.made ?? 0) && a.parent === b.parent;

/** What has to change to get from the one to the other. Empty when they say the same. */
export const changesBetween = (before: SavedTags, after: SavedTags): Changes => {
    const changes: Record<string, Entry | null> = {};
    const old = new Map(before.tags.map(tag => [tag.id, tag]));
    after.tags.forEach((tag) => {
        if (!sameTag(old.get(tag.id), tag)) changes[`tags/${toKey(tag.id)}`] = entryOf(tag);
        old.delete(tag.id);
    });
    old.forEach((_, id) => {
        changes[`tags/${toKey(id)}`] = null;
    });
    new Set([...Object.keys(before.tracks), ...Object.keys(after.tracks)]).forEach((track) => {
        const had = before.tracks[track] ?? [];
        const has = after.tracks[track] ?? [];
        // Nearly always so: a change makes new lists only for its own tracks.
        if (had === has) return;
        has.filter(id => !had.includes(id)).forEach((id) => {
            changes[`tracks/${toKey(track)}/${toKey(id)}`] = true;
        });
        had.filter(id => !has.includes(id)).forEach((id) => {
            changes[`tracks/${toKey(track)}/${toKey(id)}`] = null;
        });
    });
    new Set([...Object.keys(before.gone), ...Object.keys(after.gone)]).forEach((id) => {
        if (before.gone[id] !== after.gone[id]) changes[`gone/${toKey(id)}`] = after.gone[id] ?? null;
    });
    return changes;
};

const at = (value: unknown, place: string): unknown => (
    place.split('/').reduce<unknown>((part, key) => (isObject(part) ? part[key] : undefined), value)
);

/**
 * What a phone has and the database does not, for a phone that does not know
 * what it sent before. A tag that is there keeps the name it has there, and one
 * that was deleted on another device stays deleted.
 */
export const missingFrom = (stored: unknown, saved: SavedTags): Changes => (
    Object.fromEntries(Object.entries(changesBetween(NO_TAGS, saved)).filter(([place]) => {
        const id = place.slice(place.lastIndexOf('/') + 1);
        return at(stored, place) === undefined && (place.startsWith('gone/') || at(stored, `gone/${id}`) === undefined);
    }))
);

/** The tags as they are in the database, with the changes that it does not have yet. */
export const withChanges = (stored: unknown, changes: Changes): SavedTags => {
    const tags = new Map<string, unknown>(Object.entries(isObject(at(stored, 'tags')) ? at(stored, 'tags') as Fields : {}));
    const gone = new Map<string, unknown>(Object.entries(isObject(at(stored, 'gone')) ? at(stored, 'gone') as Fields : {}));
    const tracks = new Map<string, Set<string>>();
    Object.entries(isObject(at(stored, 'tracks')) ? at(stored, 'tracks') as Fields : {}).forEach(([track, on]) => {
        if (isObject(on)) tracks.set(track, new Set(Object.keys(on)));
    });
    Object.entries(changes).forEach(([place, entry]) => {
        const [part, key, tag] = place.split('/');
        if (part === 'tracks') {
            const on = tracks.get(key) ?? new Set();
            if (entry === null) on.delete(tag);
            else on.add(tag);
            tracks.set(key, on);
            return;
        }
        const entries = part === 'tags' ? tags : gone;
        if (entry === null) entries.delete(key);
        else entries.set(key, entry);
    });
    const list = [...tags].flatMap(([key, tag]) => (
        // Deleted is deleted, also when another device gave it a new name meanwhile. An id is not used again.
        isObject(tag) && !gone.has(key) ? [{ ...tag, id: fromKey(key), made: typeof tag.made === 'number' ? tag.made : 0 }] : []
    )).sort((a, b) => a.made - b.made || (a.id < b.id ? -1 : 1));
    return readTags({
        tags: list,
        tracks: Object.fromEntries([...tracks].map(([key, on]) => [fromKey(key), [...on].map(fromKey)])),
        gone: Object.fromEntries([...gone].map(([key, name]) => [fromKey(key), name])),
    }) ?? NO_TAGS;
};

/** Without the changes that were sent. One that was changed again since stays. */
export const withoutSent = (changes: Changes, sent: Changes): Changes => (
    Object.fromEntries(Object.entries(changes).filter(([place, entry]) => !(place in sent) || sent[place] !== entry))
);

// ---- On the phone -----------------------------------------------------------

/** The tags with what the database does not have yet, in one piece: neither can be stored without the other. */
export const serialiseWithUnsent = (saved: SavedTags, unsent: Changes | null): string => (
    JSON.stringify({ ...saved, ...(unsent !== null && { unsent }) })
);

/** What was not sent yet. Null when that is not known: then see `missingFrom`. */
export const parseUnsent = (raw: string | null): Changes | null => {
    try {
        const stored: unknown = JSON.parse(raw ?? 'null');
        return isObject(stored) && isObject(stored.unsent) ? stored.unsent as Changes : null;
    } catch {
        return null;
    }
};
