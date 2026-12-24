import React from 'react';
import { StyleSheet } from 'react-native';
import { screen, userEvent } from '@testing-library/react-native';
import { track } from '../../engine/testing/harness';
import { TrackSource } from '../../engine/engine';
import { getPlaylistTracks } from '../../helpers/data';
import { NowPlayingContext } from '../../context/NowPlayingContext';
import { QueueContext } from '../../context/QueueContext';
import { ScreenOptions, navigation, renderScreen } from '../testing/harness';
import { DancesScreen } from '../Dances';
import { PlayerScreen } from '../Player';
import { TrackScreen } from '../Tracks';

jest.mock('react-native/Libraries/Utilities/useWindowDimensions', () => ({ __esModule: true, default: jest.fn() }));
jest.mock('@react-native-async-storage/async-storage', () => jest.requireActual('@react-native-async-storage/async-storage/jest/async-storage-mock'));
jest.mock('../../context/SpotifyContext', () => ({ AppContext: jest.requireActual<typeof import('react')>('react').createContext({}) }));
jest.mock('react-native-safe-area-context', () => jest.requireActual('react-native-safe-area-context/jest/mock').default);
jest.mock('@react-native-firebase/analytics', () => ({ getAnalytics: jest.fn(), logEvent: jest.fn() }));
jest.mock('@react-native-firebase/database', () => ({}));
jest.mock('../../helpers/data', () => ({ getPlaylistTracks: jest.fn() }));

// 28, 29 and 30 bars of waltz; 27 bars; a waltz saved at double; a rumba.
const all = [track('w29', 87), track('slow', 81), track('w28', 84), track('double', 174), track('rumba', 100), track('w30', 90)];
const DANCE = { tempoMode: 'dance', timerMode: 'off' } as const;

const seen: { queue: string[]; tempo: number | null; play: (source: TrackSource, tempo: number) => void } = { queue: [], tempo: null, play: () => {} };
const Watch = () => {
    const { queue } = React.useContext(QueueContext);
    const { selection, playInOrder } = React.useContext(NowPlayingContext);
    React.useEffect(() => {
        seen.queue = queue.map(({ id }) => id);
        seen.tempo = selection.tempo;
        seen.play = playInOrder;
    });
    return null;
};
const open = (options?: ScreenOptions) => renderScreen(
    <><TrackScreen route={{ params: { parent: { id: 'p1', name: 'Thursday class' } } }} navigation={navigation} /><Watch /></>, options,
);
const button = (name: string | RegExp) => screen.getByRole('button', { name });
const user = () => userEvent.setup({ advanceTimers: jest.advanceTimersByTimeAsync });
const press = (name: string | RegExp) => user().press(button(name));
const pick = (name: string | RegExp) => user().press(screen.getByRole('radio', { name }));
const rows = () => screen.queryAllByRole('button', { name: /(\d+|no) BPM$/ }).map(row => /Track (\w+)/.exec(row.props.accessibilityLabel)?.[1]);

beforeEach(() => {
    jest.clearAllMocks();
    jest.useFakeTimers();
    jest.spyOn(console, 'log').mockImplementation(() => {});
    (getPlaylistTracks as jest.Mock).mockResolvedValue(all);
});
afterEach(() => jest.useRealTimers());

