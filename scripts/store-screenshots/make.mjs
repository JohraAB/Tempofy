// Makes the App Store pictures from captures of the app and a file of texts.
//
//   node scripts/store-screenshots/make.mjs --raw <captures> --out <folder> [--lang en] [--only iphone]
//   node scripts/store-screenshots/make.mjs --raw <captures> --boards <folder> --assets <assets.json>
//
// See README.md. Needs Google Chrome and ImageMagick, and the packages of the repo for the fonts.
import { Buffer } from 'node:buffer';
import { execFile, spawn } from 'node:child_process';
import { copyFileSync, existsSync, mkdirSync, mkdtempSync, readFileSync, readdirSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { promisify } from 'node:util';

const run = promisify(execFile);

const here = dirname(fileURLToPath(import.meta.url));
const args = Object.fromEntries(process.argv.slice(2).flatMap((a, i, all) => (a.startsWith('--') ? [[a.slice(2), all[i + 1]]] : [])));
const CHROME = process.env.CHROME ?? '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome';

// The colours of src/theme/tokens.ts. Pink is music and blue is a rest, here as in the app.
const PINK = '#E93696', BLUE = '#419ef9', RAISED = '#44446a', GROUND = '#1e1e2f', TEXT = '#ffffff';

/** The sizes App Store Connect takes. `design` is the width everything below is drawn at. */
export const SIZES = {
    iphone: { design: [440, 956], out: { 'iphone-large-1320x2868': [1320, 2868], 'iphone-medium-1206x2622': [1206, 2622] } },
    ipad: { design: [1376, 1032], out: { 'ipad-13-2752x2064': [2752, 2064] } },
};

/**
 * The pictures in their order. `raw` is the capture. `lift` is the part of it
 * that is shown larger, in points of the capture: top, height, how much
 * larger, and how far down it is moved so that no line under it is cut in half,
 * and how far in from both sides it starts.
 */
export const SHOTS = {
    iphone: [
        { id: 'tempo', raw: 'iphone-tempo', ground: PINK, lift: [121, 208, 1.1, -6] },
        { id: 'timer', raw: 'iphone-timer', ground: RAISED, lift: [368, 248, 1.1, -4] },
        { id: 'rest', raw: 'iphone-rest', ground: BLUE, lift: [368, 248, 1.1, -4] },
        { id: 'pattern', raw: 'iphone-pattern', ground: PINK },
        { id: 'dances', raw: 'iphone-dances', ground: RAISED },
        { id: 'setups', raw: 'iphone-setups', ground: PINK },
        { id: 'playlists', raw: 'iphone-playlists', ground: RAISED, logo: true },
    ],
    ipad: [
        { id: 'teacher', raw: 'ipad-teacher', ground: PINK },
        { id: 'rest', raw: 'ipad-rest', ground: BLUE },
        { id: 'soon', raw: 'ipad-soon', ground: RAISED },
        { id: 'tempo', raw: 'ipad-tempo', ground: PINK, lift: [87, 368, 1.04, 1] },
        { id: 'setups', raw: 'ipad-setups', ground: RAISED, lift: [106, 429, 1.6, 90, 412] },
    ],
};

/** Another look for the first picture, for the design canvas only: the ring of the logo behind the phone. */
export const ALTERNATIVE = { id: 'tempo', raw: 'iphone-tempo', ground: GROUND, ring: true };

/** Everything that differs between the phone's pictures and the iPad's, in design pixels. */
const LOOK = {
    iphone: { side: 32, top: 40, head: 50, sub: 21, gap: 14, icon: 30, name: 22, logoGap: 16, centre: false, screen: 372, frame: 9, radius: 48, headSpace: 262 },
    ipad: { side: 60, top: 44, head: 68, sub: 31, gap: 10, icon: 40, name: 30, logoGap: 16, centre: true, screen: 1064, frame: 16, radius: 34, headSpace: 206 },
};

const escape = text => text.replace(/&/g, '&amp;').replace(/</g, '&lt;');
const logo = readFileSync(join(here, '../../logo/directions/stopwatch.svg'), 'utf8');

const lockup = look => {
    // Its classes become plain colours: this is put into pages with other things on them.
    const mark = logo.replace(/<(style|title|desc)>[^]*?<\/\1>\n?/g, '').replace(/class="(\w+)"/g, (_, name) => `style="color: ${{ music: PINK, rest: BLUE, light: TEXT }[name]}"`).replace('<svg', `<svg aria-hidden="true" style="display: block; width: ${look.icon}px; height: ${look.icon}px; flex: none"`);
    return `<div style="display: flex; align-items: center; gap: 9px; margin-bottom: ${look.logoGap}px"><div style="background: ${GROUND}; border-radius: 8px; overflow: hidden; flex: none">${mark}</div><div style="font-family: 'Space Grotesk', sans-serif; font-weight: 700; font-size: ${look.name}px; line-height: 1">Tempofy</div></div>`;
};

/** One picture, as the markup of a page that is as large as the design. `head` is the size of the headline. */
export const markup = (kind, shot, [title, sub], src, head) => {
    const look = LOOK[kind];
    const [w, h] = SIZES[kind].design;
    const ink = shot.ground === BLUE ? GROUND : TEXT;
    const scale = look.screen / w;
    const left = (w - look.screen) / 2;
    const top = look.headSpace;
    const image = (width, style = '') => `<img src="${src}" alt="" style="display: block; width: ${width}px; height: ${(width * h) / w}px; ${style}">`;
    let lifted = '';
    if (shot.lift) {
        // By default as wide as a card of the app, which is 17 from both sides.
        const [y, height, larger, down = 0, inset = 17] = shot.lift;
        const part = [(w - 2 * inset) * scale * larger, height * scale * larger];
        const middle = top + (y + height / 2 + down) * scale;
        lifted = `<div style="position: absolute; left: ${(w - part[0]) / 2}px; top: ${middle - part[1] / 2}px; width: ${part[0]}px; height: ${part[1]}px; border-radius: 20px; overflow: hidden; box-shadow: 0 14px 34px rgba(13, 13, 23, 0.55)">${image(look.screen * larger, `margin: ${-y * scale * larger}px 0 0 ${-inset * scale * larger}px; max-width: none`)}</div>`;
    }
    return `<div style="position: relative; width: ${w}px; height: ${h}px; overflow: hidden; background: ${shot.ground}; color: ${ink}; font-family: Inter, sans-serif">
${shot.ring ? ring(w, h) : ''}<div data-words style="position: absolute; left: ${look.side}px; right: ${look.side}px; top: ${look.top}px; ${look.centre ? 'text-align: center' : ''}">
${shot.logo ? lockup(look) : ''}<h1 data-head style="margin: 0; font-family: 'Space Grotesk', sans-serif; font-weight: 700; font-size: ${head ?? look.head}px; line-height: 1.02; letter-spacing: -0.02em; text-wrap: balance">${escape(title)}</h1>
<p style="margin: ${look.gap}px 0 0; font-weight: 600; font-size: ${look.sub}px; line-height: 1.3; text-wrap: balance">${escape(sub)}</p>
</div>
<div style="position: absolute; left: ${left - look.frame}px; top: ${top - look.frame}px; padding: ${look.frame}px; background: #0d0d17; border-radius: ${look.radius + look.frame}px; box-shadow: 0 18px 50px rgba(13, 13, 23, 0.45)"><div style="border-radius: ${look.radius}px; overflow: hidden">${image(look.screen)}</div></div>
${lifted}
</div>`;
};

/** The ring of the logo, large, behind the device. */
const ring = (w, h) => `<svg aria-hidden="true" viewBox="0 0 1024 1024" style="position: absolute; left: ${-w * 0.42}px; top: ${h * 0.24}px; width: ${w * 1.84}px; height: ${w * 1.84}px"><g fill="none" stroke-width="104" stroke-linecap="round"><path stroke="${PINK}" d="M581.7 282.4A292 292 0 1 1 220 565"/><path stroke="${BLUE}" d="M253.7 429.8A292 292 0 0 1 442.3 282.4"/></g></svg>`;

const fontFace = (family, weight, file) => `@font-face{font-family:'${family}';font-weight:${weight};src:url('${pathToFileURL(resolve(here, '../../node_modules/@expo-google-fonts', file))}')}`;
const FONTS = [
    fontFace('Space Grotesk', 700, 'space-grotesk/700Bold/SpaceGrotesk_700Bold.ttf'),
    fontFace('Inter', 600, 'inter/600SemiBold/Inter_600SemiBold.ttf'),
].join('');

/** A Chrome of our own, spoken to over its debugging port. */
const openChrome = async () => {
    const profile = mkdtempSync(join(tmpdir(), 'store-screenshots-'));
    const chrome = spawn(CHROME, ['--headless=new', '--remote-debugging-port=0', `--user-data-dir=${profile}`, '--no-first-run', '--allow-file-access-from-files', '--force-color-profile=srgb', '--hide-scrollbars', 'about:blank'], { stdio: 'ignore' });
    const portFile = join(profile, 'DevToolsActivePort');
    for (let i = 0; !existsSync(portFile) || !readFileSync(portFile, 'utf8').includes('\n'); i++) {
        if (i > 150) throw new Error('Chrome did not start');
        await new Promise(r => setTimeout(r, 100));
    }
    const port = readFileSync(portFile, 'utf8').split('\n')[0];
    const [page] = (await (await fetch(`http://127.0.0.1:${port}/json`)).json()).filter(t => t.type === 'page');
    const socket = new WebSocket(page.webSocketDebuggerUrl);
    await new Promise((ok, no) => { socket.onopen = ok; socket.onerror = no; });
    let id = 0;
    const waiting = new Map();
    socket.onmessage = ({ data }) => { const m = JSON.parse(data); if (m.id) { waiting.get(m.id)(m); waiting.delete(m.id); } };
    const send = (method, params = {}) => new Promise((ok, no) => {
        waiting.set(++id, m => (m.error ? no(new Error(`${method}: ${m.error.message}`)) : ok(m.result)));
        socket.send(JSON.stringify({ id, method, params }));
    });
    const evaluate = async expression => {
        const { result, exceptionDetails } = await send('Runtime.evaluate', { expression, awaitPromise: true, returnByValue: true });
        if (exceptionDetails) throw new Error(exceptionDetails.exception?.description ?? exceptionDetails.text);
        return result.value;
    };
    const close = async () => {
        const gone = new Promise(r => chrome.once('exit', r));
        chrome.kill();
        await gone;
        rmSync(profile, { recursive: true, force: true, maxRetries: 5, retryDelay: 200 });
    };
    return { send, evaluate, close, profile };
};

// In the page: makes the headline smaller until the words end above the device. Returns its size, or null when it cannot fit.
const FIT = `(async () => {
    await document.fonts.ready;
    await Promise.all([...document.images].map(i => i.decode()));
    const words = document.querySelector('[data-words]'), head = document.querySelector('[data-head]');
    const room = ROOM;
    let size = parseFloat(head.style.fontSize);
    const fits = () => words.offsetTop + words.offsetHeight <= room && words.scrollWidth <= words.clientWidth;
    while (!fits() && size > 24) head.style.fontSize = (size -= 1) + 'px';
    return fits() ? size : null;
})()`;

const board = (title, kind, body) => `<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8">
<title>${escape(title)}</title>
<script src="./support.js"></script>
</head>
<body>
<x-dc>
<helmet>
<link rel="stylesheet" href="https://fonts.googleapis.com/css2?family=Inter:wght@600&family=Space+Grotesk:wght@700&display=swap">
<style>
body{margin:0}
a{color:inherit}a:hover{color:inherit}
</style>
</helmet>
${body.replace(/ data-(words|head)/g, '').replace(/<(path|rect|ellipse|circle)([^>]*?)\/>/g, '<$1$2></$1>')}
</x-dc>
<script type="text/x-dc" data-dc-script data-props='{"$preview":{"width":${SIZES[kind].design[0]},"height":${SIZES[kind].design[1]}}}'>
class Component extends DCLogic {
renderVals() {
return {};
}
}
</script>
</body>
</html>
`;

/** App Store Connect refuses transparency: three channels, no alpha. Throws when the file is not what Apple asks for. */
const finish = async (file, ground, size) => {
    await run('magick', [file, '-background', ground, '-alpha', 'remove', '-alpha', 'off', '-colorspace', 'sRGB', '-depth', '8', '-strip', '-define', 'png:color-type=2', '-define', 'png:compression-level=6', file]);
    const { stdout } = await run('magick', ['identify', '-format', '%m %wx%h %[channels] %[opaque]', file]);
    const [format, got, channels, , ] = stdout.split(' ');
    if (format !== 'PNG' || got !== size || channels !== 'srgb') throw new Error(`${file}: ${stdout}, not a PNG of ${size} without alpha`);
    return stdout;
};

const main = async () => {
    if (!args.raw || !(args.out || args.boards)) throw new Error('Use: make.mjs --raw <captures> --out <folder> [--lang en] [--only iphone]');
    const lang = args.lang ?? 'en';
    const texts = JSON.parse(readFileSync(join(here, 'texts', `${lang}.json`), 'utf8'));
    const assets = args.boards ? JSON.parse(readFileSync(args.assets, 'utf8')) : null;
    // A language can have captures of its own, in a folder with its name.
    const rawOf = name => [join(args.raw, lang, `${name}.png`), join(args.raw, `${name}.png`)].map(p => resolve(p)).find(existsSync);
    const chrome = await openChrome();
    const problems = [];
    const finishing = [];
    try {
        for (const kind of Object.keys(SHOTS).filter(k => !args.only || k === args.only)) {
            const [w] = SIZES[kind].design;
            const shots = args.boards && kind === 'iphone' ? [...SHOTS[kind], ALTERNATIVE] : SHOTS[kind];
            for (const [index, shot] of shots.entries()) {
                const number = String(index + 1).padStart(2, '0');
                const raw = rawOf(shot.raw);
                if (!raw) { problems.push(`${kind} ${number} ${shot.id}: no capture ${shot.raw}.png`); continue; }
                const words = texts[kind][shot.id];
                const page = join(chrome.profile, 'page.html');
                for (const [folder, [pw, ph]] of Object.entries(SIZES[kind].out)) {
                    writeFileSync(page, `<!doctype html><meta charset="utf-8"><style>${FONTS}html{zoom:${pw / w}}body{margin:0;background:${shot.ground}}</style>${markup(kind, shot, words, pathToFileURL(raw))}`);
                    await chrome.send('Emulation.setDeviceMetricsOverride', { width: pw, height: ph, deviceScaleFactor: 1, mobile: false });
                    await chrome.send('Page.navigate', { url: `${pathToFileURL(page)}?${index}${folder}` });
                    await chrome.evaluate(`new Promise(r => { const t = () => document.readyState === 'complete' && location.search === '?${index}${folder}' ? r() : setTimeout(t, 20); t(); })`);
                    const room = LOOK[kind].headSpace - LOOK[kind].frame - 10;
                    const size = await chrome.evaluate(FIT.replace('ROOM', room));
                    if (size === null) problems.push(`${kind} ${number} ${shot.id}: the words do not fit`);
                    if (args.boards) {
                        writeFileSync(join(args.boards, `Store${kind === 'ipad' ? 'IPad' : 'Phone'}${number}.dc.html`), board(words[0], kind, markup(kind, shot, words, assets[shot.raw], size)));
                        break;
                    }
                    const { data } = await chrome.send('Page.captureScreenshot', { format: 'png' });
                    const target = join(args.out, lang, folder);
                    mkdirSync(target, { recursive: true });
                    const file = join(target, `${number}-${shot.id}.png`);
                    writeFileSync(file, Buffer.from(data, 'base64'));
                    finishing.push(finish(file, shot.ground, `${pw}x${ph}`).then(got => console.log(got, `headline ${size}`, file)));
                }
            }
        }
        // The watch's pictures are the captures as they are: Apple shows them without a frame.
        const watch = [join(args.raw, lang), args.raw].flatMap(d => (existsSync(d) ? readdirSync(d).filter(f => /^watch-\d.*\.png$/.test(f)).map(f => join(d, f)) : []));
        if (args.out && (!args.only || args.only === 'watch')) {
            for (const [i, capture] of watch.sort().entries()) {
                const { stdout: size } = await run('magick', ['identify', '-format', '%wx%h', capture]);
                const target = join(args.out, lang, `apple-watch-${size}`);
                mkdirSync(target, { recursive: true });
                const file = join(target, `0${i + 1}-${capture.replace(/.*watch-\d+-/, '')}`);
                copyFileSync(capture, file);
                finishing.push(finish(file, 'black', size).then(got => console.log(got, file)));
            }
        }
        for (const done of await Promise.allSettled(finishing)) if (done.reason) problems.push(done.reason.message);
    } finally {
        await chrome.close();
    }
    if (problems.length) { console.error(problems.join('\n')); process.exitCode = 1; }
};

if (process.argv[1] === fileURLToPath(import.meta.url)) await main();
