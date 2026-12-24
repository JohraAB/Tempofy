import { useCallback, useEffect, useRef, useState } from 'react';
import AsyncStorage from '@react-native-async-storage/async-storage';
import { useClassStart } from './classClock';

/** What the teacher view shows of the time. */
export type TeacherTime = 'none' | 'clock' | 'class';

const TIMES: readonly TeacherTime[] = ['none', 'clock', 'class'];
/** The clock needs no explanation, and says when the class is over. */
export const DEFAULT_TEACHER_TIME: TeacherTime = 'clock';

const STORAGE_KEY = '@tempofy:teacher-time';

/** The choice, kept on the device. */
export const useTeacherTime = () => {
    const [time, setTime] = useState<TeacherTime>(DEFAULT_TEACHER_TIME);
    const chosenRef = useRef(false);

    useEffect(() => {
        let current = true;
        AsyncStorage.getItem(STORAGE_KEY).then((saved) => {
            const known = TIMES.find(value => value === saved);
            if (current && known && !chosenRef.current) setTime(known);
        }, () => {});
        return () => {
            current = false;
        };
    }, []);

    const choose = useCallback((next: TeacherTime) => {
        chosenRef.current = true;
        setTime(next);
        // Not saved: it counts for as long as the view is open.
        AsyncStorage.setItem(STORAGE_KEY, next).catch(() => {});
    }, []);

    return [time, choose] as const;
};

/** "18:42", as the device writes it but without AM or PM, which is known in a class. */
export const formatTimeOfDay = (now: Date): string => (
    now.toLocaleTimeString(undefined, { hour: 'numeric', minute: '2-digit' }).replace(/\s*[ap]\.?\s?m\.?\s*/i, '')
);

/** "32 min", and "1 h 05" from an hour on. */
export const formatClassTime = (ms: number): string => {
    const minutes = Math.max(0, Math.floor(ms / 60000));
    return minutes < 60 ? `${minutes} min` : `${Math.floor(minutes / 60)} h ${String(minutes % 60).padStart(2, '0')}`;
};

/** Both times in words, as they are now. */
export const useTimesNow = (): Record<Exclude<TeacherTime, 'none'>, string> => {
    const startedAt = useClassStart();
    const [now, setNow] = useState(() => Date.now());
    useEffect(() => {
        const timer = setInterval(() => setNow(Date.now()), 1000);
        return () => clearInterval(timer);
    }, []);
    return {
        clock: formatTimeOfDay(new Date(now)),
        class: formatClassTime(startedAt === null ? 0 : now - startedAt),
    };
};
