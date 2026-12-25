import React, { useContext } from 'react';
import { AppState, Linking, StyleSheet } from 'react-native';
import { stepsFromTempos } from '../../engine/patterns';
import { colors } from '../../theme';
import { act, screen, userEvent, within } from '@testing-library/react-native';
import { NowPlayingBar } from '../../components/NowPlayingBar';
import { NowPlayingContext } from '../../context/NowPlayingContext';
import { track } from '../../engine/testing/harness';
import { NO_TAGS } from '../../helpers/tags';
import { ScreenOptions, navigation, renderScreen, setWindow } from '../testing/harness';
import { PlayerScreen } from '../Player';

jest.mock('react-native/Libraries/Utilities/useWindowDimensions', () => ({ __esModule: true, default: jest.fn() }));
jest.mock('@react-native-async-storage/async-storage', () => jest.requireActual('@react-native-async-storage/async-storage/jest/async-storage-mock'));
jest.mock('../../context/SpotifyContext', () => ({ AppContext: jest.requireActual<typeof import('react')>('react').createContext({}) }));
jest.mock('react-native-safe-area-context', () => jest.requireActual('react-native-safe-area-context/jest/mock').default);
jest.mock('@react-native-firebase/analytics', () => ({ getAnalytics: jest.fn(), logEvent: jest.fn() }));
jest.mock('@react-native-firebase/database', () => ({}));

const mockNavigate = jest.fn();
let mockRoute: string | undefined;
jest.mock('../../navigation', () => ({
    navigationRef: { isReady: () => true, navigate: (...args: unknown[]) => mockNavigate(...args) },
    useCurrentRoute: () => mockRoute,
}));

const a = track('a', 128);
const b = track('b', 130);
const fast = track('fast', 150);
const slow = track('slow', 110);
const source = { id: 'p1', name: 'Thursday spin class', tracks: [a, b, fast, slow] };

let now: React.ContextType<typeof NowPlayingContext>;
const Spy = () => {
    // eslint-disable-next-line react-hooks/globals
    now = useContext(NowPlayingContext);
    return null;
};

const open = (element: React.ReactNode, options?: ScreenOptions) => renderScreen(<><Spy />{element}</>, options);
const player = (options?: ScreenOptions) => open(<PlayerScreen navigation={navigation} />, options);

/** Track a plays at 128, and b is next. */
const play = () => act(async () => {
    now.selectTrack(a, source, [b], 128, [a, b]);
    await jest.advanceTimersByTimeAsync(0);
});
const button = (name: string | RegExp) => screen.getByRole('button', { name });
const press = (name: string | RegExp) => userEvent.setup({ advanceTimers: jest.advanceTimersByTimeAsync }).press(button(name));

beforeEach(() => {
    jest.clearAllMocks();
    jest.useFakeTimers();
    jest.spyOn(console, 'log').mockImplementation(() => {});
    mockRoute = 'Playlist';
});
afterEach(() => jest.useRealTimers());

