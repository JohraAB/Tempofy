import React from 'react';
import { Linking } from 'react-native';
import { act, render, screen, userEvent } from '@testing-library/react-native';
import { set } from '@react-native-firebase/database';
import { logEvent } from '@react-native-firebase/analytics';
import { AppContext } from '../../context/SpotifyContext';
import { TempoContext } from '../../context/TempoContext';
import { NowPlayingContext } from '../../context/NowPlayingContext';
import { SLOW_SAVE_MS, TempoScreen } from '../Tempo';

jest.mock('../../context/SpotifyContext', () => ({ AppContext: jest.requireActual<typeof import('react')>('react').createContext({}) }));
jest.mock('@react-native-async-storage/async-storage', () => jest.requireActual('@react-native-async-storage/async-storage/jest/async-storage-mock'));
jest.mock('@react-native-firebase/analytics', () => ({ getAnalytics: jest.fn(), logEvent: jest.fn() }));
jest.mock('@react-native-firebase/database', () => ({
    getDatabase: jest.fn(() => ({})),
    ref: jest.fn((_database, path) => path),
    set: jest.fn(),
    onValue: jest.fn(),
}));

const mockedSet = set as unknown as jest.Mock;
const navigation = { goBack: jest.fn(), dispatch: jest.fn(), setOptions: jest.fn(), navigate: jest.fn(), addListener: () => () => {} };
const START = new Date('2026-01-01T12:00:00.000Z').getTime();

const open = async (track?: object, allTempos: object = {}) => render(
    <AppContext.Provider value={{ user: { id: 'anna' } } as any}>
        <TempoContext.Provider value={{ allTempos } as any}>
            <TempoScreen navigation={navigation} route={{ params: track && { parent: track } }} />
        </TempoContext.Provider>
    </AppContext.Provider>,
);

const track = (tempo: number | null = 65) => ({ id: 't1', name: 'Night Signal', artists: [{ name: 'The Corduroys' }], tempo });
const button = (name: string) => screen.getByRole('button', { name });
const shown = () => button('Tap in time with the music').props.accessibilityValue.text;

const tapAt = async (...times: number[]) => {
    for (const time of times) {
        jest.setSystemTime(START + time);
        // Not userEvent: it lets time pass, and the time is what is measured.
        await act(async () => { button('Tap in time with the music').props.onClick({ stopPropagation: () => {} }); });
    }
};

beforeEach(() => {
    jest.clearAllMocks();
    jest.useFakeTimers();
    jest.setSystemTime(START);
    mockedSet.mockResolvedValue(undefined);
    jest.spyOn(console, 'log').mockImplementation(() => {});
});

afterEach(() => {
    jest.useRealTimers();
    jest.restoreAllMocks();
});

it('warns when another track is the one that is heard', async () => {
    const Playing = ({ uri }: { uri: string }) => {
        const base = React.useContext(NowPlayingContext);
        return (
            <NowPlayingContext.Provider value={{ ...base, phase: 'idle', spotifyState: { isPaused: false, playbackPosition: 0, track: { uri, name: 'Radio song', duration: 1000, artist: { name: 'Someone' } } } }}>
                <AppContext.Provider value={{ user: { id: 'anna' } } as any}>
                    <TempoContext.Provider value={{ allTempos: {} } as any}>
                        <TempoScreen navigation={navigation} route={{ params: { parent: { ...track(), uri: 'spotify:track:t1' } } }} />
                    </TempoContext.Provider>
                </AppContext.Provider>
            </NowPlayingContext.Provider>
        );
    };
    const { rerender } = await render(<Playing uri="spotify:track:other" />);
    expect(screen.getByText('You hear another track now: Radio song')).toBeTruthy();
    await rerender(<Playing uri="spotify:track:t1" />);
    expect(screen.queryByText(/You hear another track/)).toBeNull();
});

