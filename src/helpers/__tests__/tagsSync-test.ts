import { NO_TAGS, SavedTags, addTag, deleteTag, parseTags, renameTag, setTrackTag, tagIdsOf, viewTags } from '../tags';
import { Changes, changesBetween, missingFrom, parseUnsent, serialiseWithUnsent, toKey, withChanges, withoutSent } from '../tagsSync';

const ids = tagIdsOf('anna');
const [BLUES, JAZZ, EASY] = [ids('Blues'), ids('Blues/Jazz'), ids('Easy')];
const make = (saved: SavedTags, ...names: string[]) => names.reduce((all, name) => addTag(all, name, ids)!.saved, saved);
const names = (saved: SavedTags) => viewTags(saved).list.map(({ fullName }) => fullName);

/** The database after an update. */
const store = (stored: any, changes: Changes): any => {
    const next = JSON.parse(JSON.stringify(stored ?? {}));
    Object.entries(changes).forEach(([place, entry]) => {
        const keys = place.split('/');
        const last = keys.pop()!;
        const parent = keys.reduce((value, key) => (value[key] ??= {}), next);
        if (entry === null) delete parent[last];
        else parent[last] = entry;
    });
    return next;
};

it('writes each change as an entry of its own, and reads it back', () => {
    const saved = setTrackTag(make(NO_TAGS, 'Blues/Jazz', 'Easy'), 'a', JAZZ, true);
    const all = changesBetween(NO_TAGS, saved);
    expect(Object.keys(all).sort()).toEqual([`tags/${BLUES}`, `tags/${EASY}`, `tags/${JAZZ}`, `tracks/a/${JAZZ}`].sort());
    expect(changesBetween(saved, withChanges(store(null, all), {}))).toEqual({});
    expect(changesBetween(saved, setTrackTag(saved, 'a', JAZZ, false))).toEqual({ [`tracks/a/${JAZZ}`]: null });
    expect(changesBetween(saved, deleteTag(saved, BLUES))).toEqual({
        [`tags/${BLUES}`]: null, [`tags/${JAZZ}`]: null, [`tracks/a/${JAZZ}`]: null, [`gone/${BLUES}`]: 'Blues', [`gone/${JAZZ}`]: 'Blues/Jazz',
    });
});

it('makes keys that the database takes', () => {
    expect(toKey('a.b$c#d[e]f/g_h-1é')).toMatch(/^[A-Za-z0-9_-]+$/);
    const saved = { ...make(NO_TAGS, 'Easy'), tracks: { 'x.y_z/1': [EASY] } };
    expect(withChanges(store(null, changesBetween(NO_TAGS, saved)), {}).tracks).toEqual({ 'x.y_z/1': [EASY] });
});

it('lets a deletion win from what another device did meanwhile', () => {
    const shared = make(NO_TAGS, 'Blues', 'Easy');
    const stored = store(null, changesBetween(NO_TAGS, deleteTag(shared, BLUES)));
    const meanwhile = make(setTrackTag(renameTag(shared, BLUES, 'Soul'), 'a', BLUES, true), 'Soul/Slow');
    const merged = withChanges(stored, changesBetween(shared, meanwhile));
    expect(names(merged)).toEqual(['Easy', 'Slow']);
    expect(merged.tracks).toEqual({});
    expect(merged.gone).toEqual({ [BLUES]: 'Blues' });
});

it('tells two tags apart that got one name on two devices', () => {
    const shared = make(NO_TAGS, 'Blues/Jazz', 'Soul');
    const stored = store(null, changesBetween(NO_TAGS, make(renameTag(shared, ids('Soul'), 'Funk'), 'Blues/Slow')));
    const merged = withChanges(stored, changesBetween(shared, renameTag(make(shared, 'Funk'), JAZZ, 'Slow')));
    expect(names(merged).sort()).toEqual(['Blues', 'Blues/Slow', 'Blues/Slow 2', 'Funk', 'Funk 2']);
});

it('sends from a phone that is new to it only what is not there', () => {
    const phone = setTrackTag(make(NO_TAGS, 'Blues', 'Easy'), 'a', BLUES, true);
    const stored = store(null, { [`tags/${BLUES}`]: { name: 'Swing', made: 1 }, [`gone/${EASY}`]: 'Easy' });
    expect(missingFrom(stored, phone)).toEqual({ [`tracks/a/${BLUES}`]: true });
    expect(names(withChanges(stored, missingFrom(stored, phone)))).toEqual(['Swing']);
});

it('reads nothing, and nonsense, as no tags', () => {
    for (const stored of [null, undefined, 'x', 3, [], {}, { tags: 'x', tracks: [1], gone: 4 }, { tags: { a: 1, b: { name: 3 } }, tracks: { t: { a: true } } }]) {
        expect(withChanges(stored, {})).toEqual(NO_TAGS);
    }
});

it('keeps what was not sent with the tags on the phone', () => {
    const saved = make(NO_TAGS, 'Easy');
    const unsent = changesBetween(NO_TAGS, saved);
    expect(parseTags(serialiseWithUnsent(saved, unsent))).toEqual(saved);
    expect(parseUnsent(serialiseWithUnsent(saved, unsent))).toEqual(unsent);
    expect([serialiseWithUnsent(saved, null), null, 'x', '[]'].map(parseUnsent)).toEqual([null, null, null, null]);
    expect(withoutSent({ a: true, b: null, c: 'x' }, { a: true, b: true })).toEqual({ b: null, c: 'x' });
});

it('gives all devices the same tags in the end, whatever they did and when they were online', () => {
    let seed = 7;
    const random = (below: number) => {
        seed = (seed * 48271) % 2147483647;
        return seed % below;
    };
    const NAMES = ['Blues', 'Easy', 'Blues/Jazz', 'Blues/Slow', 'Easy/Jazz', 'Hard'];
    for (let round = 0; round < 300; round++) {
        let stored: any = null;
        const devices = [0, 1, 2].map(() => ({ saved: NO_TAGS, unsent: null as Changes | null }));
        const change = (device: typeof devices[number], saved: SavedTags) => {
            if (device.unsent) device.unsent = { ...device.unsent, ...changesBetween(device.saved, saved) };
            device.saved = saved;
        };
        const sync = (device: typeof devices[number]) => {
            const unsent = device.unsent ?? missingFrom(stored, device.saved);
            device.saved = withChanges(stored, unsent);
            stored = store(stored, unsent);
            device.unsent = {};
        };
        for (let step = 0; step < 40; step++) {
            const device = devices[random(3)];
            const { saved } = device;
            const tag = saved.tags[random(Math.max(1, saved.tags.length))]?.id ?? '';
            const track = `t${random(4)}`;
            [
                () => change(device, make(saved, NAMES[random(NAMES.length)])),
                () => change(device, setTrackTag(saved, track, tag, random(3) > 0)),
                () => change(device, setTrackTag(saved, track, tag, true)),
                () => change(device, renameTag(saved, tag, NAMES[random(NAMES.length)].split('/').pop()!)),
                () => (random(3) === 0 ? change(device, deleteTag(saved, tag)) : undefined),
                () => sync(device),
            ][random(6)]();
        }
        devices.forEach(sync);
        devices.forEach(sync);
        const [first, ...others] = devices.map(({ saved }) => saved);
        others.forEach((other) => {
            expect(changesBetween(first, other)).toEqual({});
            expect(names(other)).toEqual(names(first));
        });
        expect(new Set(names(first).map(name => name.toLowerCase())).size).toBe(first.tags.length);
    }
});