describe('the tracks for a dance', () => {
    it('are those at its tempo, in bars a minute, and it says that others can be among them', async () => {
        const { changed } = await open({ settings: { timerMode: 'off' } });
        await pick('Dance');
        expect(changed).toHaveBeenCalledWith('tempoMode', 'dance');
        expect(rows()).toEqual(['w29', 'w28', 'w30']);
        expect(screen.getByText('28 to 30 bars a minute')).toBeTruthy();
        expect(screen.getByText('84 to 90 BPM')).toBeTruthy();
        expect(screen.getByText('Goes by tempo, not by dance. Other dances at the same tempo are played too.')).toBeTruthy();
        expect(button(/^Track w29, 29 bars/)).toBeTruthy();
        expect(screen.getByText('3 of 6 tracks')).toBeTruthy();
    });

    it('move by one bar a minute, and leave the tempo range alone', async () => {
        const { changed, advance } = await open({ settings: DANCE });
        await press('1 bar a minute slower');
        expect(screen.getByText('27 to 29 bars a minute')).toBeTruthy();
        expect(rows()).toEqual(['w29', 'slow', 'w28']);
        await advance(500);
        expect(changed.mock.calls).toEqual([['danceBars', 27]]);
    });

    it('take those at half and double when that is on', async () => {
        await open({ settings: DANCE });
        await pick('On');
        expect(rows()).toEqual(['w29', 'w28', 'double', 'w30']);
        expect(button(/^Track double, 29 bars/)).toBeTruthy();
        expect(screen.getByText('42 to 45 and 168 to 180')).toBeTruthy();
    });

    it('are what is played, from the top and round again, whatever tempo was chosen before', async () => {
        const { player, advance } = await open({ settings: { timerMode: 'off' } });
        await press('10 BPM faster');
        await advance(500);
        const tempo = seen.tempo;
        await pick('Dance');
        await press('Play from top');
        await advance(0);
        expect(player.callsOf('play')).toEqual(['play w29']);
        expect(seen.queue.slice(0, 2)).toEqual(['w28', 'w30']);
        expect(seen.tempo).toBe(tempo);
        await pick('One tempo');
        expect(screen.getByLabelText(`Only play tracks at ${tempo} to ${tempo! + 5} BPM`)).toBeTruthy();
    });

    it('are the right ones when Play comes right after a press', async () => {
        const { player, advance } = await open({ settings: { ...DANCE, danceBars: 29 } });
        // 29 to 31 bars, then 25 to 27: another first track.
        for (let i = 0; i < 4; i++) await press('1 bar a minute slower');
        await press('Play from top');
        await advance(1000);
        expect(player.callsOf('play')).toEqual(['play slow']);
        expect(new Set(seen.queue)).toEqual(new Set(['slow']));
    });

    it('are the right ones when a row is tapped right after a press', async () => {
        const { player, advance } = await open({ settings: DANCE });
        await press('1 bar a minute slower');
        await press(/^Track w29/);
        await advance(1000);
        expect(player.callsOf('play')).toEqual(['play w29']);
        expect(seen.queue.slice(0, 2)).toEqual(['slow', 'w28']);
    });

    it('are not those of the dance before when another is chosen right after a press', async () => {
        const { settings } = await open({ settings: DANCE });
        await press('1 bar a minute faster');
        await press('Waltz. Change dance');
        expect(settings().danceBars).toBe(29);
        expect(navigation.navigate).toHaveBeenCalledWith('Dances', { tracks: all });
    });

    it('leave alone what another playlist plays when it is any tempo here', async () => {
        const { setSetting } = await open({ settings: DANCE });
        await React.act(async () => seen.play({ id: 'other', name: 'Other', tracks: [track('x', 84), track('y', 84), track('z', 130)] }, 84));
        const before = seen.queue;
        await press('Any tempo');
        expect(rows()).toHaveLength(6);
        expect(seen.tempo).toBe(84);
        expect(seen.queue).toEqual(before);
        await setSetting('tempoMode', 'dance');
        expect(seen.queue).toEqual(before);
    });

    it('go on from a row that is tapped', async () => {
        const { player, advance } = await open({ settings: DANCE });
        await press(/^Track w28/);
        await advance(0);
        expect(player.callsOf('play')).toEqual(['play w28']);
        expect(seen.queue[0]).toBe('w30');
    });

    it('have their choices under each other with large text, so that no word breaks', async () => {
        const direction = () => StyleSheet.flatten(screen.getByLabelText('Tempo mode').props.style).flexDirection;
        const { unmount } = await open({ settings: DANCE });
        expect(direction()).toBe('row');
        await unmount();
        await open({ settings: DANCE, fontScale: 1.8 });
        expect(direction()).toBe('column');
        expect(screen.getByText('28 to 30 bars a minute')).toBeTruthy();
    });

    it('can be left for any tempo', async () => {
        const { settings } = await open({ settings: DANCE });
        await press('Any tempo');
        expect(settings().tempoMode).toBe('single');
        expect(rows()).toHaveLength(6);
    });
});

