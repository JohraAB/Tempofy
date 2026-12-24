/* global __dirname, describe, expect, it */
import fs from 'fs';
import path from 'path';
import { PNG } from 'pngjs';
import app from '../../app.json';

const { icon, ios, android, web, plugins } = app.expo;
const splash = plugins.find((plugin) => plugin[0] === 'expo-splash-screen')[1];

/** The size of a picture, whether its file has an alpha channel, and how far its visible part reaches from the middle, as a part of half its width. */
const measure = (file) => {
    const bytes = fs.readFileSync(path.join(__dirname, '../..', file));
    const { width, height, data } = PNG.sync.read(bytes);
    let reach = 0;
    for (let i = 0; i < width * height; i++) {
        if (data[i * 4 + 3] > 8) reach = Math.max(reach, Math.hypot((i % width) + 0.5 - width / 2, Math.floor(i / width) + 0.5 - height / 2));
    }
    return { width, height, alpha: bytes[25] === 6, reach: reach / (width / 2) };
};

// Some pictures are named twice in app.json.
const measured = new Map();
const read = (file) => {
    if (!measured.has(file)) measured.set(file, measure(file));
    return measured.get(file);
};

describe('the icons in app.json', () => {
    // The App Store refuses an icon with an alpha channel.
    it.each([
        ['icon', icon],
        ['iOS light icon', ios.icon.light],
        ['iOS tinted icon', ios.icon.tinted],
    ])('has a filled square as %s', (_, file) => {
        const picture = read(file);
        expect(picture).toMatchObject({ width: 1024, height: 1024, alpha: false });
        expect(picture.reach).toBeGreaterThan(1.4);
    });

    // The system draws the background of these, and Android cuts them to a
    // circle: 66 of the 108 units of an icon, 192 of the 288 of a splash screen.
    it.each([
        ['iOS dark icon', ios.icon.dark, 1],
        ['Android foreground', android.adaptiveIcon.foregroundImage, 66 / 108],
        ['Android one-colour icon', android.adaptiveIcon.monochromeImage, 66 / 108],
        ['splash picture', splash.image, 192 / splash.imageWidth],
        ['dark splash picture', splash.dark.image, 192 / splash.imageWidth],
    ])('has a drawing without a background, inside the mask, as %s', (_, file, limit) => {
        const picture = read(file);
        expect(picture).toMatchObject({ width: 1024, height: 1024, alpha: true });
        expect(picture.reach).toBeGreaterThan(0.4);
        expect(picture.reach).toBeLessThanOrEqual(limit);
    });

    it('has a favicon', () => {
        expect(read(web.favicon)).toMatchObject({ width: 48, height: 48 });
    });
});
