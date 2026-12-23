import React, { useState } from 'react';
import { StyleSheet } from 'react-native';
import { act, fireEvent, render, screen, userEvent } from '@testing-library/react-native';
import { Artwork, Banner, Button, HOLD_DELAY_MS, HOLD_REPEAT_MS, IconButton, ListRow, SearchField, SegmentedControl, SkeletonRow, Slider, SortChip, Stepper, StepperProps, Toast } from '..';
import { MIN_TOUCH_SIZE, typography } from '../../../theme';

const styleOf = (element: { props: Record<string, any> }) => StyleSheet.flatten(element.props.style);

beforeEach(() => jest.useFakeTimers());
afterEach(() => jest.useRealTimers());

describe('typography', () => {
    it('has no text under 14 px', () => {
        for (const style of Object.values(typography)) {
            expect(style.fontSize).toBeGreaterThanOrEqual(14);
        }
    });
});

describe('Button', () => {
    it('is a labelled button that can be pressed', async () => {
        const onPress = jest.fn();
        await render(<Button title="Play" onPress={onPress} />);
        await userEvent.press(screen.getByRole('button', { name: 'Play' }));
        expect(onPress).toHaveBeenCalledTimes(1);
    });

    it.each([
        ['disabled', { disabled: true }, { disabled: true, busy: false }],
        ['loading', { loading: true }, { disabled: true, busy: true }],
    ])('cannot be pressed while %s, and says so', async (_name, props, state) => {
        const onPress = jest.fn();
        await render(<Button title="Save" onPress={onPress} {...props} />);
        const button = screen.getByRole('button', { name: 'Save' });
        await userEvent.press(button);
        expect(onPress).not.toHaveBeenCalled();
        expect(button.props.accessibilityState).toEqual(state);
    });

    it.each([
        ['primary', 'large', 56],
        ['secondary', 'medium', 52],
        ['primary', 'small', 48],
        ['quiet', 'large', MIN_TOUCH_SIZE],
    ] as const)('is tall enough to hit: %s %s', async (variant, size, height) => {
        await render(<Button title="Go" variant={variant} size={size} onPress={() => {}} />);
        expect(styleOf(screen.getByRole('button')).minHeight).toBe(height);
    });
});

describe('IconButton', () => {
    it('has a name, a state and at least 44 px a side', async () => {
        const onPress = jest.fn();
        await render(<IconButton icon="pin" label="Unpin Salsa" size={20} selected onPress={onPress} />);
        const button = screen.getByRole('button', { name: 'Unpin Salsa', selected: true });
        expect(styleOf(button)).toMatchObject({ width: 44, height: 44 });
        await userEvent.press(button);
        expect(onPress).toHaveBeenCalledTimes(1);
    });
});

describe('SegmentedControl', () => {
    const options = [
        { value: 'off', label: 'Off' },
        { value: 'skip', label: 'Auto-skip' },
        { value: 'rest', label: 'Auto-rest', tone: 'info' as const },
    ];

    it('says which segment is chosen, and is 48 px high', async () => {
        await render(<SegmentedControl label="Timer" options={options} value="skip" onChange={() => {}} />);
        expect(screen.getByRole('radio', { name: 'Auto-skip' }).props.accessibilityState).toMatchObject({ checked: true, selected: true });
        expect(screen.getByRole('radio', { name: 'Off' }).props.accessibilityState).toMatchObject({ checked: false });
        expect(styleOf(screen.getByRole('radio', { name: 'Off' })).minHeight).toBe(48);
    });

    it('reports a new choice, not the one that is already made', async () => {
        const onChange = jest.fn();
        await render(<SegmentedControl label="Timer" options={options} value="skip" onChange={onChange} />);
        await userEvent.press(screen.getByRole('radio', { name: 'Auto-skip' }));
        expect(onChange).not.toHaveBeenCalled();
        await userEvent.press(screen.getByRole('radio', { name: 'Auto-rest' }));
        expect(onChange).toHaveBeenCalledWith('rest');
    });
});

