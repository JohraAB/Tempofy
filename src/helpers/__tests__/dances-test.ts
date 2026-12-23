import { track } from '../../engine/testing/harness';
import { DANCES, danceWindow, danceWindows, isDanceBars, isDanceId, trackBars } from '../dances';
import { captureSetup, parseSetups, settingsOf, setupRows, tempoText } from '../setups';
import { defaultSettings, parseStoredSetting, serialiseSetting } from '../settings';
import { filterByWindows } from '../trackSelection';

// WDSF Competition Rules 2027, Rule E.3, 3.2, times the beats in a bar of the
// NDCA Rules, January 2026, section IX, B.4.
const EXPECTED: [string, string, number, string][] = [
    ['Waltz', '28-30', 3, '84-90'],
    ['Tango', '31-33', 2, '62-66'],
    ['Viennese Waltz', '58-60', 3, '174-180'],
    ['Slow Foxtrot', '28-30', 4, '112-120'],
    ['Quickstep', '50-52', 4, '200-208'],
    ['Samba', '50-52', 2, '100-104'],
    ['Cha-Cha-Cha', '30-32', 4, '120-128'],
    ['Rumba', '24-26', 4, '96-104'],
    ['Paso Doble', '58-60', 2, '116-120'],
    ['Jive', '42-44', 4, '168-176'],
];

it('has the ten competition dances with their tempos', () => {
    expect(DANCES.map(({ id, name, bars, beats }) => {
        const { min, max } = danceWindow({ dance: id, bars: bars[0] });
        return [name, bars.join('-'), beats, `${min}-${max}`];
    })).toEqual(EXPECTED);
});

it('moves the tempos with the bars, and takes half and double only when asked', () => {
    expect(danceWindows({ dance: 'waltz', bars: 26, halfDouble: false })).toEqual([{ min: 78, max: 84 }]);
    // Half of 87 to 93 is 43.5 to 46.5: whole numbers inside it.
    expect(danceWindows({ dance: 'waltz', bars: 29, halfDouble: true })).toEqual([{ min: 87, max: 93 }, { min: 44, max: 46 }, { min: 174, max: 186 }]);
});

it('finds the tracks at both ends of a window, in the order of the list, and none without a tempo', () => {
    const list = [track('a', 90), track('b', 91), track('c', null), track('d', 84), track('e', 42), track('f', 83)];
    expect(filterByWindows(list, [{ min: 84, max: 90 }, { min: 42, max: 45 }]).map(({ id }) => id)).toEqual(['a', 'd', 'e']);
});

it('counts a track in bars the way it is danced', () => {
    const waltz = { dance: 'waltz', bars: 28, halfDouble: false } as const;
    expect([84, 87, 85, null, 174].map(tempo => trackBars(tempo, waltz))).toEqual([28, 29, 28, null, 58]);
    expect([84, 43, 174].map(tempo => trackBars(tempo, { ...waltz, halfDouble: true }))).toEqual([28, 29, 29]);
});

it('does not say that a track fits when it is just outside', () => {
    const waltz = { dance: 'waltz', bars: 28, halfDouble: false } as const;
    expect([83, 91, 80, 95].map(tempo => trackBars(tempo, waltz))).toEqual([27.7, 30.3, 27, 32]);
});

it('checks what is stored', () => {
    expect([isDanceId('jive'), isDanceId('polka'), isDanceId(3)]).toEqual([true, false, false]);
    expect([14, 15, 70, 71, 28.5, '28'].map(isDanceBars)).toEqual([false, true, true, false, false, false]);
    expect(parseStoredSetting('tempoMode', 'dance')).toBe('dance');
    expect(parseStoredSetting('dance', 'tango')).toBe('tango');
    expect(parseStoredSetting('dance', 'polka')).toBeUndefined();
    expect(parseStoredSetting('danceBars', '26')).toBe(26);
    expect(parseStoredSetting('danceBars', '500')).toBeUndefined();
    expect([true, false].map(value => parseStoredSetting('danceHalfDouble', serialiseSetting(value)))).toEqual([true, false]);
    expect(parseStoredSetting('danceHalfDouble', '1')).toBeUndefined();
});

it('is saved in a setup', () => {
    const settings = { ...defaultSettings, tempoMode: 'dance', dance: 'tango', danceBars: 30, danceHalfDouble: true } as const;
    const setup = captureSetup(settings, 128);
    expect(setup.tempo).toEqual({ mode: 'dance', dance: 'tango', bars: 30, halfDouble: true });
    expect(settingsOf(setup)).toMatchObject({ tempoMode: 'dance', dance: 'tango', danceBars: 30, danceHalfDouble: true });
    expect(settingsOf(setup)).not.toHaveProperty('bpmRange');
    expect(tempoText(setup.tempo)).toBe('Tango, 30 to 32 bars a minute, half or double too');
    expect(setupRows(setup).slice(0, 3).map(({ value }) => value)).toEqual(['Tango', '30 to 32 bars a minute', 'Played too']);
    const stored = [{ id: '1', name: 'A', ...setup }, { id: '2', name: 'B', ...setup, tempo: { ...setup.tempo, dance: 'polka' } }];
    expect(parseSetups(JSON.stringify({ setups: stored })).setups).toEqual([stored[0]]);
});