describe('the player', () => {
    it('says so when nothing is playing', async () => {
        await player();
        expect(screen.getByText('Nothing is playing')).toBeTruthy();
        await press('Back');
        expect(navigation.goBack).toHaveBeenCalled();
    });

    it('shows the track, where it is from, the time left and what is next', async () => {
        const { advance, report, player: spotify } = await player();
        await play();
        await report(spotify.playerState());
        await advance(18000);
        expect(screen.getByText('Now playing')).toBeTruthy();
        expect(screen.getByText('Track a')).toBeTruthy();
        expect(screen.getByText('Thursday spin class')).toBeTruthy();
        expect(screen.getByText('0:42')).toBeTruthy();
        expect(screen.getByLabelText('Rest starts in 0:42')).toBeTruthy();
        expect(screen.getByLabelText('Next up: Track b')).toBeTruthy();
        expect(screen.getByLabelText('0:18 of 3:20')).toBeTruthy();
    });

    it('names one track during a rest: the one that waits, as the next up', async () => {
        const { advance, settle } = await player();
        await play();
        await advance(60000);
        await settle();
        expect(screen.getAllByText(/Next up/)).toHaveLength(1);
        expect(screen.getByText('Track b')).toBeTruthy();
        expect(screen.queryByText('Track a')).toBeNull();
        expect(screen.getByLabelText(/^Next track starts in 0:/)).toBeTruthy();
        // Where it is going to start, and not how far it has come.
        expect(screen.getByLabelText(/^Starts at 0:/)).toBeTruthy();
        // "Start now" is what Next would do, and nobody has heard this track.
        expect(screen.queryByRole('button', { name: 'Next track' })).toBeNull();
        expect(screen.queryByRole('button', { name: /^Tags and BPM/ })).toBeNull();
    });

    it('makes a rest 15 seconds longer, and ends it', async () => {
        const { advance, settle } = await player();
        await play();
        await advance(60000);
        await settle();
        const before = now.pauseEndsAt ?? 0;
        await press('Rest 15 seconds longer');
        expect(now.pauseEndsAt).toBe(before + 15000);

        await advance(700);
        await press('Start the next track now');
        await advance(100);
        expect(now.phase).toBe('playing');
        // The user ended it, so the button works at once.
        await press('Pause');
        await advance(100);
        expect(now.phase).toBe('paused');
        await press('Play');
        await advance(100);
        expect(screen.getByText('Now playing')).toBeTruthy();
        expect(screen.getByText('Track b')).toBeTruthy();
    });

    it('stays paused after a rest when asked', async () => {
        const { advance, settle } = await player();
        await play();
        await advance(60000);
        await settle();
        await press('Stay paused');
        await advance(60000);
        expect(screen.getByText('Paused')).toBeTruthy();
        expect(button('Play')).toBeTruthy();
    });

    it('says that the same track goes on after a rest of Auto-rest, and what comes later', async () => {
        const { advance, settle } = await player({ settings: { timerMode: 'rest', afterRest: 'sameTrack' } });
        await play();
        expect(screen.getByText('Plays 60 s, rests 20 s,\nthen the same track goes on.')).toBeTruthy();
        await advance(60000);
        await settle();
        expect(screen.getByLabelText(/^The music goes on in 0:/)).toBeTruthy();
        // Next is not the same as going on here, so it stays.
        expect(button('Next track')).toBeTruthy();
        expect(screen.getByText('Track a')).toBeTruthy();
        expect(screen.getByLabelText('Next up: Track b')).toBeTruthy();
        expect(button('Start the music now')).toBeTruthy();
    });

    it('drops a tap that was meant for the button before the rest started or ended', async () => {
        const { player: spotify, advance, settle } = await player();
        await play();
        await advance(60000);
        await settle();
        expect(now.phase).toBe('resting');
        // Meant for Pause.
        await press('Start the next track now');
        expect(now.phase).toBe('resting');
        // Until the rest is just over.
        while (now.phase === 'resting') await advance(100);
        await advance(100);
        const calls = spotify.callsOf('pause').length;
        // Meant for "Start now".
        await press('Pause');
        await advance(100);
        expect(now.phase).toBe('playing');
        expect(spotify.callsOf('pause')).toHaveLength(calls);
        await advance(600);
        await press('Pause');
        await advance(100);
        expect(now.phase).toBe('paused');
    });

    it.each([[390, 1], [375, 1], [360, 1], [390, 1.12], [390, 1.6]])('keeps the room of the buttons of a rest, in the same place, while it plays (%s wide, text %s)', async (width, fontScale) => {
        const { advance, settle } = await player({ fontScale });
        setWindow({ width, fontScale });
        await play();
        const row = (hidden: boolean) => {
            const more = screen.getByRole('button', { name: 'Rest 15 seconds longer', includeHiddenElements: hidden });
            const group = more.parent!;
            return { inside: StyleSheet.flatten(group.props.style), around: StyleSheet.flatten(group.parent!.props.style) };
        };
        expect(screen.queryByRole('button', { name: 'Rest 15 seconds longer' })).toBeNull();
        const playing = row(true);
        // Never by wrapping: the width of the digits must not decide.
        expect(playing.around?.flexWrap).toBeUndefined();
        await advance(60000);
        await settle();
        const resting = row(false);
        expect({ ...resting.inside, opacity: undefined }).toEqual({ ...playing.inside, opacity: undefined });
        expect(resting.around).toEqual(playing.around);
    });

    it.each([[390, 1, true], [360, 1, false], [390, 1.2, false]])('decides by the window whether the time and the buttons share a line (%s wide, text %s)', async (width, fontScale, oneLine) => {
        await player();
        setWindow({ width, fontScale });
        await play();
        const time = screen.getByRole('timer');
        expect(StyleSheet.flatten(time.parent!.props.style)?.flexDirection).toBe(oneLine ? 'row' : undefined);
    });

    it('shows the time of the music in pink and the time of a rest in blue', async () => {
        const { advance, settle } = await player();
        await play();
        const digits = () => StyleSheet.flatten(within(screen.getByRole('timer')).getByText(/^\d:\d\d$/).props.style).color;
        expect(digits()).toBe(colors.link);
        await advance(60000);
        await settle();
        expect(digits()).toBe(colors.info);
    });

    it('takes Pause at once after a Next that ended a rest', async () => {
        const { advance, settle } = await player({ settings: { afterRest: 'sameTrack' } });
        await play();
        await advance(60000);
        await settle();
        await advance(1000);
        await press('Next track');
        await advance(100);
        await press('Pause');
        await advance(100);
        expect(now.phase).toBe('paused');

    });

    it('takes Next at once after the user started the track that waited', async () => {
        const c = track('c', 131);
        const { advance, settle } = await player();
        await act(async () => {
            now.selectTrack(a, source, [b, c], 128, [a, b, c]);
            await jest.advanceTimersByTimeAsync(0);
        });
        await advance(60000);
        await settle();
        await advance(1000);
        await press('Start the next track now');
        await advance(0);
        await press('Next track');
        await advance(100);
        // It is the one that plays, and not the one that is next.
        expect(screen.queryByText('Track b')).toBeNull();
        expect(screen.getByText('Track c')).toBeTruthy();
    });

    it('gives every track the same room, however long its names are', async () => {
        await player();
        await play();
        expect(screen.getByText('Track a').props.numberOfLines).toBe(1);
        expect(screen.getAllByText(a.artists[0].name)[0].props.numberOfLines).toBe(1);
    });

    it('takes Next at once in a rest after which the same track goes on', async () => {
        const { advance, settle } = await player({ settings: { afterRest: 'sameTrack' } });
        await play();
        await advance(60000);
        await settle();
        expect(now.phase).toBe('resting');
        await press('Next track');
        await advance(100);
        expect(screen.getByText('Track b')).toBeTruthy();
        expect(now.phase).toBe('playing');
    });

    it('takes new times at once, and says so when they have passed already', async () => {
        const { advance, settle } = await player();
        await play();
        await press('Rest 5 seconds more');
        expect(screen.getByText('Plays 60 s, rests 25 s,\nthen the next track.')).toBeTruthy();
        await press('Play 5 seconds more');
        expect(now.countdownTotal).toBe(65000);
        expect(screen.queryByText(/next round|Time is up/)).toBeNull();
        await advance(61000);
        for (let i = 0; i < 2; i++) await press('Play 5 seconds less');
        expect(screen.getByText('Time is up. 5 s more')).toBeTruthy();
        await advance(5000);
        await settle();
        expect(now.phase).toBe('resting');
        expect(screen.queryByText('Time is up. 5 s more')).toBeNull();
        await press('Rest 5 seconds more');
        expect(now.pauseTotal).toBe(30000);
        await advance(23000);
        await press('Rest 5 seconds less');
        await press('Rest 5 seconds less');
        expect(screen.getByText('Time is up. 5 s more')).toBeTruthy();
    });

    it('goes to the next track without a rest with Auto-skip', async () => {
        const { advance, settle } = await player({ settings: { timerMode: 'skip' } });
        await play();
        expect(screen.getByLabelText('Next track starts in 1:00')).toBeTruthy();
        await advance(60000);
        await settle();
        await advance(100);
        expect(screen.getByText('Now playing')).toBeTruthy();
        expect(screen.getByText('Track b')).toBeTruthy();
        // The user's hand was not on a button that has changed.
        await press('Pause');
        await advance(100);
        expect(now.phase).toBe('paused');
    });

    it('lets a rest end as it began when the timer is changed during it', async () => {
        const { advance, settle } = await player();
        await play();
        await advance(60000);
        await settle();
        const choose = (name: string) => userEvent.setup({ advanceTimers: jest.advanceTimersByTimeAsync }).press(screen.getByRole('radio', { name }));
        await choose('Same track');
        expect(screen.getByText('Plays 60 s, rests 20 s,\nthen the same track goes on.')).toBeTruthy();
        // This one still leads to the track that waits.
        expect(screen.getByLabelText(/^Next track starts in 0:/)).toBeTruthy();
        await choose('Auto-skip');
        expect(screen.getByText('Plays 60 s,\nthen the next track.')).toBeTruthy();
    });

    it('says what comes next with the timer off too', async () => {
        await player({ settings: { timerMode: 'off' } });
        await play();
        expect(screen.getByText('Plays each track to its end,\nthen the next track.')).toBeTruthy();
        expect(screen.getByLabelText('Next up: Track b')).toBeTruthy();
    });

    it('says from when a tempo counts that was chosen while a track plays', async () => {
        const { advance } = await player();
        await play();
        await press('2 BPM slower');
        // Track a is at 128, and 126 to 131 has it.
        expect(screen.getByLabelText('Only play tracks at 126 to 131 BPM')).toBeTruthy();
        await press('10 BPM faster');
        await press('10 BPM faster');
        await advance(500);
        expect(screen.getByLabelText('From the next track 146 to 151 BPM')).toBeTruthy();
        expect(screen.getByLabelText('This one plays on: 128 BPM')).toBeTruthy();
        await press('Next track');
        await advance(100);
        expect(screen.getByLabelText('Only play tracks at 146 to 151 BPM')).toBeTruthy();
    });

    it('does not say so when no tempo was chosen', async () => {
        const { setTempos } = await player();
        await play();
        await setTempos({ a: { tempo: 90 } } as never);
        expect(screen.getByLabelText('This track: 90 BPM')).toBeTruthy();
        expect(screen.getByLabelText('Only play tracks at 128 to 133 BPM')).toBeTruthy();
    });

    it('goes back to any tempo when no track is at this one', async () => {
        const { advance } = await player();
        await play();
        // 138 to 143: between two tracks of the playlist.
        await press('10 BPM faster');
        await advance(500);
        expect(screen.getByText('No tracks at this tempo. The tracks from before play on.')).toBeTruthy();
        await press('Any tempo');
        expect(now.selection.tempo).toBeNull();
        expect(screen.queryByText(/No tracks at this tempo/)).toBeNull();
    });

    it('goes to the promised track when the tempo pressed just before leaves nothing else', async () => {
        const { player: spotify, advance } = await player();
        const only = { ...source, tracks: [fast, a] };
        await act(async () => {
            now.selectTrack(fast, only, [a], null, [fast, a]);
            await jest.advanceTimersByTimeAsync(0);
        });
        await press('2 BPM slower');
        await press('Next track');
        await advance(0);
        expect(now.selection.tempo).toBe(148);
        expect(spotify.callsOf('play').pop()).toBe('play a');
    });

    it('has the time left at the top in a low window', async () => {
        await player();
        await play();
        const order = () => {
            const text = JSON.stringify(screen.toJSON());
            return text.indexOf('Rest starts in') < text.indexOf('Only play tracks at');
        };
        expect(order()).toBe(false);
        setWindow({ width: 844, height: 390 });
        await act(async () => now.setSelectedTempo(128));
        expect(order()).toBe(true);
    });

    it('waits again for Spotify when the app comes back', async () => {
        const { setApp, advance } = await player();
        const listen = AppState.addEventListener as jest.Mock;
        await play();
        await setApp({ remoteConnected: false });
        const back = listen.mock.calls[listen.mock.calls.length - 1][1];
        await advance(2900);
        await act(async () => back('active'));
        await advance(2900);
        expect(screen.queryByText(/No contact/)).toBeNull();
        await advance(100);
        expect(screen.getByText('No contact with Spotify')).toBeTruthy();
    });

    it('points out a long rest before it comes', async () => {
        await player({ settings: { restPattern: [60000, 20000] } });
        await play();
        expect(screen.getByLabelText('60 s rest starts in 1:00')).toBeTruthy();
    });

    it('changes the tempo a moment after the last press, and says when no track has it', async () => {
        const { advance } = await player();
        await play();
        await press('10 BPM faster');
        await press('10 BPM faster');
        expect(screen.getByText('148')).toBeTruthy();
        expect(now.selection.tempo).toBe(128);
        await advance(500);
        expect(now.selection.tempo).toBe(148);
        expect(screen.queryByText(/No tracks at this tempo/)).toBeNull();
        await press('10 BPM slower');
        expect(screen.getByText(/No tracks at this tempo/)).toBeTruthy();
    });

    it('goes no further than the fastest and the slowest track of the playlist', async () => {
        const { advance } = await player();
        await play();
        for (let count = 0; count < 3; count++) await press('10 BPM faster');
        await advance(500);
        expect(now.selection.tempo).toBe(150);
        expect(button('10 BPM faster')).toBeDisabled();
        expect(button('2 BPM faster')).toBeDisabled();
        for (let count = 0; count < 4; count++) await press('10 BPM slower');
        await advance(500);
        expect(now.selection.tempo).toBe(110);
        expect(button('10 BPM slower')).toBeDisabled();
    });

    it('opens the tempo of the track to correct it, and shows a corrected one', async () => {
        await player({ tempos: { a: { tempo: 126 } } as never });
        await play();
        expect(screen.getByLabelText('This track: 126 BPM')).toBeTruthy();
        await press('Tags and BPM of Track a');
        expect(navigation.push).toHaveBeenCalledWith('Tempo', { parent: a });
    });

    it('shows the step of a pattern of tempos, and the tempo of the next track', async () => {
        await player({ settings: { tempoMode: 'pattern', patternSteps: stepsFromTempos([150, 110]) } });
        await act(async () => {
            now.playShuffled(source, null);
            await jest.advanceTimersByTimeAsync(0);
        });
        expect(screen.getByLabelText('Step 1 of 2: 150 BPM, then 110')).toBeTruthy();
        expect(screen.getByLabelText('Next up · step 2: 110 to 115: Track slow')).toBeTruthy();
        await press('Edit the pattern');
        expect(navigation.push).toHaveBeenCalledWith('TempoPattern', { tracks: source.tracks });
    });

    describe('with tags in the pattern', () => {
        const tags = { ...NO_TAGS, tags: [{ id: 'e', name: 'Easy' }, { id: 'l', name: 'Slow blues for later' }, { id: 'j', name: 'Jazz', parent: 'l' }], tracks: { a: ['e'], b: ['e'], slow: ['j'] } };
        const patternSteps = [{ count: 2, tempo: 128, tag: 'e' }, { count: 1, tempo: null, tag: 'j' }];
        const start = () => act(async () => {
            now.playInOrder(source, null);
            await jest.advanceTimersByTimeAsync(0);
        });
        const next = () => act(async () => {
            now.skipToNext();
            await jest.advanceTimersByTimeAsync(2000);
        });

        it('says the step, the track of it, and what comes next', async () => {
            await player({ tags, settings: { tempoMode: 'pattern', patternSteps } });
            await start();
            expect(screen.getByLabelText('Step 1 of 2 · track 1 of 2: 128 BPM, Easy, then 1 Slow blues for later/Jazz')).toBeTruthy();
            // The part before the slash gives way where the line is short.
            expect(screen.getByText('then 1 Slow blues f…/Jazz')).toBeTruthy();
            expect(screen.getByLabelText('Next up · step 1: 128 to 133, Easy: Track b')).toBeTruthy();
            await next();
            expect(screen.getByLabelText(/^Step 1 of 2 · track 2 of 2: 128 BPM, Easy/)).toBeTruthy();
            expect(screen.getByLabelText('Next up · step 2: Slow blues for later/Jazz: Track slow')).toBeTruthy();
            await next();
            expect(screen.getByLabelText('Step 2 of 2 · track 1 of 1: Slow blues for later/Jazz, then 2 at 128, Easy')).toBeTruthy();
            expect(screen.getByLabelText('This track: 110 BPM')).toBeTruthy();
        });

        it('says the same step after "then" as after "Next up"', async () => {
            // The one track of the second step is the one that plays, so that step is passed over.
            await player({ tags: { ...tags, tracks: { a: ['e'] } }, settings: { tempoMode: 'pattern', patternSteps: [{ count: 1, tempo: 128, tag: null }, { count: 1, tempo: null, tag: 'e' }] } });
            await start();
            expect(screen.getByLabelText('Next up · step 1: 128 to 133: Track b')).toBeTruthy();
            expect(screen.getByLabelText('Step 1 of 2: 128 BPM, then 128')).toBeTruthy();
        });

        it('leaves a step without tracks out of what comes next', async () => {
            await player({ tags, settings: { tempoMode: 'pattern', patternSteps: [patternSteps[0], { count: 1, tempo: 200, tag: null }, patternSteps[1]] } });
            await start();
            expect(screen.getByLabelText(/^Step 1 of 3 .* then 1 Slow blues for later\/Jazz$/)).toBeTruthy();
        });
    });

    it('waits while a track starts', async () => {
        const { player: spotify } = await player();
        const release = spotify.hold('playUri');
        await play();
        expect(screen.getByText('Starting')).toBeTruthy();
        expect(button('Starting the track')).toBeBusy();
        await act(async () => { release(); await jest.advanceTimersByTimeAsync(0); });
        expect(button('Pause')).toBeTruthy();
    });

    it('shows a track that could not be played, with a way out', async () => {
        const { player: spotify, advance } = await player();
        spotify.fail('playUri', new Error('Track is not available'));
        await play();
        expect(screen.getByText("Couldn't play Track a")).toBeTruthy();
        spotify.succeed('playUri');
        await userEvent.setup({ advanceTimers: jest.advanceTimersByTimeAsync }).press(screen.getByText('Try again'));
        await advance(0);
        expect(screen.queryByText("Couldn't play Track a")).toBeNull();
        expect(screen.getByText('Now playing')).toBeTruthy();
    });

    it('offers one thing when Spotify cannot be reached: to reconnect', async () => {
        const { player: spotify, advance, settle, setApp, report } = await player();
        await play();
        await report({ ...spotify.playerState()!, playbackPosition: 20000 });
        spotify.fail('playUri', Object.assign(new Error('gone'), { code: 'CONNECTION_FAILED' }));
        await press('Next track');
        await setApp({ remoteConnected: false });
        await advance(10000);
        // It is about track b, which has not started: not about where a was.
        expect(screen.getByLabelText('0:00 of 3:20')).toBeTruthy();
        expect(screen.getByText('Lost the connection to Spotify')).toBeTruthy();
        expect(screen.getByText('Playback has stopped. Reconnect to play Track b.')).toBeTruthy();
        expect(screen.getByText(/It starts again when you reconnect/)).toBeTruthy();
        expect(screen.queryByRole('button', { name: 'Next track' })).toBeNull();
        expect(screen.queryByRole('button', { name: /slower/ })).toBeNull();
        // Spotify is back, and the track still has not been played.
        await setApp({ remoteConnected: true });
        expect(screen.queryByText('Lost the connection to Spotify')).toBeNull();
        expect(screen.getByText("Couldn't play Track b")).toBeTruthy();
        await setApp({ remoteConnected: false });
        spotify.succeed('playUri');
        await press('Reconnect');
        await settle();
        expect(screen.getByText('Now playing')).toBeTruthy();
        expect(screen.getByText('Track b')).toBeTruthy();
    });

    it('names what comes after a queued track that could not be played', async () => {
        const c = track('c', 131);
        const { player: spotify, advance } = await player();
        await act(async () => {
            now.selectTrack(a, source, [b, c], 128, [a, b, c]);
            await jest.advanceTimersByTimeAsync(0);
        });
        spotify.fail('playUri', new Error('Track is not available'));
        await press('Next track');
        await advance(0);
        expect(screen.getByText("Couldn't play Track b")).toBeTruthy();
        expect(screen.getByLabelText('Next up: Track c')).toBeTruthy();
        expect(screen.queryByRole('timer')).toBeNull();
        // On the message too, beside "Try again".
        expect(screen.getAllByRole('button', { name: 'Next track' })).toHaveLength(2);
        await userEvent.setup({ advanceTimers: jest.advanceTimersByTimeAsync }).press(screen.getAllByRole('button', { name: 'Next track' })[0]);
        await advance(0);
        expect(screen.getByText("Couldn't play Track c")).toBeTruthy();
        // That was the last one, so the first is next.
        expect(screen.getByLabelText('Next up: Track a')).toBeTruthy();
    });

    it('does not name a track that is starting as the next one too', async () => {
        const { player: spotify } = await player();
        await play();
        spotify.hold('playUri');
        await press('Next track');
        expect(screen.getAllByText('Track b')).toHaveLength(1);
        expect(screen.getByLabelText('Next up: Track a')).toBeTruthy();
    });

    it('waits while it tries again', async () => {
        const { player: spotify, advance, report } = await player();
        await play();
        spotify.state.isPaused = true;
        await report(spotify.playerState());
        spotify.fail('resume', new Error('No'));
        await press('Play');
        await advance(0);
        const busy = () => screen.getAllByRole('button', { name: 'Try again' }).some(item => item.props.accessibilityState.busy);
        expect(busy()).toBe(false);
        const release = spotify.hold('resume');
        await userEvent.setup({ advanceTimers: jest.advanceTimersByTimeAsync }).press(screen.getByText('Try again'));
        expect(busy()).toBe(true);
        await act(async () => { release(); });
        await advance(0);
        expect(screen.getByText("Couldn't play Track a")).toBeTruthy();
        expect(busy()).toBe(false);
    });

    it('does not say that this track is from a playlist where only the next ones are', async () => {
        await player();
        await play();
        await act(async () => now.chooseTempo(150, { id: 'q', name: 'Other list', tracks: [fast] }));
        expect(screen.getByText('Next tracks from')).toBeTruthy();
        expect(screen.getByText('Other list')).toBeTruthy();
    });

    it('counts down to the first track again on the last one', async () => {
        const { advance, settle } = await player({ settings: { timerMode: 'skip' } });
        await act(async () => {
            now.selectTrack(b, source, [], 128, [a, b]);
            await jest.advanceTimersByTimeAsync(0);
        });
        expect(screen.getByLabelText('Next track starts in 1:00')).toBeTruthy();
        expect(screen.getByLabelText('Next up: Track a')).toBeTruthy();
        await advance(60000);
        await settle();
        expect(screen.getByText('Now playing')).toBeTruthy();
        expect(screen.getByLabelText('Next up: Track b')).toBeTruthy();
    });

    it('steps from the middle of the playlist when the track has no tempo', async () => {
        const unknown = track('unknown', null);
        const { advance } = await player();
        await act(async () => {
            now.selectTrack(unknown, { ...source, tracks: [unknown, slow, b, fast] }, [slow], null, [unknown, slow]);
            await jest.advanceTimersByTimeAsync(0);
        });
        await press('2 BPM faster');
        await advance(500);
        expect(now.selection.tempo).toBe(132);
    });

    it('goes to a track at the tempo that was pressed just before Next', async () => {
        const { player: spotify, advance } = await player();
        await play();
        await press('10 BPM faster');
        await press('10 BPM faster');
        await press('Next track');
        await advance(0);
        expect(now.selection.tempo).toBe(148);
        expect(spotify.callsOf('play').pop()).toBe('play fast');
    });

    it('says that a tempo chosen in a rest is for later than the track that waits', async () => {
        const { advance, settle } = await player();
        await play();
        await advance(60000);
        await settle();
        const later = /^After the next track/;
        expect(screen.queryByLabelText(later)).toBeNull();
        await press('10 BPM faster');
        await press('10 BPM faster');
        await advance(500);
        expect(screen.getByLabelText('After the next track 148 to 153 BPM')).toBeTruthy();
    });

    it('says when no track fits the pattern', async () => {
        const { setSetting } = await player({ settings: { patternSteps: stepsFromTempos([60, 70]) } });
        await play();
        await setSetting('tempoMode', 'pattern');
        expect(screen.getByText('No track fits the pattern. The tracks from before play on.')).toBeTruthy();
    });

    it('says when it has no contact with the Spotify app', async () => {
        const { setApp, advance } = await player();
        await play();
        expect(screen.queryByText(/No contact/)).toBeNull();
        await setApp({ remoteConnected: false });
        expect(screen.queryByText(/No contact/)).toBeNull();
        await advance(3000);
        expect(screen.getByText('No contact with Spotify')).toBeTruthy();
    });

    it('shows a track that Spotify plays by itself, without what only a playlist has', async () => {
        const { report } = await player();
        await report({ isPaused: false, playbackPosition: 0, track: { uri: 'spotify:track:x', name: 'Radio song', duration: 1000, artist: { name: 'Someone' } } });
        expect(screen.getByText('Radio song')).toBeTruthy();
        expect(screen.getByText('Spotify')).toBeTruthy();
        expect(screen.queryByText('Only play tracks at')).toBeNull();
        expect(screen.queryByRole('button', { name: /Tags and BPM/ })).toBeNull();
        expect(screen.getByText(/The timer starts with the next track/)).toBeTruthy();
    });

    it("shows the cover, Spotify's logo and the way to the track there", async () => {
        const openURL = jest.spyOn(Linking, 'openURL').mockResolvedValue(undefined);
        jest.spyOn(Linking, 'canOpenURL').mockResolvedValue(true);
        await player();
        const covered = { ...a, uri: 'spotify:track:a1', images: [{ url: 'https://i.scdn.co/a', width: 300 }] };
        await act(async () => {
            now.selectTrack(covered, { ...source, tracks: [covered, b] }, [b], 128, [covered, b]);
            await jest.advanceTimersByTimeAsync(0);
        });
        expect(screen.getAllByTestId('artwork-image', { includeHiddenElements: true })[0].props.source).toEqual({ uri: 'https://i.scdn.co/a' });
        expect(screen.getByTestId('spotify-logo')).toBeTruthy();
        await userEvent.setup({ advanceTimers: jest.advanceTimersByTimeAsync }).press(screen.getByRole('link', { name: 'Open Spotify' }));
        expect(openURL).toHaveBeenCalledWith('spotify:track:a1');
    });

    it('asks the Spotify app for the cover of a track that Spotify plays by itself', async () => {
        const loadCover = jest.fn(async () => 'file:cover.jpg');
        const { report } = await player({ app: { loadCover } });
        await report({ isPaused: false, playbackPosition: 0, track: { uri: 'spotify:track:x', name: 'Radio song', duration: 1000, artist: { name: 'Someone' }, imageIdentifier: 'spotify:image:x' } });
        expect(loadCover).toHaveBeenCalledWith('spotify:image:x');
        expect(screen.getByTestId('artwork-image', { includeHiddenElements: true }).props.source).toEqual({ uri: 'file:cover.jpg' });
    });

    it.each([1, 2])('shows the time left once, also with large text (%s)', async (fontScale) => {
        await player({ fontScale });
        await play();
        expect(screen.getAllByText('1:00')).toHaveLength(1);
    });
});

