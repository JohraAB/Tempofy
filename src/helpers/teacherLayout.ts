// The sizes of the teacher view. Everything in it is as large as the window
// allows, because it is read from across a room: no size here is a design
// token, and none follows the user's text size.
//
// How large is large enough? A letter is read at a glance when it is about 20
// minutes of arc high (16 at the least), which is 23 mm from 4 metres and 35 mm
// from 6. `arcMinutes` works that out, and the tests hold the tempo and the
// time to it on the smallest and the largest iPad.

/** The narrowest and the lowest window that the teacher view fits in. */
export const TEACHER_MIN_WIDTH = 600;
export const TEACHER_MIN_HEIGHT = 600;

/** The height of a digit or a capital in Space Grotesk, in parts of the font size. */
export const DIGIT_HEIGHT = 0.7;
/** The widest three digits, and the widest "0:00" and "00:00", in parts of the font size. */
const TEMPO_WIDTH = 1.98;
const CLOCK_WIDTH = 2.28;
const LONG_CLOCK_WIDTH = 2.94;
/** The line height of a big number: little more than the digits. */
const NUMBER_LINE = 0.86;

const clamp = (value: number, low: number, high: number) => Math.round(Math.min(high, Math.max(low, value)));

export interface TeacherLayout {
    /** The tempo beside the time. Under each other otherwise. */
    landscape: boolean;
    padding: number;
    gap: number;
    header: number;
    /** The row with this track and the next. */
    tracks: number;
    buttons: number;
    /** The tempo buttons: how wide each is, and the tempo between them. */
    step: number;
    asked: number;
    icon: number;
    /** How wide the tempo is, or how high when they are under each other. */
    figure: number;
    /** The window without the padding. */
    width: number;
    /** The space inside the panel with the time. */
    inset: number;
    /** Font sizes. */
    font: {
        tempo: number;
        caption: number;
        time: number;
        /** A time of ten minutes and more. */
        longTime: number;
        /** The last seconds: one digit. */
        count: number;
        state: number;
        then: number;
        title: number;
        /** The tempo of the next track. */
        badge: number;
        line: number;
        button: number;
        clock: number;
    };
}

/** The teacher view in a window of this size, without the safe area. */
export const teacherLayout = (width: number, height: number): TeacherLayout => {
    // Beside each other or under each other, whichever makes the numbers larger.
    const [beside, under] = [layoutOf(width, height, true), layoutOf(width, height, false)];
    const size = ({ font }: TeacherLayout) => font.tempo + font.time;
    return size(beside) >= size(under) ? beside : under;
};

const layoutOf = (width: number, height: number, landscape: boolean): TeacherLayout => {
    const padding = clamp(width * 0.025, 16, 32);
    const gap = clamp(padding * 0.75, 12, 24);
    const header = clamp(height * 0.09, 64, 88);
    const tracks = clamp(height * 0.115, 72, 124);
    const buttons = clamp(height * 0.14, 88, 136);
    const inset = clamp(padding * 0.9, 16, 28);

    const content = width - 2 * padding;
    const main = height - header - tracks - buttons - 3 * gap - padding;

    const figureWidth = landscape ? Math.round((content - gap) * 0.55) : content;
    const figureHeight = landscape ? main : Math.round((main - gap) * 0.45);
    const panelWidth = (landscape ? content - gap - figureWidth : content) - 2 * inset;
    const panelHeight = (landscape ? main : main - gap - figureHeight) - 2 * inset;

    const caption = clamp(Math.min(figureWidth * 0.09, figureHeight * 0.17), 32, 64);
    const tempo = Math.floor(Math.min(figureWidth / TEMPO_WIDTH, (figureHeight - caption * 1.4) / NUMBER_LINE));

    // The state above the time, what follows under it, and a bar.
    const state = clamp(Math.min(panelWidth / 6.2, panelHeight * 0.21), 36, 104);
    const then = clamp(Math.min(panelWidth / 8.2, panelHeight * 0.13), 24, 64);
    const left = panelHeight - state * 1.15 - then * 1.25 - 16 - gap;
    const time = Math.floor(Math.min(panelWidth / CLOCK_WIDTH, left / NUMBER_LINE));

    return {
        landscape,
        padding,
        gap,
        header,
        tracks,
        buttons,
        step: clamp(content * 0.11, 64, buttons),
        asked: clamp(content * 0.18, 108, 200),
        icon: clamp(Math.min(buttons * 0.42, content * 0.055), 28, 56),
        figure: landscape ? figureWidth : figureHeight,
        width: content,
        inset,
        font: {
            tempo,
            caption,
            time,
            longTime: Math.floor(Math.min(time, panelWidth / LONG_CLOCK_WIDTH)),
            count: Math.floor(Math.min(tempo, left / NUMBER_LINE)),
            state,
            then,
            title: clamp(tracks * 0.32, 26, 40),
            badge: clamp(tracks * 0.48, 36, 60),
            line: clamp(tracks * 0.22, 20, 28),
            button: clamp(Math.min(buttons * 0.25, content * 0.036), 20, 34),
            clock: clamp(header * 0.62, 40, 56),
        },
    };
};

export const lineHeightOf = (fontSize: number): number => Math.round(fontSize * NUMBER_LINE);

/** iPads have 132 points to the inch, and the iPad mini 163. */
export const POINTS_PER_MM = { iPad: 132 / 25.4, mini: 163 / 25.4 } as const;

/** How large something is to the eye, in minutes of arc. */
export const arcMinutes = (points: number, pointsPerMm: number, metres: number): number => (
    2 * Math.atan(points / pointsPerMm / 2 / (metres * 1000)) * (180 / Math.PI) * 60
);