describe('Stepper', () => {
    const changes = jest.fn();
    const Play = ({ start, ...props }: { start: number } & Partial<StepperProps>) => {
        const [value, setValue] = useState(start);
        return (
            <Stepper
                label="Play"
                value={value}
                onChange={(next) => { changes(next); setValue(next); }}
                min={10}
                max={300}
                step={5}
                unit="seconds"
                format={seconds => `${seconds} s`}
                {...props}
            />
        );
    };
    const reading = () => screen.getByRole('adjustable', { name: 'Play' }).props.accessibilityValue.text;

    beforeEach(() => changes.mockClear());

    it('steps once per tap', async () => {
        await render(<Play start={60} />);
        await userEvent.press(screen.getByRole('button', { name: 'Play 5 seconds more' }));
        expect(reading()).toBe('65 s');
        await userEvent.press(screen.getByRole('button', { name: 'Play 5 seconds less' }));
        expect(reading()).toBe('60 s');
        expect(changes).toHaveBeenCalledTimes(2);
    });

    it('repeats while held, and stops when let go', async () => {
        await render(<Play start={60} />);
        await userEvent.longPress(screen.getByRole('button', { name: 'Play 5 seconds more' }), {
            duration: HOLD_DELAY_MS + 3 * HOLD_REPEAT_MS + 10,
        });
        const held = changes.mock.calls.map(([value]) => value);
        expect(held.length).toBeGreaterThanOrEqual(3);
        expect(held).toEqual(held.map((_, index) => 65 + index * 5));

        await act(async () => { jest.advanceTimersByTime(2000); });
        expect(changes).toHaveBeenCalledTimes(held.length);
    });

    it('stops repeating at the limit', async () => {
        await render(<Play start={290} />);
        await userEvent.longPress(screen.getByRole('button', { name: 'Play 5 seconds more' }), { duration: 3000 });
        expect(changes.mock.calls).toEqual([[295], [300]]);
        expect(screen.getByRole('button', { name: 'Play 5 seconds more' }).props.accessibilityState.disabled).toBe(true);
    });

    it('stops repeating when it is removed while held', async () => {
        const view = await render(<Play start={60} />);
        await fireEvent(screen.getByRole('button', { name: 'Play 5 seconds more' }), 'longPress');
        const before = changes.mock.calls.length;
        await view.unmount();
        jest.advanceTimersByTime(2000);
        expect(changes).toHaveBeenCalledTimes(before);
    });

    it('does not go past a limit with an uneven step', async () => {
        await render(<Play start={12} />);
        await userEvent.press(screen.getByRole('button', { name: 'Play 5 seconds less' }));
        expect(changes).toHaveBeenCalledWith(10);
    });

    it('has big steps when asked', async () => {
        await render(<Play start={60} bigStep={10} />);
        await userEvent.press(screen.getByRole('button', { name: 'Play 10 seconds more' }));
        await userEvent.press(screen.getByRole('button', { name: 'Play 10 seconds less' }));
        expect(changes.mock.calls).toEqual([[70], [60]]);
    });

    it('can be adjusted by a screen reader', async () => {
        await render(<Play start={60} />);
        const adjustable = screen.getByRole('adjustable', { name: 'Play' });
        await fireEvent(adjustable, 'accessibilityAction', { nativeEvent: { actionName: 'increment' } });
        expect(reading()).toBe('65 s');
    });
});

describe('SearchField', () => {
    it('reports what is typed, and clears', async () => {
        const onChangeText = jest.fn();
        const view = await render(<SearchField value="" onChangeText={onChangeText} placeholder="Search playlists" />);
        expect(screen.queryByRole('button', { name: 'Clear search' })).toBeNull();
        await fireEvent.changeText(screen.getByLabelText('Search playlists'), 'salsa');
        expect(onChangeText).toHaveBeenCalledWith('salsa');

        await view.rerender(<SearchField value="salsa" onChangeText={onChangeText} placeholder="Search playlists" />);
        await userEvent.press(screen.getByRole('button', { name: 'Clear search' }));
        expect(onChangeText).toHaveBeenLastCalledWith('');
    });
});

describe('SortChip', () => {
    it('says whether it is chosen', async () => {
        const onPress = jest.fn();
        await render(<SortChip label="A to Z" selected onPress={onPress} />);
        const chip = screen.getByRole('radio', { name: 'A to Z' });
        expect(chip.props.accessibilityState).toMatchObject({ checked: true });
        await userEvent.press(chip);
        expect(onPress).toHaveBeenCalledTimes(1);
    });
});

describe('ListRow', () => {
    it('reads as one button, apart from what trails it', async () => {
        const onPress = jest.fn();
        const onPin = jest.fn();
        await render(
            <ListRow title="Salsa" subtitle="12 tracks" onPress={onPress} trailing={<IconButton icon="pin" label="Pin Salsa" onPress={onPin} />} />,
        );
        await userEvent.press(screen.getByRole('button', { name: 'Pin Salsa' }));
        expect(onPress).not.toHaveBeenCalled();
        await userEvent.press(screen.getByRole('button', { name: 'Salsa, 12 tracks' }));
        expect(onPress).toHaveBeenCalledTimes(1);
    });

    it('says in words that a track is playing', async () => {
        await render(<ListRow title="Night Signal" subtitle="The Corduroys" playing onPress={() => {}} />);
        expect(screen.getByRole('button', { name: 'Playing, Night Signal, The Corduroys', selected: true })).toBeTruthy();
    });
});

