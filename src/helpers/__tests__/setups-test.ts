import { stepsFromTempos } from '../../engine/patterns';
import { defaultSettings } from '../settings';
import {
    serialiseSetups, NO_SETUPS, SavedSetups, Setup, addSetup, captureSetup, changeSetup, markUsed, parseSetups, removeSetup, sameSettings, settingsOf, setupInUse, setupRows, setupsUsing, tempoText, timerText,
} from '../setups';

const settings = { ...defaultSettings, bpmRange: 5, autoSkipTime: 60000, restPattern: [20000, 60000], patternSteps: stepsFromTempos([150, 110]) };
const off = captureSetup({ ...settings, timerMode: 'off' }, null);
const skip = captureSetup({ ...settings, timerMode: 'skip' }, 128);
const rest = captureSetup({ ...settings, timerMode: 'rest', tempoMode: 'pattern', afterRest: 'sameTrack' }, 128);
const setup = (id: string, name: string, values = skip): Setup => ({ id, name, ...values });
const saved = (...setups: Setup[]): SavedSetups => ({ setups, lastUsed: {} });

describe('what a setup holds', () => {
    it('is only what does something in it', () => {
        expect(off).toEqual({ tempo: { mode: 'single', tempo: null }, timer: { mode: 'off' } });
        expect(skip).toEqual({ tempo: { mode: 'single', tempo: 128, range: 5 }, timer: { mode: 'skip', play: 60000 } });
        expect(rest).toEqual({
            tempo: { mode: 'pattern', steps: stepsFromTempos([150, 110]), range: 5 },
            timer: { mode: 'rest', play: 60000, rests: [20000, 60000], then: 'sameTrack' },
        });
    });

    it('leaves the other settings alone when it is loaded', () => {
        expect(settingsOf(off)).toEqual({ tempoMode: 'single', timerMode: 'off' });
        expect(settingsOf(skip)).toEqual({ tempoMode: 'single', bpmRange: 5, timerMode: 'skip', autoSkipTime: 60000 });
        expect(settingsOf(rest)).toEqual({
            tempoMode: 'pattern', patternSteps: stepsFromTempos([150, 110]), bpmRange: 5, timerMode: 'rest', autoSkipTime: 60000, restPattern: [20000, 60000], afterRest: 'sameTrack',
        });
    });

    it('is said in words', () => {
        expect([off, skip, rest].map(({ tempo }) => tempoText(tempo))).toEqual(['Any tempo', '128 to 133 BPM', 'Tempo pattern 150, then 110 BPM']);
        expect([off, skip, rest].map(({ timer }) => timerText(timer))).toEqual([
            'Timer off', 'Auto-skip: plays 60 s', 'Auto-rest: plays 60 s, rests 20, 60 s, then the same track',
        ]);
        expect(setupRows(off)).toEqual([{ label: 'Tempo', value: 'Any tempo' }, { label: 'Timer', value: 'Off' }]);
        expect(setupRows(rest).map(({ label }) => label)).toEqual(['Tempo pattern', 'Tempo range', 'Timer', 'Play', 'Rest', 'After the rest']);
    });
});

describe('the setup in use', () => {
    const list = [setup('1', 'A'), setup('2', 'B', rest), setup('3', 'C')];

    it('is the one with exactly these settings', () => {
        expect(setupInUse(list, rest, undefined)?.name).toBe('B');
        expect(setupInUse(list, captureSetup({ ...settings, timerMode: 'skip' }, 130), '1')).toBeUndefined();
        expect(setupInUse(list, captureSetup({ ...settings, timerMode: 'skip', autoSkipTime: 65000 }, 128), '1')).toBeUndefined();
    });

    it('does not depend on settings that do nothing in it', () => {
        expect(setupInUse([setup('1', 'A', off)], captureSetup({ ...settings, timerMode: 'off', autoSkipTime: 5, bpmRange: 9 }, null), undefined)?.name).toBe('A');
    });

    it('is the one last used here when two are the same', () => {
        expect(setupInUse(list, skip, undefined)?.name).toBe('A');
        expect(setupInUse(list, skip, '3')?.name).toBe('C');
        expect(setupInUse(list, skip, '2')?.name).toBe('A');
    });
});

