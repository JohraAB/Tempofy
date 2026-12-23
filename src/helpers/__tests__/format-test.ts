import { artistsOf, countOf, formatClock, formatRests, formatSeconds, formatTempos } from '../format';

it('writes times, lists and counts as the screens show them', () => {
    expect([0, 999, 42000, 60000, 605000, -5].map(formatClock)).toEqual(['0:00', '0:00', '0:42', '1:00', '10:05', '0:00']);
    expect(formatSeconds(20000)).toBe('20 s');
    expect(formatSeconds(17300)).toBe('17.3 s');
    expect(formatRests([20000, 20000, 60000])).toBe('20, 20, 60 s');
    expect(formatTempos([150, 110])).toBe('150, then 110');
    expect(formatTempos([110, 130, 150])).toBe('110, 130, then 150');
    expect(formatTempos([110])).toBe('110');
    expect([countOf(1, 'track'), countOf(0, 'track')]).toEqual(['1 track', '0 tracks']);
    expect(artistsOf({ artists: [{ name: 'A' }, { name: 'B' }] })).toBe('A, B');
    expect(artistsOf({})).toBe('');
});
