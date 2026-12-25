import { stepsFromTempos } from '../patterns';
import { baseConfig, setup, sourceOf, track } from '../testing/harness';

const pattern = (...tempos: number[]) => ({ ...baseConfig, tempoMode: 'pattern' as const, patternSteps: stepsFromTempos(tempos) });
const tracks = [110, 116, 125, 131, 140, 146, 155, 161].map(tempo => track(`t${tempo}`, tempo));

beforeEach(() => {
    jest.useFakeTimers();
});

afterEach(() => {
    jest.useRealTimers();
});

describe('a pattern that is moved to other tempos while a track plays', () => {
    it('goes on with the step after that track, also when it is moved more than once', async () => {
        const { engine, snapshot, flush } = setup({ config: pattern(110, 125, 140, 155) });
        engine.selectTrack(tracks[2], sourceOf(tracks), [], null, tracks, 1);
        await flush();
        expect(snapshot().nextTrack?.tempo).toBe(140);

        // 125 is at none of these tempos.
        engine.configure(pattern(116, 131, 146, 161));
        expect(snapshot().nextTrack?.tempo).toBe(146);
        expect(snapshot().currentTrack?.tempo).toBe(125);
        expect(snapshot().phase).toBe('playing');

        engine.configure(pattern(111, 126, 141, 156));
        expect(snapshot().nextTrack?.tempo).toBe(146);
    });

    it.each([
        ['faster', [130, 140, 150], 150],
        ['slower', [110, 120, 130], 130],
    ])('goes on with the step after it when a neighbouring step gets its tempo: %s', async (_, to, next) => {
        const even = [110, 120, 130, 140, 150].flatMap(tempo => [track(`a${tempo}`, tempo), track(`b${tempo}`, tempo)]);
        const { engine, snapshot, flush } = setup({ config: pattern(120, 130, 140) });
        engine.selectTrack(even[4], sourceOf(even), [], null, even, 1);
        await flush();
        engine.configure(pattern(...to));
        expect(snapshot().nextTrack?.tempo).toBe(next);
        // On screen the track is not at the step that now has its tempo.
        expect(snapshot().tempo.step).toBeNull();
    });

    it('goes on from its place when it is moved while the track is being started, and again after', async () => {
        const { engine, snapshot, flush } = setup({ config: pattern(110, 125, 140, 155) });
        engine.selectTrack(tracks[2], sourceOf(tracks), [], null, tracks, 1);
        engine.configure(pattern(116, 131, 146, 161));
        expect(snapshot().nextTrack?.tempo).toBe(146);
        await flush();
        engine.configure(pattern(111, 126, 141, 156));
        expect(snapshot().nextTrack?.tempo).toBe(146);
    });

    it('goes on from its place after tempos that no track has', async () => {
        const { engine, snapshot, flush } = setup({ config: pattern(110, 125, 140, 155) });
        engine.selectTrack(tracks[2], sourceOf(tracks), [], null, tracks, 1);
        await flush();
        engine.configure(pattern(50, 65, 80, 95));
        engine.configure(pattern(116, 131, 146, 161));
        expect(snapshot().nextTrack?.tempo).toBe(146);
    });

    it('is found again by its tempo when the steps were changed, not moved', async () => {
        const { engine, snapshot, flush } = setup({ config: pattern(110, 155) });
        engine.selectTrack(tracks[0], sourceOf(tracks), [], null, tracks, 0);
        await flush();
        engine.configure(pattern(155, 110));
        expect(snapshot().nextTrack?.tempo).toBe(155);
        engine.configure(pattern(140, 125));
        expect(snapshot().nextTrack?.tempo).toBe(140);
    });

    it('keeps the place of a track that failed, moved or edited before the retry', async () => {
        const { engine, player, snapshot, flush } = setup({ config: pattern(110, 125, 140, 155) });
        player.fail('playUri', new Error('Track is not available'));
        engine.selectTrack(tracks[2], sourceOf(tracks), [], null, tracks, 1);
        await flush();
        expect(snapshot().phase).toBe('error');
        engine.configure(pattern(116, 131, 146, 161));
        expect(snapshot().nextTrack?.tempo).toBe(146);

        engine.configure(pattern(125, 155, 140, 110));
        player.succeed('playUri');
        engine.retry();
        await flush();
        expect(snapshot().phase).toBe('playing');
        expect(snapshot().tempo.step).toBe(0);
        expect(snapshot().nextTrack?.tempo).toBe(155);
    });

    it('takes the step of a new pick, also of a track that failed before', async () => {
        const even = [110, 115, 120, 125, 130, 135, 140].map(tempo => track(`e${tempo}`, tempo));
        const at = (tempo: number) => even.findIndex(each => each.tempo === tempo);
        const { engine, player, snapshot, flush } = setup({ config: { ...pattern(120, 130, 140), bpmRange: 1 } });
        player.fail('playUri', new Error('Track is not available'));
        engine.selectTrack(even[at(130)], sourceOf(even), [], null, even, 1);
        await flush();
        engine.configure({ ...pattern(110, 120, 130), bpmRange: 1 });
        player.succeed('playUri');
        engine.selectTrack(even[at(130)], sourceOf(even), [], null, even, 2);
        await flush();
        expect(snapshot().tempo).toMatchObject({ step: 2, current: 130 });
        engine.configure({ ...pattern(115, 125, 135), bpmRange: 1 });
        expect(snapshot().nextTrack?.tempo).toBe(115);
    });

    it('is found by its tempo when the pattern was edited while it was off', async () => {
        const { engine, snapshot, flush } = setup({ config: pattern(110, 125, 140) });
        engine.selectTrack(tracks[1], sourceOf(tracks), [], null, tracks, 0);
        await flush();
        engine.configure({ ...pattern(110, 125, 140), tempoMode: 'single' });
        engine.configure({ ...pattern(125, 110, 155), tempoMode: 'single' });
        engine.configure(pattern(125, 110, 155));
        // 116 is at none of them.
        expect(snapshot().nextTrack?.tempo).toBe(125);
        engine.configure(pattern(110, 155, 125));
        expect(snapshot().nextTrack?.tempo).toBe(110);
    });

    it('starts from the first step when that step is gone', async () => {
        const { engine, snapshot, flush } = setup({ config: pattern(110, 125, 140, 155) });
        engine.selectTrack(tracks[6], sourceOf(tracks), [], null, tracks, 3);
        await flush();
        engine.configure(pattern(116, 131));
        expect(snapshot().nextTrack?.tempo).toBe(116);
    });
});
