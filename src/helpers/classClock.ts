import { useEffect, useSyncExternalStore } from 'react';
import AsyncStorage from '@react-native-async-storage/async-storage';

// How long the class has gone on. A class starts with its first music, and a
// new one with the first music after a long time without any. Kept on the
// device, so that it goes on after the app was closed in the middle of a class.

/** Longer without music than this, and the next music starts a new class. */
export const CLASS_BREAK_MS = 20 * 60 * 1000;
/** How often it is noted that the music is still on. */
const NOTE_MS = 60 * 1000;

/** When the app has slept, it takes this long before it is sure whether the music is still on. */
const SETTLE_MS = 10 * 1000;

const STORAGE_KEY = '@tempofy:class';

interface ClassTimes {
    startedAt: number;
    /** The last time that the music was on. */
    lastMusicAt: number;
}

const parse = (saved: string | null): ClassTimes | null => {
    if (saved === null) return null;
    try {
        const { startedAt, lastMusicAt } = JSON.parse(saved);
        const now = Date.now();
        // A time to come is from a clock that was wrong.
        const known = [startedAt, lastMusicAt].every(time => typeof time === 'number' && time > 0 && time <= now);
        return known ? { startedAt, lastMusicAt } : null;
    } catch {
        return null;
    }
};

/** The class that is going on. One for the whole app. */
export const createClassClock = () => {
    let times: ClassTimes | null = null;
    let loading: Promise<void> | null = null;
    const listeners = new Set<() => void>();

    const set = (next: ClassTimes) => {
        times = next;
        listeners.forEach(listener => listener());
        // Not saved: it counts for as long as the app is open.
        AsyncStorage.setItem(STORAGE_KEY, JSON.stringify(next)).catch(() => {});
    };

    /** What was kept, once. What happened before it was read comes first. */
    const load = () => {
        loading ??= AsyncStorage.getItem(STORAGE_KEY).then((saved) => {
            times ??= parse(saved);
            listeners.forEach(listener => listener());
        }, () => {});
        return loading;
    };

    /** So long ago that another class has begun, or will. */
    const isOver = ({ lastMusicAt }: ClassTimes) => Date.now() - lastMusicAt > CLASS_BREAK_MS;

    return {
        load,
        subscribe: (listener: () => void) => {
            listeners.add(listener);
            return () => { listeners.delete(listener); };
        },
        getStartedAt: (): number | null => (times && !isOver(times) ? times.startedAt : null),
        /** The music has come on, or is still on. */
        musicOn: async () => {
            await load();
            const now = Date.now();
            set({ startedAt: times && !isOver(times) ? times.startedAt : now, lastMusicAt: now });
        },
        /** It never stopped, however long ago that was last noted: the app may have slept meanwhile. */
        stillOn: () => {
            if (times) set({ ...times, lastMusicAt: Date.now() });
        },
        /** The music has stopped: just now, unless the app slept and only finds out today. */
        musicOff: () => {
            if (times && !isOver(times)) set({ ...times, lastMusicAt: Date.now() });
        },
        /** The teacher says that it starts now. */
        restart: () => set({ startedAt: Date.now(), lastMusicAt: Date.now() }),
    };
};

const classClock = createClassClock();

export const restartClass = classClock.restart;

/** Follows the class, wherever in the app the teacher is. */
export const useClassClock = (musicOn: boolean) => {
    useEffect(() => {
        if (!musicOn) return;
        classClock.musicOn();
        let settling: ReturnType<typeof setTimeout> | undefined;
        const timer = setInterval(() => {
            clearTimeout(settling);
            const asked = Date.now();
            settling = setTimeout(() => {
                // Far too late: it slept just now, and is not sure yet. The next one is.
                if (Date.now() - asked < 2 * SETTLE_MS) classClock.stillOn();
            }, SETTLE_MS);
        }, NOTE_MS);
        return () => {
            clearInterval(timer);
            clearTimeout(settling);
            classClock.musicOff();
        };
    }, [musicOn]);
};

/** When the class started; null when there was no music yet, or not for a long time. */
export const useClassStart = (): number | null => {
    useEffect(() => {
        classClock.load();
    }, []);
    return useSyncExternalStore(classClock.subscribe, classClock.getStartedAt);
};
