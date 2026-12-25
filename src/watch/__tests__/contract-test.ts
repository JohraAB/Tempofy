import { track } from '../../engine/testing/harness';
import { readCommand, watchState, watchTempoChoices } from '../protocol';

// The watch app is Swift, and no test here can run it. This one reads its
// source, so that a field or a word that is changed on one side only is noticed.

// The app has no types for Node, and should not get them for one test.
const { readFileSync } = jest.requireActual<{ readFileSync: (path: string, encoding: 'utf8') => string }>('fs');
const root = expect.getState().testPath?.split('/src/watch/')[0];
const swift = readFileSync(`${root}/targets/watch/Protocol.swift`, 'utf8');

/** The stored properties of a Swift struct, and which of them can be missing or null. */
const fieldsOf = (struct: string) => {
    const body = swift.split(`struct ${struct}:`)[1].split('\n}')[0];
    return [...body.matchAll(/^ {2}var (\w+): ([\w[\]]+)(\??)$/gm)].map(([, name, , optional]) => ({ name, optional: optional === '?' }));
};
const casesOf = (name: string) => swift.split(`enum ${name}:`)[1].split('}')[0].match(/case (.+)/)?.[1].split(', ');

const base = {
    inFront: true, status: 'none' as const, title: '', uri: null, bpm: null, noContact: false, timerMode: 'off' as const, partLength: 0,
    countdown: { endsAt: null, left: null, total: null, endsWith: null },
    rest: { endsAt: null, left: null, total: null, startsTrack: false },
    canSkipNext: false, tempo: null,
};
const tempo = { chosen: null, range: 5, choices: watchTempoChoices([track('a', 128)], 5, { min: 128, max: 128 }) };

it('sends everything the watch reads, and null only where it can take that', () => {
    const state: Record<string, unknown> = { at: 1, ...watchState(base) };
    const fields = fieldsOf('PlayerState');
    expect(fields.length).toBeGreaterThan(10);
    fields.forEach(({ name, optional }) => {
        expect(state).toHaveProperty(name);
        if (!optional) expect(state[name]).not.toBeNull();
    });
    fieldsOf('TempoState').forEach(({ name }) => expect(tempo).toHaveProperty(name));
    fieldsOf('TempoChoice').forEach(({ name }) => expect(tempo.choices[0]).toHaveProperty(name));
});

it('can do without what came later: an older phone or watch leaves it out', () => {
    ['step', 'turn'].forEach(name => expect(fieldsOf('PlayerState')).toContainEqual({ name, optional: true }));
    expect(watchState(base)).toMatchObject({ step: null, turn: null });
});

it('knows every status and command of the watch', () => {
    const statuses = casesOf('PlayerStatus');
    const names = casesOf('CommandName');
    expect(statuses).toHaveLength(7);
    expect(names).toHaveLength(7);
    statuses?.forEach(status => expect(readCommand(JSON.stringify({ name: 'pause', at: 1, status, track: '' }))).not.toBeNull());
    names?.forEach(name => expect(readCommand(JSON.stringify({ name, at: 1, status: 'playing', track: '', bpm: 128 }))).not.toBeNull());
    expect(fieldsOf('Command').map(({ name }) => name).sort()).toEqual(['at', 'bpm', 'name', 'status', 'track']);
});
