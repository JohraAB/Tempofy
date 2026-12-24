// Makes every icon of the app from one drawing in logo/directions.
//
//   node logo/make.mjs                 the chosen logo (CHOSEN below)
//   node logo/make.mjs metronome       another direction
//   node logo/make.mjs --store <dir>   the store pictures as well, in <dir>
//
// To change the logo for good: change CHOSEN, run this, and make a new native
// build. Icons and the splash screen are not part of an over-the-air update.
//
// Needs rsvg-convert (brew install librsvg). pngjs comes with Expo.
import { execFile } from 'node:child_process';
import { mkdirSync, readdirSync, readFileSync, writeFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { parseArgs } from 'node:util';

const CHOSEN = 'stopwatch';

const { PNG } = createRequire(import.meta.url)('pngjs');
const here = dirname(fileURLToPath(import.meta.url));
const assets = join(here, '..', 'assets');

// The colours are those of src/theme/tokens.ts: ground, primary, info, onPrimary.
const GROUND = '#1e1e2f';
const COLORS = { music: '#E93696', rest: '#419ef9', light: '#ffffff' };
// iOS colours the light parts of a tinted icon, so the parts differ in brightness.
const TINTED = { music: '#ffffff', rest: '#8c8c8c', light: '#ffffff' };
const WHITE = { music: '#ffffff', rest: '#ffffff', light: '#ffffff' };
const ON_LIGHT = { music: '#E93696', rest: '#1f7fe0', light: '#1e1e2f' };

const { values, positionals } = parseArgs({ allowPositionals: true, options: { store: { type: 'string' } } });
const name = positionals[0] ?? CHOSEN;
const directions = readdirSync(join(here, 'directions')).filter((f) => f.endsWith('.svg')).map((f) => f.slice(0, -4));
if (!directions.includes(name)) {
    console.error(`No direction "${name}". There are: ${directions.join(', ')}`);
    process.exit(1);
}

const inner = (file) => readFileSync(join(here, file), 'utf8')
    .replace(/^[\s\S]*?<svg[^>]*>/, '')
    .replace(/<\/svg>\s*$/, '')
    .replace(/<(title|desc|style)>[\s\S]*?<\/\1>\s*/g, '')
    .trim();
const symbol = inner(`directions/${name}.svg`);
const word = inner('name.svg');
const style = (colors) => `<style>${Object.entries(colors).map(([part, color]) => `.${part}{color:${color}}`).join('')}</style>`;

const render = (svg, size) => new Promise((resolve, reject) => {
    const child = execFile('rsvg-convert', ['-w', size, '-h', size], { encoding: 'buffer', maxBuffer: 1 << 27 }, (error, out) => {
        if (!error) resolve(out);
        else reject(error.code === 'ENOENT' ? new Error('rsvg-convert is missing: brew install librsvg') : error);
    });
    child.stdin.on('error', () => {});
    child.stdin.end(svg);
});

/** The middle and the reach of the drawing, measured on its pixels. */
const measure = async () => {
    const size = 512;
    const { data } = PNG.sync.read(await render(`<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 1024 1024">${style(WHITE)}${symbol}</svg>`, size));
    let [left, top, right, bottom] = [size, size, 0, 0];
    const points = [];
    for (let y = 0; y < size; y++) {
        for (let x = 0; x < size; x++) {
            if (data[(y * size + x) * 4 + 3] <= 8) continue;
            left = Math.min(left, x);
            right = Math.max(right, x + 1);
            top = Math.min(top, y);
            bottom = Math.max(bottom, y + 1);
            points.push([x + 0.5, y + 0.5]);
        }
    }
    const [cx, cy] = [(left + right) / 2, (top + bottom) / 2];
    // From the middle to the farthest point: what a round mask must leave free.
    const reach = points.reduce((most, [x, y]) => Math.max(most, Math.hypot(x - cx, y - cy)), 0);
    return { cx: cx * 2, cy: cy * 2, width: (right - left) * 2, height: (bottom - top) * 2, reach: reach * 2 + 1 };
};
const box = await measure();
const placed = (x, y, scale) =>
    `<g transform="translate(${x} ${y}) scale(${scale.toFixed(4)}) translate(${-box.cx} ${-box.cy})">${symbol}</g>`;

/** The symbol in the middle of a square. Its longest side (`side`) or the circle around it (`reach`) is that part of the square. */
const square = ({ colors = COLORS, ground, radius = 0, side, reach }) => {
    const scale = side ? (1024 * side) / Math.max(box.width, box.height) : (512 * reach) / box.reach;
    const background = ground ? `<rect width="1024" height="1024" rx="${radius}" fill="${ground}"/>` : '';
    return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 1024 1024">${style(colors)}${background}${placed(512, 512, scale)}</svg>`;
};

/** `flat` leaves out the alpha channel, as the App Store wants its icon. Otherwise it is always there. */
const write = async (path, svg, size, flat) => {
    const png = PNG.sync.read(await render(svg, size));
    writeFileSync(path, PNG.sync.write(png, { colorType: flat ? 2 : 6, inputHasAlpha: true }));
};

const icon = square({ ground: GROUND, side: 0.78 });
const jobs = [
    // iOS: light, dark (the system draws the background) and tinted. icon.png is also the icon of the watch app.
    write(join(assets, 'icon.png'), icon, 1024, true),
    write(join(assets, 'icon-dark.png'), square({ side: 0.78 }), 1024),
    write(join(assets, 'icon-tinted.png'), square({ colors: TINTED, ground: '#000000', side: 0.78 }), 1024, true),
    // Android: only a circle of 66 of the 108 units is never cut off.
    write(join(assets, 'adaptive-icon.png'), square({ reach: 64 / 108 }), 1024),
    write(join(assets, 'adaptive-icon-monochrome.png'), square({ colors: WHITE, reach: 64 / 108 }), 1024),
    // A notification icon is a white shape on nothing: 24 units, 22 of them used.
    write(join(assets, 'notification-icon.png'), square({ colors: WHITE, side: 22 / 24 }), 96),
    // Android 12 and later cut the splash picture to a circle of 192. In app.json the picture is 192 wide too.
    write(join(assets, 'splash-icon.png'), square({ reach: 0.96 }), 1024),
    write(join(assets, 'favicon.png'), square({ ground: GROUND, radius: 224, side: 0.78 }), 48),
    // The mark beside the name on the sign-in screen: 56 points.
    ...[1, 2, 3].map((x) => write(join(assets, `mark${x > 1 ? `@${x}x` : ''}.png`), square({ side: 1 }), 56 * x)),
];

/** The symbol with the name, for the web, print and store pages. */
const lockup = (colors, text) => {
    const width = Math.round((box.width * 1000) / box.height);
    // The capitals are 620 high beside a symbol of 1000, on the same middle line.
    const capital = 620 / 700;
    return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${Math.ceil(width + 260 + 4227 * capital)} 1000">
<title>Tempofy</title>
${style(colors)}
${placed(width / 2, 500, 1000 / box.height)}
<g fill="${text}" transform="translate(${width + 260} 190) scale(${capital.toFixed(4)})">${word}</g>
</svg>
`;
};
writeFileSync(join(here, 'tempofy-on-dark.svg'), lockup(COLORS, '#ececf4'));
writeFileSync(join(here, 'tempofy-on-light.svg'), lockup(ON_LIGHT, GROUND));

if (values.store) {
    mkdirSync(values.store, { recursive: true });
    jobs.push(
        write(join(values.store, 'app-store-1024.png'), icon, 1024, true),
        // Google Play rounds the corners itself, and wants 32 bits.
        write(join(values.store, 'google-play-512.png'), icon, 512),
    );
}
await Promise.all(jobs);
console.log(`${name}: ${jobs.length} pictures and 2 lockups`);
