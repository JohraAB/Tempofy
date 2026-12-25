import React, { useMemo, useState } from 'react';
import { useWindowDimensions } from 'react-native';
import AsyncStorage from '@react-native-async-storage/async-storage';
import { act, render } from '@testing-library/react-native';
import { NowPlayingContextProvider } from '../../context/NowPlayingContext';
import { SettingsContext } from '../../context/SettingsContext';
import { SetupsContextProvider } from '../../context/SetupsContext';
import { AppContext } from '../../context/SpotifyContext';
import { TagsContextProvider, tagsKey } from '../../context/TagsContext';
import { TempoContext } from '../../context/TempoContext';
import { SEEK_SETTLE_MS } from '../../engine/engine';
import { makePlayer } from '../../engine/testing/harness';
import { Settings, defaultSettings } from '../../helpers/settings';
import { SavedTags, serialiseTags } from '../../helpers/tags';
import { PlayerState, TempoMap } from '../../helpers/types';

// What the screen tests share: a screen with the real playback engine and
// context behind it, and a fake Spotify. The test file mocks
// ../../context/SpotifyContext (it loads the native SDK), useWindowDimensions,
// and runs on Jest's fake timers.

export interface ScreenOptions {
    settings?: Partial<Settings>;
    /** What the Spotify context holds besides a signed-in user. */
    app?: object;
    tempos?: TempoMap;
    /** What is stored for the user who is signed in. */
    tags?: SavedTags;
    /** The saved tempos are still on their way. */
    temposLoading?: boolean;
    fontScale?: number;
    /** Another window than that of a phone. */
    window?: object;
}

const USER_ID = 'alex';

const listeners = new Map<string, () => void>();
export const navigation = {
    navigate: jest.fn(),
    push: jest.fn(),
    goBack: jest.fn(),
    dispatch: jest.fn(),
    addListener: (event: string, listener: () => void) => {
        listeners.set(event, listener);
        return () => { listeners.delete(event); };
    },
};

/** Another screen opens on top of this one. */
export const blur = () => act(async () => listeners.get('blur')?.());

/** Jest's own window has text twice the normal size. */
export const setWindow = (window: object = {}) => {
    (useWindowDimensions as jest.Mock).mockReturnValue({ width: 390, height: 844, scale: 3, fontScale: 1, ...window });
};

export const renderScreen = async (element: React.ReactNode, { settings, app, tags, tempos = {}, temposLoading = false, fontScale = 1, window }: ScreenOptions = {}) => {
    setWindow({ fontScale, ...window });
    if (tags) await AsyncStorage.setItem(tagsKey(USER_ID), serialiseTags(tags));
    const player = makePlayer();
    /** Every setting that was changed, with its new value. */
    const changed = jest.fn();
    const latest: { settings: Settings } = { settings: { ...defaultSettings, restPattern: [20000], autoSkipTime: 60000, ...settings } };
    let report: (state: PlayerState | undefined) => void = () => {};
    let change: (key: keyof Settings, value: unknown) => void = () => {};
    let setTempos: (saved: TempoMap) => void = () => {};
    let setApp: (change: object) => void = () => {};

    const Harness = () => {
        const [values, setValues] = useState(latest.settings);
        const [playerState, setPlayerState] = useState<PlayerState | undefined>(undefined);
        const [context, setContext] = useState<object>({ isConnected: true, remoteConnected: true, isPremium: true, user: { id: USER_ID, display_name: 'Alex' }, api: {}, reconnect: jest.fn(), reportUnreachable: jest.fn(), ...app });
        const [tempoValue, setTempoValue] = useState({ allTempos: tempos, loading: temposLoading });
        setTempos = saved => setTempoValue({ allTempos: saved, loading: false });
        report = setPlayerState;
        setApp = change => setContext(old => ({ ...old, ...change }));
        change = (key, value) => {
            latest.settings = { ...latest.settings, [key]: value };
            setValues(latest.settings);
        };
        const settingsValue = useMemo(() => {
            const setter = (key: keyof Settings) => (value: unknown) => {
                changed(key, value);
                latest.settings = { ...latest.settings, [key]: value };
                setValues(latest.settings);
            };
            return {
                ...values,
                setIntroSkipTime: setter('introSkipTime'),
                setOutroSkipTime: setter('outroSkipTime'),
                setAutoSkipTime: setter('autoSkipTime'),
                setTimerMode: setter('timerMode'),
                setAfterRest: setter('afterRest'),
                setRestPattern: setter('restPattern'),
                setBpmRange: setter('bpmRange'),
                setTempoMode: setter('tempoMode'),
                setPatternSteps: setter('patternSteps'),
                setSoftTransitions: setter('softTransitions'),
                setSignalMode: setter('signalMode'),
            };
        }, [values]);
        return (
            <AppContext.Provider value={{ remote: player.controls, playerState, ...context } as never}>
                <SettingsContext.Provider value={settingsValue}>
                    <TempoContext.Provider value={tempoValue}>
                        <TagsContextProvider>
                            <NowPlayingContextProvider><SetupsContextProvider>{element}</SetupsContextProvider></NowPlayingContextProvider>
                        </TagsContextProvider>
                    </TempoContext.Provider>
                </SettingsContext.Provider>
            </AppContext.Provider>
        );
    };
    const view = await render(<Harness />);

    /** Lets time pass, with everything that comes due on the way. */
    const advance = (ms: number) => act(async () => { await jest.advanceTimersByTimeAsync(ms); });
    await advance(0);
    return {
        ...view,
        player,
        changed,
        settings: () => latest.settings,
        advance,
        /** Lets a track that is being cued get to its intro and into the rest. */
        settle: () => advance(SEEK_SETTLE_MS + 100),
        setSetting: (key: keyof Settings, value: unknown) => act(async () => change(key, value)),
        /** Spotify tells the app what it is doing. */
        report: (state: PlayerState | undefined) => act(async () => report(state)),
        setTempos: (saved: TempoMap) => act(async () => setTempos(saved)),
        setApp: (change: object) => act(async () => setApp(change)),
    };
};