describe('Artwork', () => {
    const inTree = { includeHiddenElements: true };

    it('falls back to a letter without a picture, and when the picture fails', async () => {
        const view = await render(<Artwork title="🔥 élan" />);
        expect(screen.getByText('É', inTree)).toBeTruthy();

        await view.rerender(<Artwork title="Salsa" uri="https://example.com/a.jpg" />);
        expect(screen.queryByText('S', inTree)).toBeNull();
        await fireEvent(screen.getByTestId('artwork-image', inTree), 'error');
        expect(screen.getByText('S', inTree)).toBeTruthy();
    });
});

describe('Banner', () => {
    it('is announced as an alert and offers one way out', async () => {
        const onAction = jest.fn();
        await render(<Banner title="Lost the connection to Spotify" message="Open Spotify." actionLabel="Reconnect" onAction={onAction} />);
        expect(screen.getByRole('alert', { name: 'Lost the connection to Spotify. Open Spotify.' })).toBeTruthy();
        await userEvent.press(screen.getByRole('button', { name: 'Reconnect' }));
        expect(onAction).toHaveBeenCalledTimes(1);
    });
});

describe('Toast', () => {
    it('goes away by itself, once', async () => {
        const onDismiss = jest.fn();
        await render(<Toast message="Couldn't play it" onDismiss={onDismiss} duration={5000} />);
        expect(screen.getByRole('alert', { name: "Couldn't play it" })).toBeTruthy();
        await act(async () => { jest.advanceTimersByTime(4999); });
        expect(onDismiss).not.toHaveBeenCalled();
        await act(async () => { jest.advanceTimersByTime(20000); });
        expect(onDismiss).toHaveBeenCalledTimes(1);
    });

    it('stays when nobody removes it, and has an action', async () => {
        const onAction = jest.fn();
        await render(<Toast message="Couldn't play it" actionLabel="Try again" onAction={onAction} />);
        await userEvent.press(screen.getByRole('button', { name: 'Try again' }));
        expect(onAction).toHaveBeenCalledTimes(1);
    });
});

describe('SkeletonRow', () => {
    it('is hidden from screen readers', async () => {
        await render(<SkeletonRow />);
        expect(screen.queryByTestId('skeleton-row')).toBeNull();
        expect(screen.getByTestId('skeleton-row', { includeHiddenElements: true })).toBeTruthy();
    });
});

describe('Slider', () => {
    const drag = (dx: number, touches = 1) => ({
        nativeEvent: { touches: [], changedTouches: [] },
        touchHistory: {
            touchBank: [{ touchActive: true, startPageX: 0, startPageY: 0, startTimeStamp: 0, currentPageX: dx, currentPageY: 0, currentTimeStamp: 2, previousPageX: 0, previousPageY: 0, previousTimeStamp: 1 }],
            numberActiveTouches: touches, indexOfSingleActiveTouch: 0, mostRecentTimeStamp: 2,
        },
    });
    const setup = async () => {
        const onSlide = jest.fn();
        const onSlideEnd = jest.fn();
        await render(<Slider label="Tempo" value={130} min={60} max={200} step={2} valueText="130 BPM" onSlide={onSlide} onSlideEnd={onSlideEnd} />);
        const thumb = screen.getByTestId('slider-thumb');
        await fireEvent(thumb.parent as never, 'layout', { nativeEvent: { layout: { width: 280 } } });
        return { onSlide, onSlideEnd, thumb };
    };

    it('follows the thumb, and takes the number where it is let go', async () => {
        const { onSlide, onSlideEnd, thumb } = await setup();
        await fireEvent(thumb, 'responderGrant', drag(0));
        await fireEvent(thumb, 'responderMove', drag(20));
        expect(onSlide).toHaveBeenLastCalledWith(140);
        expect(onSlideEnd).not.toHaveBeenCalled();
        await fireEvent(thumb, 'responderRelease', drag(20));
        expect(onSlideEnd).toHaveBeenLastCalledWith(140);
    });

    it('changes nothing when it is only touched', async () => {
        const { onSlide, onSlideEnd, thumb } = await setup();
        await fireEvent(thumb, 'responderGrant', drag(0));
        await fireEvent(thumb, 'responderRelease', drag(0));
        expect(onSlide).not.toHaveBeenCalled();
        expect(onSlideEnd).not.toHaveBeenCalled();
    });

    it('moves a step at a time for a screen reader', async () => {
        const { onSlideEnd } = await setup();
        await fireEvent(screen.getByLabelText('Tempo'), 'accessibilityAction', { nativeEvent: { actionName: 'increment' } });
        expect(onSlideEnd).toHaveBeenLastCalledWith(132);
    });
});