describe('no track for a dance', () => {
    it('offers those at double', async () => {
        (getPlaylistTracks as jest.Mock).mockResolvedValue([track('double', 174)]);
        const { settings } = await open({ settings: DANCE });
        expect(screen.getByText('No tracks at 84 to 90 BPM')).toBeTruthy();
        expect(screen.getByText('1 track is saved at double that, 168 to 180 BPM.')).toBeTruthy();
        await press('Include those too');
        expect(rows()).toEqual(['double']);
        expect(settings().danceHalfDouble).toBe(true);
    });

    it('leads to the other dances when there are none at half or double either', async () => {
        await open({ settings: { ...DANCE, dance: 'quickstep', danceBars: 60 } });
        expect(screen.getByText('The closest tempo in this playlist is 174 BPM, 44 bars a minute.')).toBeTruthy();
        await press('Choose another dance');
        expect(navigation.navigate).toHaveBeenCalledWith('Dances', { tracks: all });
    });
});

describe('the list of dances', () => {
    it('says how many tracks each has, and takes the one that is tapped at its own tempo', async () => {
        const { changed } = await renderScreen(
            <DancesScreen navigation={navigation} route={{ params: { tracks: all } }} />, { settings: { ...DANCE, danceBars: 26 } },
        );
        expect(screen.getAllByRole('radio')).toHaveLength(10);
        expect(screen.getByRole('radio', { name: 'Waltz, 28 to 30 bars · 84 to 90 BPM, 3 tracks' })).toBeChecked();
        await pick('Rumba, 24 to 26 bars · 96 to 104 BPM, 1 track');
        expect(changed.mock.calls).toEqual([['dance', 'rumba'], ['danceBars', 24]]);
        expect(navigation.goBack).toHaveBeenCalled();
        expect(screen.getByText(/WDSF Competition Rules 2027/)).toBeTruthy();
    });
});

describe('the player with a dance', () => {
    const player = async (options: ScreenOptions = {}) => {
        const Both = () => {
            const { playInOrder } = React.useContext(NowPlayingContext);
            React.useEffect(() => { start.now = () => playInOrder({ id: 'p1', name: 'Thursday class', tracks: all }, null); });
            return <><PlayerScreen navigation={navigation} /><Watch /></>;
        };
        const start = { now: () => {} };
        const view = await renderScreen(<Both />, { settings: { ...DANCE }, ...options });
        await React.act(async () => start.now());
        await view.advance(0);
        return view;
    };

    it('counts in bars a minute', async () => {
        await player();
        expect(screen.getByLabelText('Waltz, 28 to 30 bars a minute')).toBeTruthy();
        expect(screen.getByLabelText('This track: 29 bars a minute, 87 BPM')).toBeTruthy();
        expect(screen.queryByText(/87 BPM/)).toBeNull();
        expect(screen.getByLabelText('Next up · 28 bars: Track w28')).toBeTruthy();
    });

    it('changes the tempo from the next track, also for a Next that comes right after', async () => {
        const view = await player();
        for (let i = 0; i < 3; i++) await press('1 bar a minute slower');
        expect(screen.getByLabelText('Waltz, 25 to 27 bars a minute. From the next track')).toBeTruthy();
        await press('Next track');
        await view.advance(500);
        expect(view.player.callsOf('play').at(-1)).toBe('play slow');
        expect(view.settings().danceBars).toBe(25);
    });

    it('leads back to any tempo when no track fits', async () => {
        const view = await player();
        await view.setSetting('danceBars', 60);
        expect(screen.getByText('No tracks at this tempo. The tracks from before play on.')).toBeTruthy();
        await press('Any tempo');
        expect(view.settings().tempoMode).toBe('single');
        expect(seen.queue[0]).toBe('slow');
    });
});
