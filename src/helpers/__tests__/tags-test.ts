import {
    NO_TAGS, SavedTags, addTag, countTags, deleteTag, deleteUnusedTags, newTagProblem, parseTags, renameProblem, renameTag, serialiseTags, setTrackTag, tagIdsOf, tagNamed, viewTags,
} from '../tags';

const LONG = 'x'.repeat(21);

/** The tags made in this order, with ids t1, t2 and so on. */
const made = (...names: string[]): SavedTags => {
    let number = 0;
    return names.reduce((saved, name) => addTag(saved, name, () => `t${++number}`)!.saved, NO_TAGS);
};
/** Without when they were made. */
const plain = (saved: SavedTags) => saved.tags.map(({ made: _, ...tag }) => tag);
const names = (saved: SavedTags) => viewTags(saved).list.map(({ fullName }) => fullName);
const idOf = (saved: SavedTags, name: string) => tagNamed(saved.tags, name)!.id;
const on = (saved: SavedTags, track: string, ...tags: string[]) => tags.reduce((all, tag) => setTrackTag(all, track, idOf(all, tag), true), saved);

describe('making a tag', () => {
    it('trims the name, and drops a # in front', () => {
        expect(plain(made(' Easy ', '#Hard'))).toEqual([{ id: 't1', name: 'Easy' }, { id: 't2', name: 'Hard' }]);
    });

    it('gives the one that is there, whatever its case', () => {
        const saved = made('Easy', 'Blues/Jazz');
        expect(addTag(saved, 'EASY ')).toEqual({ saved, tag: saved.tags[0] });
        expect(addTag(saved, ' blues / JAZZ ')?.saved).toBe(saved);
        expect(tagNamed(saved.tags, '#blues/jazz')?.name).toBe('Jazz');
        expect([tagNamed(saved.tags, 'Jazz'), tagNamed(saved.tags, 'Easy/Jazz'), tagNamed(saved.tags, 'Funk/Jazz')]).toEqual([undefined, undefined, undefined]);
    });

    it('puts a sub tag under the tag that is there, or makes that too', () => {
        expect(plain(made('Blues', 'BLUES / Jazz'))).toEqual([{ id: 't1', name: 'Blues' }, { id: 't2', name: 'Jazz', parent: 't1' }]);
        expect(plain(made('Blues/Jazz'))).toEqual([{ id: 't1', name: 'Blues' }, { id: 't2', name: 'Jazz', parent: 't1' }]);
    });

    it('knows Blues/blues and a Jazz of its own as other tags', () => {
        expect(names(made('Blues', 'Blues/blues', 'Jazz', 'Blues/Jazz', 'Soul/Jazz'))).toEqual(['Blues', 'Blues/blues', 'Blues/Jazz', 'Jazz', 'Soul', 'Soul/Jazz']);
    });

    it.each(['', '  ', '#', 'Blues/', '/Jazz', ' / ', 'Blues/Jazz/Slow', '//', LONG, `Blues/${LONG}`])('refuses %j and says why', (name) => {
        expect(newTagProblem(name)).toMatch(/\.$/);
        expect(addTag(NO_TAGS, name)).toBeNull();
    });

    it('takes 20 characters on both sides', () => {
        const part = LONG.slice(1);
        expect(newTagProblem(`${part}/${part}`)).toBeNull();
    });

    it('never gives an id that a tag has or had', () => {
        const saved = { ...made('A'), gone: { t1x: 'Old' } };
        expect(addTag(saved, 'B', () => 't1')?.tag.id).toBe('t1xx');
    });

    it('gives a name the same id on every device of a user, and another one for another user', () => {
        const [anna, bob] = [tagIdsOf('anna'), tagIdsOf('bob')];
        expect(addTag(NO_TAGS, 'Blues/Jazz', anna)?.saved.tags.map(({ id }) => id)).toEqual([anna('blues'), anna('BLUES/jazz')]);
        expect(new Set([anna('Blues'), anna('Jazz'), anna('Blues/Jazz'), anna('Jazz/Blues'), bob('Blues')]).size).toBe(5);
        const many = Array.from({ length: 20000 }, (_, index) => anna(`Tag ${index}`));
        expect(new Set(many).size).toBe(many.length);
    });

    it('makes a deleted tag again as another one', () => {
        const ids = tagIdsOf('anna');
        const { saved, tag } = addTag(NO_TAGS, 'Blues', ids)!;
        expect(addTag(deleteTag(saved, tag.id), 'Blues', ids)?.tag.id).toBe(`${tag.id}x`);
    });
});

