import fs from 'fs';
import path from 'path';
import app from '../../app.json';

const { icon, ios, android, web, plugins } = app.expo;

/** Reads the start of a PNG file: its size, and whether it can have see-through parts. */
const png = (file) => {
    const head = fs.readFileSync(path.join(__dirname, '../..', file)).subarray(0, 26);
    return { width: head.readUInt32BE(16), height: head.readUInt32BE(20), alpha: head[25] === 6 };
};

describe('the icons in app.json', () => {
    // The stores refuse an iOS icon with see-through parts. Only the dark one
    // must have them: the system draws its background.
    it.each([
        ['icon', icon, false],
        ['iOS light', ios.icon.light, false],
        ['iOS dark', ios.icon.dark, true],
        ['iOS tinted', ios.icon.tinted, false],
        ['Android foreground', android.adaptiveIcon.foregroundImage, true],
        ['Android monochrome', android.adaptiveIcon.monochromeImage, true],
    ])('has a square %s of 1024', (_, file, alpha) => {
        expect(png(file)).toEqual({ width: 1024, height: 1024, alpha });
    });

    it('has the splash picture and the favicon', () => {
        const splash = plugins.find((plugin) => plugin[0] === 'expo-splash-screen')[1];
        expect(png(splash.image).alpha).toBe(true);
        expect(png(splash.dark.image).alpha).toBe(true);
        expect(png(web.favicon)).toMatchObject({ width: 48, height: 48 });
    });
});
