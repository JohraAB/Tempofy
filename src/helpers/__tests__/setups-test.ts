import { defaultSettings } from '../settings';
import {
    serialiseSetups, NO_SETUPS, SavedSetups, Setup, addSetup, captureSetup, changeSetup, markUsed, parseSetups, removeSetup, sameSettings, settingsOf, setupInUse, setupRows, tempoText, timerText,
} from '../setups';

const settings = { ...defaultSettings, bpmRange: 5, autoSkipTime: 60000, restPattern: [20000, 60000], tempoPattern: [150, 110] };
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
            tempo: { mode: 'pattern', tempos: [150, 110], range: 5 },
            timer: { mode: 'rest', play: 60000, rests: [20000, 60000], then: 'sameTrack' },
        });
    });

    it('leaves the other settings alone when it is loaded', () => {
        expect(settingsOf(off)).toEqual({ tempoMode: 'single', timerMode: 'off' });
        expect(settingsOf(skip)).toEqual({ tempoMode: 'single', bpmRange: 5, timerMode: 'skip', autoSkipTime: 60000 });
        expect(settingsOf(rest)).toEqual({
            tempoMode: 'pattern', tempoPattern: [150, 110], bpmRange: 5, timerMode: 'rest', autoSkipTime: 60000, restPattern: [20000, 60000], afterRest: 'sameTrack',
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
