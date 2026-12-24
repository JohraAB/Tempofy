import { DIGIT_HEIGHT, POINTS_PER_MM, arcMinutes, lineHeightOf, teacherLayout } from '../teacherLayout';

// Without the status bar and the home indicator.
const SCREENS = [
    ['iPad mini, landscape', 1133, 700, 'mini'],
    ['iPad mini, portrait', 744, 1089, 'mini'],
    ['iPad 11-inch, landscape', 1180, 776, 'iPad'],
    ['iPad 11-inch, portrait', 820, 1136, 'iPad'],
    ['iPad Pro 13-inch, landscape', 1376, 988, 'iPad'],
    ['iPad Pro 13-inch, portrait', 1032, 1332, 'iPad'],
] as const;

const WINDOWS = [...SCREENS.map(([name, width, height]) => [name, width, height] as const), ['half of a 13-inch', 683, 988], ['the smallest window', 600, 600], ['the smallest window without the status bar', 600, 548], ['a flat window', 1376, 600], ['a high window', 600, 1332]] as const;

describe('the sizes of the teacher view', () => {
    it.each(SCREENS)('can be read from 4 metres on an %s', (_, width, height, screen) => {
        const { font } = teacherLayout(width, height);
        const seen = (size: number) => arcMinutes(size * DIGIT_HEIGHT, POINTS_PER_MM[screen], 4);
        // 20 minutes of arc are read at a glance, 16 are the least for reading with ease.
        expect(seen(font.tempo)).toBeGreaterThan(20);
        expect(seen(font.time)).toBeGreaterThan(15);
        expect(font.tempo).toBeGreaterThan(font.time);
    });

    it.each(WINDOWS)('has everything inside %s', (_, width, height) => {
        const layout = teacherLayout(width, height);
        const { font, padding, gap, inset, landscape, figure } = layout;
        const main = height - layout.header - layout.tracks - layout.buttons - padding - gap;
        const content = width - 2 * padding;
        const tempo = font.caption * 1.2 + lineHeightOf(font.tempo);
        const panel = 2 * inset + font.state * 1.15 + lineHeightOf(Math.max(font.time, font.count)) + font.then * 1.25 + gap + 16;
        if (landscape) {
            expect(Math.max(tempo, panel)).toBeLessThanOrEqual(main);
            expect(figure).toBeLessThan(content);
        } else {
            expect(tempo).toBeLessThanOrEqual(figure);
            expect(figure + gap + panel).toBeLessThanOrEqual(main);
        }
        expect(Math.min(...Object.values(font))).toBeGreaterThan(0);
        // The tempo buttons leave most of the row for pause and next, and can be hit.
        expect(layout.step).toBeGreaterThanOrEqual(64);
        expect(2 * layout.step + layout.asked).toBeLessThan(content * 0.5);
    });

    it('puts the tempo beside the time in landscape, and above it in portrait', () => {
        expect(teacherLayout(1376, 988).landscape).toBe(true);
        expect(teacherLayout(1032, 1332).landscape).toBe(false);
    });
});
