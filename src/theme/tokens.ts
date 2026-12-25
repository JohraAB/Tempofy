// The design tokens, from the "Colours, type and components" board of the
// design canvas. The colours are the Vote4Dance dark theme: pink means tempo
// and play, blue means rest.

export const colors = {
    /** Screen background. */
    ground: '#1e1e2f',
    /** Cards, fields and panels. */
    raised: '#2e2e48',
    /** Pills, small buttons and dividers. */
    border: '#44446a',
    /** Tracks behind sliders and progress bars. */
    borderStrong: '#525280',
    /** Titles, body text and icons. */
    text: '#ececf4',
    /** Secondary lines and labels. */
    textMuted: '#c4c4e0',
    /** The outline of a secondary button. Not for text on `border`. */
    textSubtle: '#a6a6cc',
    /** Main buttons, bars and progress. */
    primary: '#E93696',
    /** Labels on `primary`. */
    onPrimary: '#ffffff',
    /** Tempo numbers and the track that is playing. */
    link: '#fd77a4',
    /** Rests. */
    info: '#419ef9',
    /** Problems, and the lost connection. */
    warning: '#ff9f89',
    /** Labels on `text`, `info` and other light fills. */
    onLight: '#1e1e2f',
} as const;

export type ColorName = keyof typeof colors;

/** Tiles behind a cover that has no picture. Light text is readable on all of them. */
export const artworkColors = ['#2F6B62', '#3E4A8C', '#7A4B6B', '#6B3F3F', '#4F5D75', '#73561f'] as const;

/** The spacing steps, in px: 4, 8, 12, 16, 24 and 32. */
export const spacing = { xs: 4, sm: 8, md: 12, lg: 16, xl: 24, xxl: 32 } as const;

/** Corners: 4 covers (Spotify's rule), 8 small things and segments, 12 controls, 16 cards, full for buttons. */
export const radii = { cover: 4, artwork: 8, control: 12, card: 16, full: 999 } as const;

/** The smallest side of anything that can be pressed. */
export const MIN_TOUCH_SIZE = 44;

/** Content on a tablet or in landscape is not stretched wider than this. */
export const MAX_CONTENT_WIDTH = 560;

// A custom font has one file per weight, so the weight is chosen by the family
// name. Never set fontWeight next to one of these: Android would fall back to
// the system font.
export const fonts = {
    headingBold: 'SpaceGrotesk_700Bold',
    headingMedium: 'SpaceGrotesk_500Medium',
    body: 'Inter_400Regular',
    bodyMedium: 'Inter_500Medium',
    bodySemibold: 'Inter_600SemiBold',
} as const;

const text = (fontFamily: string, fontSize: number, lineHeight: number) => ({ fontFamily, fontSize, lineHeight });

/** Text styles. The smallest is 14 px. */
export const typography = {
    /** The tempo inside the tap circle. */
    tapTempo: text(fonts.headingBold, 72, 76),
    /** Time left in the player. */
    timeLeft: text(fonts.headingBold, 56, 60),
    /** The chosen tempo on the Tracks screen. */
    tempo: text(fonts.headingBold, 44, 48),
    /** The current tempo in the player. */
    tempoPlayer: text(fonts.headingBold, 40, 44),
    /** The one-line pitch on the Connect screen. */
    hero: text(fonts.headingBold, 34, 40),
    /** The title of a screen that is one message. */
    message: text(fonts.headingBold, 30, 36),
    /** The title of a screen. */
    screenTitle: text(fonts.headingBold, 28, 34),
    /** The title of a waiting state. */
    stateTitle: text(fonts.headingBold, 26, 32),
    /** The app's name beside its mark. */
    brand: text(fonts.headingBold, 24, 28),
    /** Track titles and error titles. */
    trackTitle: text(fonts.headingBold, 22, 28),
    /** The title in a compact header, beside a back button. */
    headerTitle: text(fonts.headingBold, 17, 22),
    /** Numbers in pills and steppers. */
    numeral: text(fonts.headingMedium, 15, 20),
    body: text(fonts.body, 16, 24),
    /** The label of a large button. */
    button: text(fonts.bodySemibold, 17, 22),
    /** Row titles and the labels of small buttons. */
    rowTitle: text(fonts.bodySemibold, 15, 20),
    /** Short lines beside an icon. */
    line: text(fonts.body, 15, 20),
    /** Labels of chips, segments and sections. */
    label: text(fonts.bodySemibold, 14, 18),
    /** Second lines. The smallest text there is. */
    secondary: text(fonts.body, 14, 18),
} as const;

export type TypographyName = keyof typeof typography;
