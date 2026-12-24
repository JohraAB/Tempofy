# Tempofy on Apple Watch

A small SwiftUI app that shows what the phone's player does and presses its buttons. The phone does all the work: the watch has no timer and no Spotify of its own.

- **It works while Tempofy is on the phone's screen**, on a stand or anywhere near. When the phone is locked or shows another app, Tempofy's timer stands still, and the watch says "Open Tempofy on your phone".
- The boards are on the design canvas, under "After 5.0: Apple Watch".

## Where things are

The Swift files are in `targets/watch`.

| | |
|---|---|
| `src/watch/protocol.ts`, `Protocol.swift` | What the two say to each other. Change them together. |
| `src/watch/WatchBridge.tsx` | Sends the player's state, and does what the watch's buttons say with the player's own commands. |
| `modules/watch-link` | The native link on the phone (WatchConnectivity). iOS only. |
| `PhoneLink.swift` | The native link on the watch. |
| `WristTap.swift` | The tap on the wrist 5 s before a rest is over. |
| `PlayerView.swift`, `MessageView.swift`, `TempoView.swift`, `TapViews.swift` | The screens. |

A state is sent twice: as the application context, which waits for the watch app to open, and as a message, which arrives at once. `at` tells which is newer.

A command says what the watch showed when it was pressed. The phone drops it when that is no longer what goes on, so a "Pause" that crosses the start of a rest does nothing.

## Building it

It is left out of a build unless `TEMPOFY_WATCH_APP=1` is set when `expo prebuild` or `eas build` reads the config. Without it the phone app is as before.

```bash
TEMPOFY_WATCH_APP=1 npx expo prebuild -p ios --clean
```

The files in `targets/watch` become part of the Xcode target by themselves (`@bacons/apple-targets`). Anything put there can end up in the app, which is why this text is here instead.

`scripts/watch-check/run.sh pictures` checks the logic of the watch app and draws its screens on a Mac, without a watch or a simulator.

The bundle identifier is `com.ekorn.Tempofy.watchkitapp`. It cannot be another one: an old Tempofy had a watch app with it, and Apple refuses an update that changes it (ITMS-90477). EAS needs an App Store profile for it, which `eas credentials -p ios` makes. The build profile `testflight-watch` in `eas.json` is the store build with the watch app in it, on an update channel of its own; `production` is without it.

To put the watch app in the store build:

1. Set `TEMPOFY_WATCH_APP` to `1` for `production` in `eas.json`.
2. Add watch screenshots in App Store Connect.

`preview` and `development` have no profile for the watch app: a build of those with the variable set fails until `eas credentials` has made one.