describe('changes', () => {
    it('adds at the end, trimmed, and as the last used here', () => {
        const one = addSetup(NO_SETUPS, ' Children ', skip, 'p1');
        const two = addSetup(one, 'Final', rest, 'p2');
        expect(two.setups.map(({ id, name }) => [id, name])).toEqual([['1', 'Children'], ['2', 'Final']]);
        expect(two.lastUsed).toEqual({ p1: '1', p2: '2' });
    });

    it('replaces the one with that name, where it is', () => {
        const after = addSetup(saved(setup('1', 'Children'), setup('2', 'Final')), 'children', off, 'p1');
        expect(after.setups).toEqual([setup('1', 'children', off), setup('2', 'Final')]);
    });

    it('never gives a new one the id of another', () => {
        expect(addSetup(saved(setup('7', 'A'), setup('x', 'B')), 'C', off, 'p').setups[2].id).toBe('8');
    });

    it('changes one, keeps its name when it is left empty, and does not bring back a deleted one', () => {
        const list = saved(setup('1', 'A'), setup('2', 'B'));
        expect(changeSetup(list, '2', ' ', off).setups[1]).toEqual(setup('2', 'B', off));
        expect(changeSetup(list, '2', 'Z', off).setups).toEqual([setup('1', 'A'), setup('2', 'Z', off)]);
        expect(changeSetup(list, '9', 'Z', off).setups).toEqual(list.setups);
    });

    it('forgets where a deleted one was used', () => {
        const list = markUsed(markUsed(saved(setup('1', 'A'), setup('2', 'B')), '1', 'p1'), '2', 'p2');
        expect(removeSetup(list, '1')).toEqual({ setups: [setup('2', 'B')], lastUsed: { p2: '2' } });
    });
});

describe('in storage', () => {
    it('comes back as it was, and equal to the settings of now', () => {
        const list = { setups: [setup('1', 'A', off), setup('2', 'B'), setup('3', 'C', rest)], lastUsed: { p1: '3' } };
        const read = parseSetups(JSON.stringify(list));
        expect(read).toEqual(list);
        expect([off, skip, rest].every((values, index) => sameSettings(read.setups[index], values))).toBe(true);
    });

    it.each([null, '', 'nonsense', '[]', '{"setups":5}', 'null'])('reads %p as no setups', (raw) => {
        expect(parseSetups(raw)).toEqual(NO_SETUPS);
    });

    it('stores what it cannot use again, and does not give its id to another', () => {
        const newer = { id: '9', name: 'Newer', tempo: { mode: 'something' }, timer: { mode: 'off' } };
        const read = parseSetups(JSON.stringify({ setups: [newer, setup('1', 'A')] }));
        const after = removeSetup(addSetup(markUsed(read, '1', 'p1'), 'B', off, 'p1'), '1');
        expect(JSON.parse(serialiseSetups(after))).toEqual({ setups: [setup('10', 'B', off), newer], lastUsed: { p1: '10' } });
    });

    it('leaves out what cannot be used, and keeps the others', () => {
        const good = setup('1', 'Good');
        const bad = [
            null, 5, { ...good, id: 2 }, { ...good, id: '2', name: '  ' }, good,
            { ...good, id: '3', tempo: { mode: 'dance', dance: 'waltz' } },
            { ...good, id: '4', tempo: { mode: 'single', tempo: 0, range: 5 } },
            { ...good, id: '5', tempo: { mode: 'pattern', tempos: [150], range: 5 } },
            { ...good, id: '6', timer: { mode: 'rest', play: 1000, rests: [7], then: 'nextTrack' } },
            { ...good, id: '7', timer: { mode: 'skip', play: -1 } },
            { ...good, id: '8', timer: undefined },
        ];
        expect(parseSetups(JSON.stringify({ setups: [...bad.slice(0, 4), good, ...bad.slice(4)], lastUsed: { a: '1', b: '3', c: 4 } })))
            .toMatchObject({ setups: [good], lastUsed: { a: '1' } });
    });

    // What 5.0 stored for each dance at its own tempo, and the BPM it played then.
    it.each([
        ['waltz', 28, '84 to 90 BPM'], ['tango', 31, '62 to 66 BPM'], ['vienneseWaltz', 58, '174 to 180 BPM'],
        ['slowFoxtrot', 28, '112 to 120 BPM'], ['quickstep', 50, '200 to 208 BPM'], ['samba', 50, '100 to 104 BPM'],
        ['chaChaCha', 30, '120 to 128 BPM'], ['rumba', 24, '96 to 104 BPM'], ['pasoDoble', 58, '116 to 120 BPM'], ['jive', 42, '168 to 176 BPM'],
    ])('reads a setup with a dance (%s) as the one tempo that plays the same', (dance, bars, text) => {
        const old = { ...setup('1', 'Class'), tempo: { mode: 'dance', dance, bars, halfDouble: false } };
        const { setups, lastUsed, unread } = parseSetups(JSON.stringify({ setups: [old], lastUsed: { p1: '1' } }));
        expect(setups).toEqual([{ ...old, tempo: { mode: 'single', tempo: expect.any(Number), range: expect.any(Number) } }]);
        expect(tempoText(setups[0].tempo)).toBe(text);
        expect(lastUsed).toEqual({ p1: '1' });
        expect(unread).toBeUndefined();
        expect(parseSetups(serialiseSetups({ setups, lastUsed }))).toEqual({ setups, lastUsed });
    });

    it('reads a dance that was slowed down, also one with half and double tempo, and the setups around it', () => {
        const old = { ...setup('2', 'Beginners', rest), tempo: { mode: 'dance', dance: 'waltz', bars: 26, halfDouble: true } };
        expect(parseSetups(JSON.stringify({ setups: [setup('1', 'A'), old, setup('3', 'C', off)] })).setups).toEqual([
            setup('1', 'A'), { ...old, tempo: { mode: 'single', tempo: 78, range: 6 } }, setup('3', 'C', off),
        ]);
    });

    it.each([['polka', 28], ['toString', 28], ['waltz', '28'], ['waltz', 28.5], ['waltz', 0]])('keeps a dance it does not know as it was (%s, %p)', (dance, bars) => {
        const old = { ...setup('1', 'A'), tempo: { mode: 'dance', dance, bars, halfDouble: false } };
        expect(parseSetups(JSON.stringify({ setups: [old] }))).toEqual({ setups: [], lastUsed: {}, unread: [old] });
    });
});