describe('another name', () => {
    it('for the tag above renames its sub tags by itself', () => {
        const saved = made('Blues/Jazz', 'Easy');
        expect(names(renameTag(saved, 't1', ' Swing '))).toEqual(['Swing', 'Swing/Jazz', 'Easy']);
        expect(names(renameTag(saved, 't2', 'Slow'))).toEqual(['Blues', 'Blues/Slow', 'Easy']);
    });

    it('can be the same with other capitals, or one that a tag elsewhere has', () => {
        const saved = made('Blues/Jazz', 'Easy');
        expect(names(renameTag(saved, 't3', 'easy'))).toContain('easy');
        expect(names(renameTag(saved, 't3', 'Jazz'))).toEqual(['Blues', 'Blues/Jazz', 'Jazz']);
        expect(renameTag(saved, 't3', 'Easy ')).toBe(saved);
    });

    it('is refused when another tag has it, with a slash, too long, empty, or for one that is gone', () => {
        const saved = made('Blues/Jazz', 'Blues/Slow', 'Easy');
        expect(renameProblem(saved, 't4', 'BLUES')).toBe('You already have a tag called Blues.');
        expect(renameProblem(saved, 't3', 'jazz')).toBe('You already have a tag called Blues/Jazz.');
        for (const name of ['Soul/Jazz', '/', LONG, ' ', 'BLUES']) {
            expect(renameProblem(saved, 't4', name)).toMatch(/\.$/);
            expect(renameTag(saved, 't4', name)).toBe(saved);
        }
        expect(renameProblem(saved, 'x', 'New')).toBe('This tag is deleted.');
    });
});

describe('on tracks', () => {
    it('is put on and taken off, and a track without tags has no entry', () => {
        const saved = on(made('Easy', 'Hard'), 'a', 'Easy', 'Hard');
        expect(saved.tracks).toEqual({ a: ['t1', 't2'] });
        const less = setTrackTag(saved, 'a', 't1', false);
        expect(less.tracks).toEqual({ a: ['t2'] });
        expect(setTrackTag(less, 'a', 't2', false).tracks).toEqual({});
    });

    it('changes nothing when it is so already, and takes no tag that is not there', () => {
        const saved = on(made('Easy'), 'a', 'Easy');
        expect(setTrackTag(saved, 'a', 't1', true)).toBe(saved);
        expect(setTrackTag(saved, 'b', 't1', false)).toBe(saved);
        expect(setTrackTag(saved, 'a', 'gone', true)).toBe(saved);
    });

    it('stores only the tag itself, and tells the engine the one above too', () => {
        const saved = on(made('Blues/Jazz'), 'a', 'Blues/Jazz');
        expect(saved.tracks).toEqual({ a: ['t2'] });
        expect(viewTags(saved).trackTags).toEqual({ a: ['t1', 't2'] });
        expect(viewTags(saved).ofTrack.a.map(({ fullName }) => fullName)).toEqual(['Blues/Jazz']);
    });

    it('counts a track with a tag and its sub tag once', () => {
        const saved = on(on(on(on(made('Blues/Jazz', 'Blues/blues', 'Easy'), 'a', 'Blues', 'Blues/Jazz'), 'b', 'Blues/Jazz', 'Blues/blues'), 'c', 'Blues'), 'd', 'Easy');
        expect(viewTags(saved).counts).toEqual({ t1: 3, t2: 2, t3: 1, t4: 1 });
        // Of that very tag, and among the tracks of a playlist.
        expect(countTags(saved.tracks)).toEqual({ t1: 2, t2: 2, t3: 1, t4: 1 });
        expect(countTags(viewTags(saved).trackTags, [{ id: 'a' }, { id: 'd' }, { id: 'z' }])).toEqual({ t1: 1, t2: 1, t4: 1 });
    });
});

describe('tags that are on no track any more', () => {
    const none = new Set<string>();
    // t1 Blues, t2 Blues/Jazz, t3 Blues/Slow, t4 Easy.
    const saved = on(made('Blues/Jazz', 'Blues/Slow', 'Easy'), 'a', 'Blues/Slow');

    it('are deleted, but not one that is on a track, in use, or not asked for', () => {
        expect(names(deleteUnusedTags(saved, ['t4'], none))).toEqual(['Blues', 'Blues/Jazz', 'Blues/Slow']);
        expect(names(deleteUnusedTags(saved, ['t2', 't3'], none))).toEqual(['Blues', 'Blues/Slow', 'Easy']);
        expect(deleteUnusedTags(saved, ['t4'], new Set(['t4']))).toBe(saved);
        expect(deleteUnusedTags(saved, ['t3', 'x'], none)).toBe(saved);
    });

    it('take the tag above along when it has nothing else', () => {
        const blues = made('Blues/Jazz', 'Easy');
        expect(names(deleteUnusedTags(blues, ['t2'], none))).toEqual(['Easy']);
        expect(names(deleteUnusedTags(blues, ['t1', 't2'], none))).toEqual(['Easy']);
        expect(names(deleteUnusedTags(blues, ['t1'], none))).toEqual(['Blues', 'Blues/Jazz', 'Easy']);
        expect(names(deleteUnusedTags(blues, ['t2'], new Set(['t1'])))).toEqual(['Blues', 'Easy']);
        expect(names(deleteUnusedTags(on(blues, 'a', 'Blues'), ['t2'], none))).toEqual(['Blues', 'Easy']);
    });
});

