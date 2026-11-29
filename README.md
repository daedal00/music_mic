# music_mic

A macOS Electron app that plays music from your logged-in Spotify and YouTube Music web players (plus a local MP3/soundboard tab) and mixes it with your physical microphone into the **BlackHole 2ch** virtual device. In Microsoft Teams you select "BlackHole 2ch" as your single microphone, so call participants hear both you and the music.

## How it works

```
 Spotify / YouTube Music webviews (persist:music)
   |  webview preload hooks every HTMLMediaElement
   |  el.setSinkId(sink), el.volume = master * duck
   v
 +----------------------------+  Monitor OFF   +-----------------+
 | music sink                 | -------------> | BlackHole 2ch   | ---> Teams mic
 |                            |  Monitor ON    |  (sums inputs)  |      "BlackHole 2ch"
 |                            | -> Multi-Output Device (BlackHole + headphones)
 +----------------------------+                +-----------------+
                                                       ^
 Local / Soundboard tab (<audio> + setSinkId) ----------+  (same sink)
                                                       |
 Physical mic -> getUserMedia (no AEC/NS/AGC) -> GainNode -> AudioContext.setSinkId(BlackHole)
```

Why the music is not mixed in Web Audio: Spotify's DRM (Widevine) media is silent when routed through `createMediaElementSource`. So the music keeps playing through the normal media element, and each element is pointed at the output device with `setSinkId`. Only the mic (which is not DRM) goes through Web Audio. BlackHole sums the music and the mic into one input.

Ducking (manual, or auto when the mic level crosses a threshold) is done in the host by ramping the media element volume, not in the audio graph.

## Requirements

- macOS
- Node: tested with 22.20.0 only (other versions not verified)
- castlabs Electron ("Electron for Content Security", `+wvcus` build) for Widevine. Stock Electron cannot play Spotify. It is installed from GitHub by `npm install`.

```sh
npm install
```

`postinstall` fetches the castlabs Electron binary. If the binary is missing, run:

```sh
node node_modules/electron/install.js
```

## One-time setup

1. Install BlackHole 2ch: `brew install blackhole-2ch`, or use the installer from https://existential.audio/blackhole/. If BlackHole 2ch does not show up in Audio MIDI Setup, restart Core Audio with `sudo killall coreaudiod` (or reboot).
2. Allow microphone access: System Settings > Privacy & Security > Microphone. The app also shows a "Grant microphone access" button on first run; device names are hidden until it is granted. When you run the app from a terminal, macOS may list the permission under your terminal app (Terminal, iTerm, VS Code) instead of Electron; enable that entry and restart the app.
3. To hear the music yourself (Monitor), create a Multi-Output Device in Audio MIDI Setup:
   - Click `+` > Create Multi-Output Device.
   - Tick **BlackHole 2ch** and your headphones.
   - Set the headphones as the primary device (clock source).
   - Enable **Drift Correction** on BlackHole 2ch.
   - Set the Multi-Output Device and BlackHole 2ch to 48,000 Hz (Format) so nothing gets resampled.
4. In the app, pick that device as **Monitor output**. The setup panel at the top tells you what is still missing.

## Using it

```sh
npm run build && npm start     # or: npm run dev
```

- Log into Spotify and YouTube Music in their tabs. Sessions persist in the `persist:music` partition across launches.
- Header controls: master volume, **Duck** (drops music to 20% of master), **Mute**, and **Monitor** (music also goes to your headphones via the Multi-Output device).
- **Status strip**: shows where audio goes ("Teams mic: ... | Music: ...") and what is still missing. A red `route-error` appears there when a player cannot be routed to the Music output.
- Mic: choose the physical mic, set gain, mute it, and optionally enable **auto-duck**. Music ducks smoothly when the mic level goes above the threshold (dB) and recovers after a short hold. Auto-duck does nothing while the mic is muted.
- **Local / Soundboard** tab: play local audio files. They go to the same sink as the web players. Use **Add tracks...** / **Add sounds...** to add files, the remove button on an item to drop it, or drag audio files onto the panel.
- **Music output** (BlackHole 2ch) and **Monitor output** (a Multi-Output device) are auto-detected and can be changed in the device settings row. The mic always goes to the detected BlackHole, even if Music output is set to something else. In that case a warning says the music is not going to Teams.
- **Monitor output** lists only Multi-Output devices. The Monitor toggle is disabled until one exists.
- Settings (volume, devices, mic gain, Monitor, auto-duck and threshold) are saved in the app's localStorage (`musicMic.settings.v1`) and restored on launch. Mute and Duck are never saved.

### Shortcuts

| Shortcut | Action |
| --- | --- |
| Ctrl+Option+Shift+D | Toggle Duck (global, works while another app is focused) |
| Ctrl+Option+Shift+M | Toggle Music mute (global) |
| Ctrl+Option+Shift+K | Toggle Mic mute (global) |
| Cmd+1 / Cmd+2 / Cmd+3 | Switch to Spotify / YouTube Music / Local (View menu) |
| Cmd+W | Close the window (File menu) |

Global shortcuts include Shift so they do not collide with VoiceOver's Ctrl+Option commands.

If another app already owns a global shortcut, the app logs a warning and keeps running without it.

## Microsoft Teams

Settings > Devices (new Teams: Settings > Devices > Audio settings). Labels vary by Teams version.

