# App Store pictures

`make.mjs` puts captures of the app and a file of texts together into finished pictures, in every size App Store Connect asks for: PNG, sRGB, no transparency. It stops with an error when words do not fit or a file has the wrong size.

```bash
node scripts/store-screenshots/make.mjs --raw <captures> --out <folder>
```

- **Needs** Google Chrome, ImageMagick (`brew install imagemagick`) and the repo's packages, for the fonts.
- **`--raw`** is a folder with one capture for each picture: the names are in `SHOTS`. iPhone captures are from an iPhone Pro Max (1320 x 2868), iPad captures from a 13-inch iPad in landscape (2752 x 2064). `watch-1-….png` and so on are passed on as they are.
- **Another language:** copy `texts/en.json` to `texts/sv.json`, change the words and add `--lang sv`. Captures in `<captures>/sv/` are used before the others.
- **Another size:** add it to `out` in `SIZES`.
- **Only one device:** `--only iphone`, `ipad` or `watch`.

The captures show made-up playlists, songs and artists, on purpose: no real names or covers may be in the pictures. The code that fills the app with them is not in the repo.

Pink is music and blue is a rest, in the pictures as in the app. The boards are on the design canvas, under "App Store pictures for 5.0"; `--boards <folder> --assets <file>` makes them from the same code, where the file says which uploaded picture is which capture.

Apple's sizes: https://developer.apple.com/help/app-store-connect/reference/app-information/screenshot-specifications