describe('the mini-player', () => {
    const bar = (options?: ScreenOptions) => open(<NowPlayingBar />, options);

    it("has Spotify's symbol", async () => {
        await bar();
        await play();
        expect(screen.getByTestId('spotify-icon')).toBeTruthy();
    });

    it('is not there when nothing plays, on the player, or when signed out', async () => {
        const { setApp } = await bar();
        expect(screen.queryByRole('button')).toBeNull();
        await play();
        expect(button('Next track')).toBeTruthy();
        await setApp({ isConnected: false });
        expect(screen.queryByRole('button')).toBeNull();
    });

    it('takes no press in the moment it comes up, where Play or a row was pressed', async () => {
        const { player: spotify, advance } = await bar();
        await play();
        await press('Next track');
        await press('Pause');
        await advance(0);
        expect(spotify.callsOf('pause')).toHaveLength(0);
        expect(screen.getByText('Track a')).toBeTruthy();
        await advance(500);
        await press('Pause');
        await advance(0);
        expect(spotify.callsOf('pause')).toHaveLength(1);
    });

    it.each([[390, 1, true], [320, 1, true], [390, 1.3, true], [360, 1.4, false], [390, 2, false]])('has Reconnect beside what happened where both fit (%s wide, text %s)', async (width, fontScale, beside) => {
        const { player: spotify, setApp } = await bar({ fontScale });
        spotify.fail('playUri', Object.assign(new Error('gone'), { code: 'CONNECTION_FAILED' }));
        setWindow({ width, fontScale });
        await play();
        await setApp({ remoteConnected: false });
        // Beside it, both are in the row.
        const row = button(/^Open the player/).parent!;
        expect(within(row).queryAllByRole('button', { name: 'Reconnect' })).toHaveLength(beside ? 1 : 0);
        expect(button('Reconnect')).toBeTruthy();
    });

    it('is hidden while the player is open', async () => {
        mockRoute = 'Player';
        await bar();
        await play();
        expect(screen.queryByRole('button')).toBeNull();
    });

    it('shows the track and the time left, and opens the player', async () => {
        const { advance } = await bar();
        await play();
        await advance(18000);
        expect(screen.getByText('Track a')).toBeTruthy();
        expect(screen.getByText('Rest in 0:42')).toBeTruthy();
        await press(/^Open the player/);
        expect(mockNavigate).toHaveBeenCalledWith('Player');
    });

    it('says when the next track comes with Auto-skip, also on the last one', async () => {
        const { advance, settle } = await bar({ settings: { timerMode: 'skip' } });
        await play();
        await advance(18000);
        expect(screen.getByText('Next in 0:42')).toBeTruthy();
        await press('Next track');
        await settle();
        await advance(100);
        expect(screen.getByText(/^Next in (0:59|1:00)$/)).toBeTruthy();
    });

    it('goes to the next track', async () => {
        const { advance, settle } = await bar();
        await play();
        await advance(500);
        await press('Next track');
        await settle();
        await advance(100);
        expect(screen.getByText('Track b')).toBeTruthy();
    });

    it('shows the time left of a rest, and Next starts the track that waits', async () => {
        const { advance, settle } = await bar();
        await play();
        await advance(60000);
        await settle();
        expect(screen.getByText(/^Resting 0:/)).toBeTruthy();
        expect(screen.getByText('Next: Track b')).toBeTruthy();
        expect(screen.queryByRole('button', { name: 'Next track' })).toBeNull();
        await advance(700);
        await press('Start the next track now');
        await advance(100);
        expect(now.phase).toBe('playing');
        expect(screen.getByText('Track b')).toBeTruthy();
        expect(screen.getByRole('button', { name: 'Pause' })).toBeTruthy();
    });

    it('offers to try again when a track could not be played', async () => {
        const { player: spotify, advance } = await bar();
        spotify.fail('playUri', new Error('Track is not available'));
        await play();
        await advance(500);
        expect(screen.getByText("Couldn't play Track a")).toBeTruthy();
        spotify.succeed('playUri');
        await userEvent.setup({ advanceTimers: jest.advanceTimersByTimeAsync }).press(screen.getByText('Try again'));
        await advance(0);
        expect(screen.queryByText("Couldn't play Track a")).toBeNull();
    });

    it.each([
        ['Playlist', 1, 1],
        ['Settings', 1.6, 1],
        // That screen has a banner with it.
        ['Tracks', 1, 0],
    ])('offers to reconnect when Spotify is lost (%s, text %s)', async (route, fontScale, times) => {
        mockRoute = route;
        const { player: spotify, advance, setApp } = await bar({ fontScale });
        spotify.fail('playUri', Object.assign(new Error('gone'), { code: 'CONNECTION_FAILED' }));
        await play();
        await setApp({ remoteConnected: false });
        await advance(500);
        expect(screen.getByText(/^No connection/)).toBeTruthy();
        expect(screen.queryAllByRole('button', { name: 'Reconnect' })).toHaveLength(times);
        if (times === 0) return;
        spotify.succeed('playUri');
        await press('Reconnect');
        await advance(0);
        expect(now.phase).toBe('playing');
        expect(screen.queryByRole('button', { name: 'Reconnect' })).toBeNull();
    });

    it('says that it is reconnecting', async () => {
        const { player: spotify, advance, report, setApp } = await bar();
        await play();
        await advance(500);
        spotify.state.isPaused = true;
        await report(spotify.playerState());
        spotify.fail('resume', Object.assign(new Error('gone'), { code: 'CONNECTION_FAILED' }));
        await press('Play');
        await advance(0);
        await setApp({ remoteConnected: false });
        await advance(500);
        const release = spotify.hold('resume');
        await press('Reconnect');
        expect(button('Reconnect')).toBeBusy();
        await act(async () => { release(); });
        // Also when it fails at once it does not just blink.
        await advance(500);
        expect(button('Reconnect')).toBeBusy();
        await advance(500);
        expect(button('Reconnect')).toBeEnabled();
    });

    it('keeps saying that Spotify is lost while the track is tried again, and tells what to do when that fails', async () => {
        const reportUnreachable = jest.fn();
        const { player: spotify, advance, setApp } = await bar({ app: { reportUnreachable } });
        spotify.fail('playUri', Object.assign(new Error('gone'), { code: 'CONNECTION_FAILED' }));
        await play();
        await setApp({ remoteConnected: false });
        await advance(500);
        const release = spotify.hold('playUri');
        await press('Reconnect');
        await advance(2000);
        expect(screen.getByText(/^No connection/)).toBeTruthy();
        expect(button('Reconnect')).toBeBusy();
        expect(reportUnreachable).not.toHaveBeenCalled();
        await act(async () => { release(); });
        await advance(0);
        expect(button('Reconnect')).toBeEnabled();
        expect(reportUnreachable).toHaveBeenCalledTimes(1);
    });

    it('says that it is trying again', async () => {
        const { player: spotify, advance, report } = await bar();
        await play();
        await advance(500);
        spotify.state.isPaused = true;
        await report(spotify.playerState());
        spotify.fail('resume', new Error('No'));
        await press('Play');
        await advance(500);
        const release = spotify.hold('resume');
        await userEvent.setup({ advanceTimers: jest.advanceTimersByTimeAsync }).press(screen.getByText('Try again'));
        expect(screen.getByText('Trying Track a again')).toBeTruthy();
        expect(screen.queryByText('Try again')).toBeNull();
        await act(async () => { release(); });
        await advance(0);
        expect(screen.getByText("Couldn't play Track a")).toBeTruthy();
    });
});
