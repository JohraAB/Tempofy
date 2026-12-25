import { useContext, useEffect, useState } from 'react';
import { NowPlayingContext, TimeLeftContext } from '../../context/NowPlayingContext';
import { SettingsContext } from '../../context/SettingsContext';
import { TempoContext } from '../../context/TempoContext';
import { formatClock, formatSeconds } from '../../helpers/format';
import { tempoOf } from '../../helpers/tempo';
import { ColorName } from '../../theme';
import { NowPlayingView } from '../player/useNowPlayingView';
import { IconName } from '../ui';

/** The last seconds before a change, in ms: fewer in a short part or rest. */
const SOON_MS = 5000;
const SOON_SHORT_MS = 3000;
const SHORT_MS = 10000;

export interface TeacherState {
    /** What is going on, in one or two words. */
    state: string;
    icon: IconName;
    /** The time left, or null when it is not known. */
    time: string | null;
    /** Said to a screen reader. */
    spoken: string;
    /** What comes after it. */
    then: string;
    /** A change is seconds away. */
    soon: boolean;
    /** The ground of the panel; null for the plain one. */
    fill: ColorName | null;
    /** How far the track has come, from 0 to 1, when that is what the time is about. Null: the timer. */
    trackProgress: number | null;
}

/** Asks for the position every second, because nothing else says that it moves. */
const usePosition = (): number | null => {
    const { getPosition } = useContext(NowPlayingContext);
    const [, setTick] = useState(0);
    useEffect(() => {
        const timer = setInterval(() => setTick(tick => tick + 1), 1000);
        return () => clearInterval(timer);
    }, []);
    return getPosition();
};

/** What the teacher view says about the music and the rest, in as few words as possible. */
export const useTeacherState = ({ status, duration, track }: NowPlayingView): TeacherState => {
    const {
        countdownEndsWith, countdownTotal, pauseTotal, restPattern, restStartsTrack, nextTrack, trackAfterRest,
    } = useContext(NowPlayingContext);
    const { timerMode } = useContext(SettingsContext);
    const { timeLeft, restTimeLeft } = useContext(TimeLeftContext);
    const { allTempos } = useContext(TempoContext);
    const position = usePosition();

    const tempoAhead = (track: typeof nextTrack) => {
        const tempo = track ? tempoOf(track, allTempos) : null;
        return tempo === null ? '' : `${tempo} BPM`;
    };

    if (status === 'resting') {
        const left = restTimeLeft ?? 0;
        const total = pauseTotal ?? 0;
        const soon = isSoon(left, total);
        // As the pattern has it, and not as long as "+15 s" has made it.
        const { lengths, nextIndex } = restPattern;
        const longest = Math.max(...lengths);
        const long = lengths.some(length => length < longest) && lengths[(nextIndex - 1 + lengths.length) % lengths.length] === longest;
        const after = restStartsTrack ? 'then next track' : 'then same track';
        return {
            state: soon ? 'Music in' : long ? 'Long rest' : 'Rest',
            // The icon of what comes, as before a rest.
            icon: soon ? 'music' : 'timer-sand',
            time: soon ? secondsOf(left) : formatClock(left),
            spoken: `${long ? 'Long rest' : 'Rest'}. ${restStartsTrack ? 'Next track starts in' : 'The music goes on in'} ${formatClock(left)}`,
            then: soon ? tempoAhead(trackAfterRest) : after,
            soon,
            fill: soon ? 'text' : 'info',
            trackProgress: null,
        };
    }

    // Without a timer, the part is the rest of the track.
    const timed = timeLeft !== null && countdownEndsWith !== null && countdownEndsWith !== 'repeat';
    const known = duration !== undefined && duration > 0 && position !== null;
    const starting = status === 'starting';
    // Nothing counts down while a track starts: a time would flash by before every rest.
    // The position is rounded up to a whole second, as the timers are.
    // Stopped for so long that its part is over: Play starts another one, and not the rest of the track.
    const spent = status === 'paused' && !timed && track !== undefined && timerMode !== 'off';
    const left = starting || spent ? null : timed ? timeLeft : known ? Math.ceil(Math.max(0, duration - position) / 1000) * 1000 : null;
    const total = timed ? countdownTotal ?? 0 : duration ?? 0;
    const toRest = timed && countdownEndsWith !== 'nextTrack';
    // A track that Spotify plays by itself is followed by what Spotify chooses.
    const follows = !spent && (timed || (track !== undefined && nextTrack !== undefined));

    const soon = status === 'playing' && follows && left !== null && isSoon(left, total);
    const rest = formatSeconds(restPattern.nextLength);
    const then = toRest ? `then ${rest} rest` : follows ? 'then next track' : '';
    const [state, icon]: [string, IconName] = soon
        ? (toRest ? ['Rest in', 'timer-sand'] : ['Next in', 'skip-next'])
        : status === 'paused' ? ['Paused', 'pause']
            : starting ? ['Starting', 'music'] : ['Playing', 'music'];
    const what = toRest ? 'Rest starts in' : follows ? 'Next track starts in' : 'Time left';
    return {
        state,
        icon,
        time: left === null ? null : soon ? secondsOf(left) : formatClock(left),
        spoken: left === null ? state : `${status === 'paused' ? 'Paused' : 'Playing'}. ${what} ${formatClock(left)}`,
        then: soon ? (toRest ? `${rest} rest` : tempoAhead(nextTrack)) : starting ? '' : then,
        soon,
        fill: soon ? 'text' : null,
        trackProgress: timed || starting || spent ? null : known ? Math.min(1, position / duration) : 0,
    };
};

const isSoon = (left: number, total: number): boolean => left <= (total <= SHORT_MS ? SOON_SHORT_MS : SOON_MS);

const secondsOf = (ms: number): string => String(Math.floor(ms / 1000));