describe('deleting', () => {
    const saved = on(on(on(made('Blues/Jazz', 'Easy'), 'a', 'Blues/Jazz'), 'b', 'Blues', 'Easy'), 'c', 'Easy');

    it('takes the sub tags along, off all tracks, and keeps the full names', () => {
        const after = deleteTag(saved, 't1');
        expect({ ...after, tags: plain(after) }).toEqual({ tags: [{ id: 't3', name: 'Easy' }], tracks: { b: ['t3'], c: ['t3'] }, gone: { t1: 'Blues', t2: 'Blues/Jazz' } });
        expect(after.tracks.c).toBe(saved.tracks.c);
        expect(names(addTag(after, 'Blues/Jazz')!.saved)).toEqual(['Easy', 'Blues', 'Blues/Jazz']);
    });

    it('leaves the tag above a sub tag, without its tracks', () => {
        const after = deleteTag(saved, 't2');
        expect(names(after)).toEqual(['Blues', 'Easy']);
        expect(viewTags(after).counts).toEqual({ t1: 1, t3: 2 });
        expect(after.gone).toEqual({ t2: 'Blues/Jazz' });
    });

    it('does nothing for a tag that is not there', () => {
        expect(deleteTag(saved, 'x')).toBe(saved);
    });
});

describe('what the screens get', () => {
    const saved = on(on(made('Blues/Jazz', 'Easy'), 'a', 'Blues/Jazz', 'Easy'), 'b', 'Easy');
    const before = viewTags(saved);

    it('is the tags at the top in the order they were made, each with its sub tags', () => {
        const { list } = viewTags(addTag(saved, 'Blues/Slow', () => 't4')!.saved);
        expect(list.map(({ fullName, name, parent, depth }) => [fullName, name, parent, depth])).toEqual([
            ['Blues', 'Blues', null, 0], ['Blues/Jazz', 'Jazz', 't1', 1], ['Blues/Slow', 'Slow', 't1', 1], ['Easy', 'Easy', null, 0],
        ]);
    });

    it('stays the same object where nothing changed', () => {
        const tagged = viewTags(on(saved, 'c', 'Easy'), before);
        expect(tagged.list).toBe(before.list);
        expect(tagged.ofTrack.a).toBe(before.ofTrack.a);
        expect(tagged.trackTags.a).toBe(before.trackTags.a);
        expect(tagged.trackTags).not.toBe(before.trackTags);
        const added = viewTags(addTag(saved, 'New')!.saved, before);
        expect([added.ofTrack, added.trackTags, added.counts]).toEqual([before.ofTrack, before.trackTags, before.counts]);
        expect(added.ofTrack).toBe(before.ofTrack);
        // The engine has nothing to do with a name.
        const renamed = viewTags(renameTag(saved, 't1', 'Swing'), before);
        expect(renamed.trackTags).toBe(before.trackTags);
        expect(renamed.ofTrack.b).toBe(before.ofTrack.b);
        expect(renamed.ofTrack.a[0].fullName).toBe('Swing/Jazz');
    });
});

describe('in storage', () => {
    it('comes back as it was, and holds nothing but ids and names', () => {
        const saved = deleteTag(on(made('Blues/Jazz', 'Easy'), 'a', 'Blues/Jazz'), 't3');
        expect(parseTags(serialiseTags(saved))).toEqual(saved);
        expect(Object.keys(JSON.parse(serialiseTags(saved)))).toEqual(['tags', 'tracks', 'gone']);
        expect(parseTags(null)).toEqual(NO_TAGS);
    });

    it.each(['', 'nonsense', 'null', '[]', '{}', '{"tags":{},"tracks":{}}', '{"tags":[],"tracks":[]}'])('cannot be read: %j', (raw) => {
        expect(parseTags(raw)).toBeNull();
    });

    it('leaves out what is of no use, and keeps the rest', () => {
        const good = { id: 't1', name: 'Easy' };
        expect(parseTags(JSON.stringify({
            tags: [null, good, { id: 't1', name: 'Twice' }, { id: 2, name: 'x' }, { id: 't3', name: ' ' }],
            tracks: { a: ['t1', 't1', 'x', 5], b: ['x'], c: 't1' },
            gone: { t9: 'Old', t1: 'Easy', t8: 4 },
        }))).toEqual({ tags: [good], tracks: { a: ['t1'] }, gone: { t9: 'Old' } });
    });

    it('puts a sub tag without its parent at the top, with a name that is free', () => {
        const read = parseTags(JSON.stringify({
            tags: [
                { id: 'a', name: 'Jazz', parent: 'lost' }, { id: 'b', name: 'jazz' }, { id: 'c', name: 'Slow', parent: 'b' },
                { id: 'd', name: 'Deep', parent: 'c' }, { id: 'e', name: 'Jazz', parent: 'e' },
            ],
            tracks: { x: ['a'] },
        }))!;
        expect(names(read)).toEqual(['Jazz 2', 'jazz', 'jazz/Slow', 'Deep', 'Jazz 3']);
        expect(read.tracks).toEqual({ x: ['a'] });
    });
});
