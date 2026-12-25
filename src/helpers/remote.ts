// What the buttons of a remote control do. No React and no native code here.

export type RemoteAction = 'faster' | 'slower' | 'next' | 'playPause';

export const REMOTE_ACTIONS: readonly RemoteAction[] = ['faster', 'slower', 'next', 'playPause'];

/** What one press can change the tempo by, in BPM. The first is what the buttons on screen do. */
export const REMOTE_STEPS = [2, 5, 10] as const;
export type RemoteStep = typeof REMOTE_STEPS[number];

export interface RemoteSettings {
    step: RemoteStep;
    /** The action of each button. A button that is not here is left alone. */
    buttons: Record<string, RemoteAction>;
}

/**
 * Forwards is faster and up is faster. A presenter or a page turner sends one
 * of these pairs. Next and Previous only come in on Android; Play/Pause stays
 * with Spotify, which pauses by itself.
 */
export const DEFAULT_REMOTE: RemoteSettings = {
    step: 2,
    buttons: {
        up: 'faster',
        right: 'faster',
        pageDown: 'faster',
        next: 'faster',
        down: 'slower',
        left: 'slower',
        pageUp: 'slower',
        previous: 'slower',
    },
};

const NAMES: Record<string, string> = {
    up: 'Up',
    down: 'Down',
    left: 'Left',
    right: 'Right',
    pageUp: 'Page Up',
    pageDown: 'Page Down',
    space: 'Space',
    enter: 'Enter',
    escape: 'Escape',
    home: 'Home',
    end: 'End',
    next: 'Next',
    previous: 'Previous',
    fastForward: 'Fast forward',
    rewind: 'Rewind',
    playPause: 'Play/Pause',
    play: 'Play',
    pause: 'Pause',
    stop: 'Stop',
};

/** The name of a button for people. */
export const buttonName = (key: string): string => (
    NAMES[key] ?? (key.length === 1 ? key.toUpperCase() : `Button ${key.replace('code:', '')}`)
);

/** The buttons with this action, in the order they were given. */
export const buttonsFor = (buttons: RemoteSettings['buttons'], action: RemoteAction): string[] => (
    Object.keys(buttons).filter(key => buttons[key] === action)
);

/** `key` gets `action`, and is then the only button with it. */
export const assignButton = (buttons: RemoteSettings['buttons'], action: RemoteAction, key: string): RemoteSettings['buttons'] => ({
    ...Object.fromEntries(Object.entries(buttons).filter(([other, its]) => its !== action && other !== key)),
    [key]: action,
});

/** What was stored, or the default for anything that can't be used. */
export const parseRemote = (raw: string | null): RemoteSettings => {
    try {
        const stored: unknown = raw === null ? null : JSON.parse(raw);
        if (typeof stored !== 'object' || stored === null) return DEFAULT_REMOTE;
        const { step, buttons } = stored as Record<string, unknown>;
        return {
            step: REMOTE_STEPS.find(known => known === step) ?? DEFAULT_REMOTE.step,
            buttons: typeof buttons === 'object' && buttons !== null && !Array.isArray(buttons)
                ? Object.fromEntries(Object.entries(buttons).filter(([, action]) => REMOTE_ACTIONS.includes(action))) as RemoteSettings['buttons']
                : DEFAULT_REMOTE.buttons,
        };
    } catch {
        return DEFAULT_REMOTE;
    }
};

/**
 * How far a whole tempo pattern can go down and up, in steps of `step`: until
 * its slowest tempo is at the slowest of the playlist, or its fastest at the
 * fastest. One that reaches past the playlist can still come in from there, so
 * it is never stuck both ways. `editor` is what the pattern editor offers.
 * `pattern` has the tempos of the steps with one: without any there is no room.
 */
export const patternRoom = (
    pattern: readonly number[],
    limits: { min: number; max: number },
    editor: { min: number; max: number },
    step: number,
): { down: number; up: number } => {
    if (pattern.length === 0) return { down: 0, up: 0 };
    const slowest = Math.min(...pattern);
    const fastest = Math.max(...pattern);
    const room = (toTheEnd: number, comingIn: number, inEditor: number) => {
        const wanted = Math.max(Math.floor(toTheEnd / step), Math.ceil(comingIn / step));
        return Math.max(0, Math.min(wanted, Math.floor(inEditor / step)) * step);
    };
    const down = room(slowest - limits.min, fastest - limits.max, slowest - editor.min);
    const up = room(limits.max - fastest, limits.min - slowest, editor.max - fastest);
    // A pattern that is just as wide as the playlist can go one step each way.
    return down === 0 && up === 0
        ? { down: room(0, step, slowest - editor.min), up: room(0, step, editor.max - fastest) }
        : { down, up };
};