describe('a pattern', () => {
    const old = { ...setup('1', 'Final', rest), tempo: { mode: 'pattern', tempos: [150, 110], range: 5 } };
    const steps = [{ count: 2, tempo: 90, tag: 'e' }, { count: 1, tempo: null, tag: 'b' }];
    const tagged = captureSetup({ ...settings, timerMode: 'off', tempoMode: 'pattern', patternSteps: steps }, null);
    const nameOf = (id: string) => ({ e: 'Easy', b: 'Blues/Jazz' })[id] ?? null;

    it('from 5.0 is read as steps, loads them, and is the one in use', () => {
        const { setups, unread } = parseSetups(JSON.stringify({ setups: [old], lastUsed: {} }));
        expect(unread).toBeUndefined();
        expect(setups).toEqual([setup('1', 'Final', rest)]);
        expect(settingsOf(setups[0]).patternSteps).toEqual(stepsFromTempos([150, 110]));
        expect(setupInUse(setups, rest, undefined)?.name).toBe('Final');
        expect(tempoText(setups[0].tempo)).toBe('Tempo pattern 150, then 110 BPM');
    });

    it('comes back with its counts and tags, and is told from another', () => {
        const [read] = parseSetups(serialiseSetups(saved(setup('1', 'A', tagged)))).setups;
        expect(sameSettings(read, tagged)).toBe(true);
        const other = captureSetup({ ...settings, timerMode: 'off', tempoMode: 'pattern', patternSteps: [{ ...steps[0], tag: 'x' }, steps[1]] }, null);
        expect(sameSettings(read, other)).toBe(false);
        // Also when the fields were stored in another order.
        const turned = { ...setup('1', 'A', tagged), tempo: { range: 5, steps: steps.map(({ count, tempo, tag }) => ({ tag, tempo, count })), mode: 'pattern' } };
        expect(sameSettings(parseSetups(JSON.stringify({ setups: [turned] })).setups[0], tagged)).toBe(true);
    });

    it.each([
        [{ mode: 'pattern', steps: [], range: 5 }],
        [{ mode: 'pattern', steps: [{ count: 12, tempo: 90, tag: null }], range: 5 }],
        // Not read by its tempos: that would lose what the steps say.
        [{ mode: 'pattern', steps: [{ kind: 'newer' }], tempos: [150, 110], range: 5 }],
    ])('that cannot be read is stored again as it was: %j', (tempo) => {
        const newer = { ...setup('9', 'Newer'), tempo };
        const read = parseSetups(JSON.stringify({ setups: [newer] }));
        expect(read).toEqual({ setups: [], lastUsed: {}, unread: [newer] });
        expect(JSON.parse(serialiseSetups(read)).setups).toEqual([newer]);
    });

    it('is not taken for one of tempos by 5.0, which keeps it as unread', () => {
        const stored = JSON.parse(serialiseSetups(saved(setup('1', 'A', tagged)))).setups[0];
        expect(stored.tempo).toEqual({ mode: 'pattern', steps, range: 5 });
        expect(stored.tempo.tempos).toBeUndefined();
    });

    it('is said with the names of its tags', () => {
        expect(tempoText(tagged.tempo, nameOf)).toBe('Pattern 2 × 90 BPM Easy, then 1 × Blues/Jazz');
        expect(tempoText(tagged.tempo)).toBe('Pattern 2 × 90 BPM deleted tag, then 1 × deleted tag');
        expect(setupRows(tagged, nameOf).map(({ label }) => label)).toEqual(['Pattern', 'Tempo range', 'Timer']);
    });

    it('is found by its tags', () => {
        const list = [setup('1', 'A', tagged), setup('2', 'B'), setup('3', 'C', rest)];
        expect(setupsUsing(list, ['b']).map(({ name }) => name)).toEqual(['A']);
        expect(setupsUsing(list, ['x'])).toEqual([]);
    });
});
