import { act, renderHook } from '@testing-library/react-native';
import { TEMPO_SETTLE_MS, useTempoStepper } from '../useTempoStepper';

const setup = async (tempo: number | null = 128, fallback: number | null = 120) => {
    const onChoose = jest.fn();
    const view = await renderHook(() => useTempoStepper({ tempo, fallback, min: 60, max: 200, onChoose }));
    return { ...view, onChoose };
};

beforeEach(() => jest.useFakeTimers());
afterEach(() => jest.useRealTimers());

it('shows each press at once and takes the last one', async () => {
    const { result, onChoose } = await setup();
    await act(async () => { result.current.step(10); result.current.step(10); });
    expect(result.current.shown).toBe(148);
    expect(result.current.pending).toBe(true);
    expect(onChoose).not.toHaveBeenCalled();
    await act(async () => { jest.advanceTimersByTime(TEMPO_SETTLE_MS); });
    expect(onChoose.mock.calls).toEqual([[148]]);
});

it('stops at the limits', async () => {
    const { result } = await setup(198);
    let moved: boolean[] = [];
    await act(async () => { moved = [result.current.step(10), result.current.step(10)]; });
    expect(moved).toEqual([true, false]);
    expect(result.current).toMatchObject({ shown: 200, canMore: false, canLess: true });
});

it('starts from the fallback when no tempo is chosen, and nowhere without one', async () => {
    const { result } = await setup(null);
    expect(result.current).toMatchObject({ shown: null, at: 120 });
    await act(async () => { result.current.step(-2); });
    expect(result.current.shown).toBe(118);

    const nowhere = await setup(null, null);
    expect(nowhere.result.current).toMatchObject({ canLess: false, canMore: false });
    expect(nowhere.result.current.step(2)).toBe(false);
});

it('takes a tempo that was just pressed when the screen closes, but not one that was dropped', async () => {
    const closed = await setup();
    await act(async () => { closed.result.current.step(2); });
    await closed.unmount();
    expect(closed.onChoose).toHaveBeenCalledWith(130);

    const dropped = await setup();
    await act(async () => { dropped.result.current.step(2); dropped.result.current.cancel(); });
    await dropped.unmount();
    expect(dropped.onChoose).not.toHaveBeenCalled();
});

it('does not take the tempo that already applies', async () => {
    const { result, onChoose } = await setup();
    await act(async () => { result.current.choose(128); });
    expect(onChoose).not.toHaveBeenCalled();
});

it('takes a press from somewhere else first, so that the last press counts', async () => {
    const screen = await setup();
    const remote = await setup();
    const order: string[] = [];
    screen.onChoose.mockImplementation(tempo => order.push(`screen ${tempo}`));
    remote.onChoose.mockImplementation(tempo => order.push(`remote ${tempo}`));
    await act(async () => { screen.result.current.step(10); });
    await act(async () => { remote.result.current.step(-2); remote.result.current.step(-2); });
    await act(async () => { jest.advanceTimersByTime(TEMPO_SETTLE_MS); });
    expect(order).toEqual(['screen 138', 'remote 124']);
});
