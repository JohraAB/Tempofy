# The Tempofy logo

A round of the timer: the music in pink, then the rest in blue, under the button of a stopwatch, with a note in the middle. The stopwatch and the note come from the first icon.

- `directions/` has the drawings. `stopwatch` is the one in use. The others are `stopwatch-play`, `pendulum`, `metronome` and `beats`.
- `make.mjs` makes every picture in `assets/`, and `tempofy-on-dark.svg` and `tempofy-on-light.svg` (the symbol with the name).
- `name.svg` is the name in Space Grotesk Bold (SIL Open Font License 1.1), as outlines.

To change the logo, set `CHOSEN` in `make.mjs` and run:

```bash
node logo/make.mjs
```

It needs `rsvg-convert` (`brew install librsvg`). The icon and the splash screen change with a new native build, not with an over-the-air update. For the store pictures, add `--store <folder>`.

A drawing is 1024 by 1024 without a background. Its parts have the class `music`, `rest` or `light`, and `currentColor` as their colour, so that the script can colour them for each use.

`assets/notification-icon.png` is not in use yet. It is there for the first notification on Android.