it('starts over when it is opened for another track', async () => {
    const screenFor = (item: object) => (
        <AppContext.Provider value={{ user: { id: 'anna' } } as any}>
            <TempoContext.Provider value={{ allTempos: {} } as any}>
                <TempoScreen navigation={navigation} route={{ params: { parent: item } }} />
            </TempoContext.Provider>
        </AppContext.Provider>
    );
    const { rerender } = await render(screenFor(track()));
    await userEvent.setup({ advanceTimers: jest.advanceTimersByTime }).press(button('Double tempo'));
    expect(button('Save 130 BPM')).toBeTruthy();
    await rerender(screenFor({ ...track(90), id: 't2', name: 'Other' }));
    expect(shown()).toBe('90 BPM');
    expect(screen.queryByRole('button', { name: /^Save/ })).toBeNull();
});

describe('correcting a track', () => {
    it("starts at Spotify's tempo with nothing to save", async () => {
        await open(track());
        expect(screen.getByText('The Corduroys · Spotify says 65 BPM')).toBeTruthy();
        expect(shown()).toBe('65 BPM');
        expect(screen.queryByRole('button', { name: /^Save/ })).toBeNull();
        expect(screen.queryByRole('button', { name: 'Back to 65 BPM' })).toBeNull();
        expect(button('Halve tempo').props.accessibilityState.disabled).toBe(true);
    });

    it('does not call a tempo from Tempofy Spotify\'s', async () => {
        await open(track(130), { t1: { tempo: 130 } });
        expect(screen.getByText('The Corduroys · Saved as 130 BPM')).toBeTruthy();
    });

    it('works without a known tempo', async () => {
        await open(track(null));
        expect(screen.getByText('The Corduroys · No BPM yet')).toBeTruthy();
        expect(shown()).toBe('No BPM yet');
        expect(button('Done')).toBeTruthy();
        await tapAt(0, 500);
        expect(screen.queryByRole('button', { name: /^Back to/ })).toBeNull();
        expect(button('Save 120 BPM').props.accessibilityState.disabled).toBe(false);
    });

    it('doubles, steps, and goes back', async () => {
        await open(track());
        await userEvent.press(button('Double tempo'));
        await userEvent.press(button('One BPM faster'));
        expect(shown()).toBe('131 BPM');
        await userEvent.press(button('One BPM slower'));
        await userEvent.press(button('Back to 65 BPM'));
        expect(shown()).toBe('65 BPM');
    });

    it('starts the count over after a pause', async () => {
        await open(track());
        await tapAt(0, 500, 1000);
        expect(shown()).toBe('120 BPM');
        expect(screen.getByText('3 taps. Keep going, or save.')).toBeTruthy();
        await tapAt(4000);
        expect(shown()).toBe('120 BPM');
        await tapAt(4400);
        expect(shown()).toBe('150 BPM');
    });

    it('saves the number on the button, and goes back', async () => {
        const item = track();
        await open(item);
        await tapAt(0, 700);
        await userEvent.press(button('Save 86 BPM'));
        expect(mockedSet).toHaveBeenCalledWith('/tempo/t1', expect.objectContaining({ tempo: 86, updatedBy: 'anna' }));
        expect(logEvent).toHaveBeenCalledWith(undefined, 'update_tempo', { value: 86 });
        expect(item.tempo).toBe(86);
        expect(navigation.dispatch).toHaveBeenCalledTimes(1);
    });

    it('says Done, and saves nothing, until the BPM is another one', async () => {
        await open(track());
        await userEvent.press(button('One BPM faster'));
        expect(screen.getByText('A new BPM is saved for everyone who uses Tempofy.')).toBeTruthy();
        expect(screen.queryByRole('button', { name: 'Done' })).toBeNull();
        await userEvent.press(button('One BPM slower'));
        await userEvent.press(button('Done'));
        expect(navigation.goBack).toHaveBeenCalledTimes(1);
        expect(mockedSet).not.toHaveBeenCalled();
    });

    it('does not save a new BPM when it is left with Back', async () => {
        await open(track());
        await userEvent.press(button('Double tempo'));
        await userEvent.press(button('Back'));
        expect(navigation.goBack).toHaveBeenCalledTimes(1);
        expect(mockedSet).not.toHaveBeenCalled();
    });

    it('cannot save a tempo outside 40 to 240', async () => {
        await open(track());
        await tapAt(0, 100);
        expect(shown()).toBe('600 BPM');
        expect(button('Save 600 BPM').props.accessibilityState.disabled).toBe(true);
        expect(screen.getByText('Tempos from 40 to 240 BPM can be saved')).toBeTruthy();
    });

    it('says when a save failed, keeps the number, and tries again', async () => {
        mockedSet.mockRejectedValueOnce(new Error('denied'));
        await open(track());
        await userEvent.press(button('Double tempo'));
        await userEvent.press(button('Save 130 BPM'));
        expect(screen.getByRole('alert', { name: /Couldn't save the BPM/ })).toBeTruthy();
        expect(shown()).toBe('130 BPM');
        expect(navigation.dispatch).not.toHaveBeenCalled();
        await userEvent.press(button('Try again'));
        expect(mockedSet).toHaveBeenCalledTimes(2);
        expect(navigation.dispatch).toHaveBeenCalledTimes(1);
    });

    it.each(['One BPM faster', 'Back to 65 BPM'])('has nothing to try again after %s', async (name) => {
        mockedSet.mockRejectedValueOnce(new Error('denied'));
        await open(track());
        await userEvent.press(button('Double tempo'));
        await userEvent.press(button('Save 130 BPM'));
        await userEvent.press(button(name));
        expect(screen.queryByRole('button', { name: 'Try again' })).toBeNull();
        expect(mockedSet).toHaveBeenCalledTimes(1);
    });

    it('cannot be changed while it is being saved', async () => {
        mockedSet.mockReturnValue(new Promise(() => {}));
        await open(track());
        await userEvent.press(button('Double tempo'));
        await userEvent.press(button('Save 130 BPM'));
        for (const name of ['One BPM faster', 'Halve tempo', 'Tap in time with the music']) {
            expect(button(name).props.accessibilityState.disabled).toBe(true);
        }
        await userEvent.press(button('One BPM faster'));
        expect(shown()).toBe('130 BPM');
    });

    it('says so when a save gets no answer, and does not go back twice', async () => {
        let finish: () => void = () => {};
        mockedSet.mockReturnValue(new Promise<void>((resolve) => { finish = resolve; }));
        const item = track();
        const view = await open(item);
        await userEvent.press(button('Double tempo'));
        await userEvent.press(button('Save 130 BPM'));
        expect(button('Save 130 BPM').props.accessibilityState.busy).toBe(true);
        await act(async () => { jest.advanceTimersByTime(SLOW_SAVE_MS); });
        expect(screen.getByRole('alert', { name: /Still saving/ })).toBeTruthy();

        await view.unmount();
        await act(async () => finish());
        expect(item.tempo).toBe(130);
        expect(navigation.dispatch).not.toHaveBeenCalled();
    });
});

describe('without a track', () => {
    it('counts, and has nothing to save', async () => {
        await open();
        expect(screen.getByText('BPM counter')).toBeTruthy();
        await tapAt(0, 500);
        expect(shown()).toBe('120 BPM');
        expect(screen.queryByRole('button', { name: /^Save/ })).toBeNull();
        await userEvent.press(button('Back'));
        expect(navigation.goBack).toHaveBeenCalledTimes(1);
    });
});

it('leads to the track in Spotify, and shows all of its name', async () => {
    const openURL = jest.spyOn(Linking, 'openURL').mockResolvedValue(undefined);
    jest.spyOn(Linking, 'canOpenURL').mockResolvedValue(true);
    await open({ ...track(), uri: 'spotify:track:t1' });
    expect(screen.getByText('Night Signal').props.numberOfLines).toBeUndefined();
    expect(screen.getByTestId('spotify-logo')).toBeTruthy();
    await userEvent.setup({ advanceTimers: jest.advanceTimersByTimeAsync }).press(screen.getByRole('link', { name: 'Open Spotify' }));
    expect(openURL).toHaveBeenCalledWith('spotify:track:t1');
});
