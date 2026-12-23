import { TAP_GUARD_MS, TapGuard } from '../tapGuard';

const setup = () => {
    let now = 1000;
    let resting = false;
    let publish = () => {};
    const guard = new TapGuard((listener) => {
        publish = listener;
        return () => {};
    }, () => resting, { now: () => now, setTimeout, clearTimeout: () => {} });
    return {
        guard,
        pass: (ms: number) => { now += ms; },
        rest: (value: boolean) => { resting = value; publish(); },
        publish: () => publish(),
    };
};

it('takes taps while nothing changes', () => {
    const { guard, publish } = setup();
    publish();
    expect(guard.accept()).toBe(true);
});

it('drops taps for a moment after a rest starts', () => {
    const { guard, pass, rest, publish } = setup();
    rest(true);
    pass(TAP_GUARD_MS - 1);
    publish();
    expect(guard.accept()).toBe(false);
    pass(1);
    expect(guard.accept()).toBe(true);
});

it('drops taps for a moment after a rest ends by itself, also when it was made longer', () => {
    const { guard, pass, rest } = setup();
    rest(true);
    // A tap that was dropped is not an act of the user.
    expect(guard.accept()).toBe(false);
    pass(20000);
    rest(false);
    expect(guard.accept()).toBe(false);
    pass(TAP_GUARD_MS);
    expect(guard.accept()).toBe(true);
});

it('takes taps at once after a rest that the user ended', () => {
    const { guard, pass, rest } = setup();
    rest(true);
    pass(5000);
    expect(guard.accept()).toBe(true);
    rest(false);
    expect(guard.accept()).toBe(true);

    rest(true);
    guard.act();
    rest(false);
    expect(guard.accept()).toBe(true);
});

it('does not count what was pressed before the rest', () => {
    const { guard, pass, rest } = setup();
    guard.accept();
    rest(true);
    pass(20000);
    rest(false);
    expect(guard.accept()).toBe(false);
});