- **Microphone**: `BlackHole 2ch`
- **Speaker**: your headphones. Not BlackHole and not the Multi-Output device, otherwise audio loops back into the call.
- **High fidelity music mode**: turn it on (new Teams: Settings > Devices > Audio settings > "High fidelity music mode"). In a meeting, open More (...) > Settings > Audio and enable music mode. Set noise suppression to Off or Low, or Teams will chew up the music. With headphones you can also turn off Echo cancellation under music mode.

Do not monitor through Teams. Use the app's Monitor toggle to hear the music yourself.

## Development

| Script | What it does |
| --- | --- |
| `npm run dev` | electron-vite dev server with HMR |
| `npm run build` | build main, preload and renderer into `out/` |
| `npm start` | run the built app (`electron-vite preview`) |
| `npm run typecheck` | `tsc --noEmit` |
| `npm test` | vitest unit tests (`tests/unit`) |
| `npm run test:e2e` | Playwright `_electron` tests (`tests/e2e`); run `npm run build` first |
| `npm run dist` | build and package an arm64 `.dmg` and `.zip` into `dist/` without VMP signing (electron-builder) |
| `npm run dist:signed` | same, plus castlabs EVS VMP signing so Spotify plays in the packaged app (see Packaging) |
| `npm run check:device` | real-device check over CDP (see below); local only, not run in CI |

Layout: `src/main` (main process), `src/preload` (host preload and `webview-preload`), `src/renderer` (React UI), `src/shared` (pure logic, no Electron imports).

`MUSIC_MIC_E2E=1` is set by the e2e tests. It makes the webviews load `about:blank` instead of the real sites, adds Chromium's fake audio device and fake-UI switches (`use-fake-device-for-media-stream`, `use-fake-ui-for-media-stream`), allows device labels on localhost fixtures, and removes Playwright's `disable-component-update` switch so the Widevine component can load.

### Packaging

`npm run dist` produces an arm64 build using the castlabs Electron from `node_modules`, ad-hoc code signed (`identity: "-"`, no Apple Developer ID). Without VMP signing, Spotify will not play in it: the castlabs binary only carries a development VMP certificate.

`npm run dist:signed` adds castlabs EVS VMP signing (production Widevine, free) through the `afterPack` hook in `scripts/vmp-sign.cjs`. It runs `sign-pkg` and `verify-pkg` before the ad-hoc code signature, as macOS requires. One-time setup (see https://github.com/castlabs/electron-releases/wiki/EVS):

```sh
python3 -m pip install --upgrade castlabs-evs
python3 -m castlabs_evs.account signup     # e-mail confirmation code; later machines: account reauth
```

EVS tokens expire monthly; the hook prompts for your password when they do (or run `python3 -m castlabs_evs.account reauth`).

The app is not notarized, so on first launch use right-click > Open (or `xattr -cr "Music Mic.app"`).

### Releases

CI (`.github/workflows/ci.yml`) packages every push and PR but never publishes; download the `.dmg`/`.zip` from the run's artifacts.
To publish a release, bump `version` in `package.json`, commit, then push a matching tag:

```sh
git tag v0.2.0 && git push origin v0.2.0
```

`.github/workflows/release.yml` checks that the tag matches `package.json`, runs the tests, VMP-signs the app, and uploads the `.dmg` and `.zip` to a **draft** GitHub Release using the workflow's built-in `GITHUB_TOKEN` (no personal token needed). Review the draft on GitHub and publish it.

Signing needs two repository secrets with your EVS credentials (a release fails without them; CI builds stay unsigned):

```sh
gh secret set EVS_ACCOUNT_NAME
gh secret set EVS_PASSWD
```

### Device check

`npm run check:device` launches the built app (building if `out/` is missing) with `--remote-debugging-port=9333` and checks on real hardware: mic active with no error and sinking to BlackHole, both Spotify and YouTube Music guests route a generated tone to BlackHole with no sink error, switching Music output to another device and back applies within 2s, the BlackHole loopback level rises while the tone plays, `route-status` mentions BlackHole with no `route-error`, the Spotify source reports `playing`, and a non-virtual Music output shows the warning while the mic stays on BlackHole. It restores your saved settings afterwards. It prints PASS/FAIL per check and exits non-zero on failure. Needs BlackHole 2ch and microphone permission; quit other running instances of the app first. CI runs `.github/workflows/ci.yml` (typecheck, unit, build, e2e, dist) and does not run this.

## Troubleshooting

- **"Playback of protected content is not enabled"**: the Widevine component has not been installed. The first launch needs network access so the component can download. Make sure you are on the castlabs Electron build, not stock Electron. For distributable builds, the app must also be VMP/EVS signed with castlabs' signing tooling, or Widevine will refuse to play.
- **Setup panel says BlackHole is missing after installing it**: run `sudo killall coreaudiod` (or reboot), then relaunch the app.
- **No music in Teams**: check that the app's "Music output" select points at BlackHole 2ch, check the setup panel for a missing BlackHole, confirm Teams' microphone is `BlackHole 2ch`, and confirm music is not paused or muted/ducked.
- **People hear an echo**: Teams' speaker is set to BlackHole or the Multi-Output device. Set it to your headphones.
- **You hear yourself**: the mic is not routed to your headphones by this app; check that Teams or macOS is not monitoring the input, and that the Multi-Output device is only used as the music sink.
- **Bad sound with Bluetooth headphones**: when a Bluetooth headset's mic is in use, macOS drops to the low-quality HFP profile. Pick the built-in or a wired/USB mic as the app's mic so the headphones stay in high-quality output mode.
- **Known gaps**: media inside iframes or shadow DOM may bypass the media element hook and play to the default output.
