import { track } from '../../engine/testing/harness';
import { formatSteps } from '../format';
import { stepFit } from '../patternFit';
import { matchesStep } from '../trackSelection';

const tracks = [track('a', 90), track('b', 92), track('c', 94), track('d', 116), track('e', null), track('f', 117)];
const trackTags = { a: ['easy'], b: ['easy'], c: ['easy'], d: ['hard'], e: ['blues', 'jazz'], f: ['blues'] };
const NAMES: Record<string, string> = { easy: 'Easy', hard: 'Hard', blues: 'Blues', jazz: 'Blues/Jazz', swing: 'Swing', new: 'New' };
const nameOf = (id: string) => NAMES[id] ?? null;
const options = { tracks, range: 5, trackTags, nameOf, isDeleted: (id: string) => id === 'swing' || id === 'other' };
const fit = (count: number, tempo: number | null, tag: string | null, others = {}) => stepFit({ count, tempo, tag }, { ...options, ...others });

it.each([
    [2, 90, 'easy', 3, '90 to 95 · 3 tracks fit'],
    [1, null, 'easy', 3, '3 tracks fit'],
    [1, 115, 'hard', 1, '115 to 120 · 1 track fits'],
    [1, null, null, 6, '6 tracks fit'],
])('says how many fit: %d at %p with %p', (count, tempo, tag, fits, note) => {
    expect(fit(count, tempo, tag)).toMatchObject({ count: fits, warning: false, note });
    expect(fit(count, tempo, tag).long).toMatch(/in this playlist\. When all have been played, they start over\.$/);
});

it.each([
    [2, 115, 'easy', 0, '3 Easy tracks, none at 115 to 120. Passed over'],
    [2, 90, 'hard', 0, '1 Hard track, not at 90 to 95. Passed over'],
    [1, 200, null, 0, 'No tracks. Passed over'],
    [1, 90, 'new', 0, 'No tracks. Passed over'],
    [4, null, 'easy', 3, 'Only 3 tracks fit. Plays 3, then goes on'],
    [2, null, 'hard', 1, 'Only 1 track fits. Plays 1, then goes on'],
    [1, null, 'swing', 0, 'Tag deleted. Passed over'],
])('says why not all of them play: %d at %p with %p', (count, tempo, tag, fits, note) => {
    expect(fit(count, tempo, tag)).toMatchObject({ count: fits, warning: true, note });
});

it('names a deleted tag, when its name is known', () => {
    expect(fit(1, null, 'swing').long).toBe('The tag Swing is deleted. Choose another one, or this step is passed over.');
    expect(fit(1, null, 'other').long).toMatch(/^The tag of this step is deleted/);
});

it('counts sub tags as the engine does', () => {
    expect(fit(2, null, 'blues').note).toBe('2 tracks fit');
    expect(fit(1, null, 'jazz').note).toBe('1 track fits');
    expect(fit(1, 90, 'blues').note).toBe('2 Blues tracks, none at 90 to 95. Passed over');
    expect(fit(1, 90, 'jazz').note).toBe('1 Blues/Jazz track, not at 90 to 95. Passed over');
});

it('only says the tempo without a playlist', () => {
    expect(fit(1, 90, 'easy', { tracks: undefined })).toMatchObject({ count: null, warning: false, note: '90 to 95 BPM' });
    expect(fit(1, null, 'easy', { tracks: undefined }).note).toBe('Any tempo');
});

it('has a track without a BPM fit only a step without a tempo', () => {
    expect(matchesStep(tracks[4], { tempo: null, tag: 'blues' }, 5, trackTags)).toBe(true);
    expect(matchesStep(tracks[4], { tempo: 90, tag: null }, 5, trackTags)).toBe(false);
});

it('writes a pattern in words', () => {
    const steps = [{ count: 2, tempo: 90, tag: 'easy' }, { count: 1, tempo: null, tag: 'jazz' }, { count: 1, tempo: null, tag: null }];
    expect(formatSteps(steps, nameOf)).toBe('2 × 90 BPM Easy, 1 × Blues/Jazz, then 1 × any track');
    expect(formatSteps(steps.slice(0, 1), nameOf)).toBe('2 × 90 BPM Easy');
});
