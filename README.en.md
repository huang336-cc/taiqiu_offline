<p align="center">
  <img src="billiards-cn/dist/assets/icon-512.png" alt="Ultraman Billiards" width="140" />
</p>

# Ultraman Billiards · Chinese Offline Edition

<p align="center"><a href="README.md"><b>中文</b></a> | <b>English</b></p>

[![License: GPL v3](https://img.shields.io/badge/License-GPLv3-blue.svg)](https://www.gnu.org/licenses/gpl-3.0)
[![Platform](https://img.shields.io/badge/platform-Android%205.0%2B-brightgreen.svg)](#download)
[![Permissions](https://img.shields.io/badge/Permissions-INTERNET%20only%20(LAN%20%2B%20optional%20update)-brightgreen.svg)](#privacy)
[![Version](https://img.shields.io/badge/version-v1.22.0-blue.svg)](../../releases/latest)

A fully Chinese, ad-free Android billiards game. Built on a realistic three.js physics engine with a built-in local AI opponent; single-player is fully offline. Optional **LAN multiplayer** (same Wi-Fi, direct connection) is available, requesting exactly one `INTERNET` permission. Single-player makes no network requests at all — the only outbound access is the optional delta-update check, which can be switched off in settings.

- Current version: **v1.22.0** (2026-12-04)
- Game modes: 8-Ball (Chinese black 8), 9-Ball, Snooker, 3-Cushion, Practice
- Opponents: Steady / Aggressive / Professional — all computed locally

<p align="center">
  <img src="docs/screenshots/menu.jpg" alt="Main Menu · Minimal Scene by Default" width="49%" />
  <img src="docs/screenshots/eightball-aim.jpg" alt="Eight Ball · Cue View" width="49%" />
</p>
<p align="center"><em>Main menu: mode, opponent, scene and cue; Eight Ball: low cue view in the Minimal scene</em></p>

<p align="center">
  <img src="docs/screenshots/eightball-plan.jpg" alt="Eight Ball · Top View" width="49%" />
  <img src="docs/screenshots/nineball.jpg" alt="Nine Ball · Minimal Scene" width="49%" />
</p>
<p align="center"><em>Eight Ball top view for reading the table; Nine Ball: the rack before the break</em></p>

<p align="center">
  <img src="docs/screenshots/threecushion.jpg" alt="Three Cushion · Pocketless Table" width="49%" />
  <img src="docs/screenshots/settings.jpg" alt="Settings · Break Order and Frame Cap" width="49%" />
</p>
<p align="center"><em>Three Cushion: pocketless three-ball table; break order and frame-rate cap in settings</em></p>

<p align="center">
  <img src="docs/screenshots/cuetheme.jpg" alt="Cue Skins · 20+ Themes" width="74%" />
</p>
<p align="center"><em>Cue skins: automatic matching or 20 standalone themes; tap to switch, tap again for a full-screen 3D preview</em></p>

### Five 3D Scenes

<p align="center">
  <img src="docs/screenshots/scene-min.jpg" alt="Minimal" width="32%" />
  <img src="docs/screenshots/scene-room.jpg" alt="Indoor Pool Hall" width="32%" />
  <img src="docs/screenshots/scene-tea.jpg" alt="Chinese Tea Room" width="32%" />
</p>
<p align="center">
  <img src="docs/screenshots/scene-cell.jpg" alt="Cell Culture Pod" width="32%" />
  <img src="docs/screenshots/scene-seed.jpg" alt="Seed Embryo" width="32%" />
</p>
<p align="center"><em>Minimal (default) · Indoor pool hall · Chinese tea room · Cell culture pod · Seed embryo. Switch under “Table Looks → Scene”; your choice is remembered</em></p>

> **Derivative Work Notice**
> This project is a **derivative work** of the open-source project [tailuge/billiards](https://github.com/tailuge/billiards),
> modified on **August 3, 2026**.
> The original project is copyrighted by tailuge and its contributors, and is licensed under the GNU GPL v3.0.
> This derivative work is likewise released under **GPL-3.0**.

---

## Download

**Online Play Page**: <https://a7b9dc0cd0da80587.app.workbuddy.host/?sharecode=I67DJCFW6E>

> The link carries an access token `?sharecode=I67DJCFW6E` — copy it **as a whole**, including the query string. Sharing a QR code image avoids chat apps truncating the URL.

No installation needed — **play online** right in your browser, or download the latest APK from that page.

### Release assets

Every [Release](../../releases) ships two assets:

| Asset | Purpose |
|---|---|
| `billiards-cn-v1.22.0.apk` | Android installer, ~16 MB, Android 5.0+ |
| `release-v1.22.0.zip` | Full release bundle: APK + frontend source + build output + release notes, ~77 MB |

Installation instructions and FAQs can be found in [`docs/安装与使用说明.md`](docs/安装与使用说明.md).

---

## Features

| | |
|---|---|
| **Offline / LAN Play** | Offline single-player by default, optional LAN multiplayer; no account, no ads, no in-app purchases, no telemetry. The only outbound access is the optional content update (can be disabled), which carries no device information |
| **Minimal Permissions** | `AndroidManifest.xml` declares only one `INTERNET` (LAN play plus optional content update), and no storage/location/phone/camera permissions; verify yourself with `aapt2 dump badging` |
| **All Chinese** | Menus, gameplay, settings, foul prompts, and results text fully localized |
| **Realistic Physics** | Inherits the original project's ball collision, spin (English), cushion rebound, and friction models |
| **Five game modes** | 8-Ball (Chinese black 8), 9-Ball, Snooker, 3-Cushion, and Practice, with foul and win conditions implemented to standard rules; Snooker uses a real 12-ft table with Ø52.5mm balls |
| **Three AI tiers** | Steady, Aggressive, Professional. The professional tier plays combination shots, one-cushion banks, and cluster breakouts; the lower tiers run a first-contact self-check to avoid fouls. Everything runs locally |
| **Selectable break order** | "Winner breaks" (default) or "Alternate breaks", effective in 8-Ball and 9-Ball; snooker always starts with the player. The AI breaks automatically when it is its turn |
| **Adjustable quality** | Six-tier LOD system plus a frame-rate cap (30 / 60 / 90 / 120 / unlimited), with automatic device detection so low-end phones stay smooth |
| **Three UI themes** | Paper / Felt / Midnight, switched instantly, applied globally and remembered, from the home screen to the in-game HUD |
| **20+ cue themes** | Dragon Slayer, Azure Dragon, Fire Qilin, Ultraman, Ink Cloud Dragon, Star Core and more, plus an "auto match the table" option |
| **Five 3D scenes** | Minimal (default, beige walls and wood floor), indoor pool hall, Chinese tea room, cell culture pod, and seed embryo — indoor and tea room are realistic PBR models, the rest are procedural environments. Your pick is saved and restored on the next launch |
| **Multi-view and replay** | Aim / top-down / far view, the far view supports orbit and zoom; every match can be replayed with a free camera |
| **Delta auto-update** | The APK pulls a SHA-1 delta on launch, typically 1–2 MB, applied on the next start; can be disabled in settings |

---

## Credits & Acknowledgements

| Project | [tailuge/billiards](https://github.com/tailuge/billiards) |
|---|---|
| Author | tailuge |
| License | GNU General Public License v3.0 |
| Baseline Version | 0.3.1 |

The **physics engine, rendering pipeline, rule adjudication, and local AI opponent** of this project all come from the original project above.
The realistic ball collision, spin, cushion rebound, and friction models are the original author's work. Thanks to tailuge and all contributors.

The full open-source notice, modification list, and third-party component list can be found in [`开源声明.md`](开源声明.md).

---

## Major Changes

**Chinese Localization** — Menus, gameplay instructions, settings, operation guide, shot buttons, scoreboard, foul reasons,
win/loss results, and snooker ball names are all localized; added a centralized text module `src/utils/i18n.ts`.

**Removed Networking** — Removed the WebSocket multiplayer lobby and message relay (including the `@tailuge/messaging` dependency),
score uploads, telemetry, crash reporting, Google Fonts external links, share links, position export, and the online analysis panel.
From v1.3.65, **LAN multiplayer** was re-added, limited to the same local network / direct connection with no external traffic.

**Mobile Adaptation** — Added a six-tier LOD graphics system (render resolution / anti-aliasing / ball geometry precision),
automatic device performance detection, notched-screen safe-area adaptation, landscape layout optimization, and vibration feedback on pots and collisions.

**New Features** — Chinese main menu, built-in operation guide page, built-in game settings panel (synced in real time between menu and in-game),
an in-app open-source license & credits page, LAN multiplayer, and match replay.

**Android Wrapper** — Native Android WebView shell that declares exactly one `INTERNET` permission (LAN play: listens on a TCP port in-process and connects to the opponent's phone purely locally, never contacting any external server).

**Recent versions (v1.9 – v1.21)**

- **Real 12-ft snooker table restored (v1.22.0)**: Imported `snooker_table_12ft.glb` (MIT) from the pool-room asset pack — dark green cloth, dark walnut frame and six leather pockets — replacing the temporary generic green table; the home entry is no longer in maintenance. The play area now follows WPBSA dimensions (3569×1778 mm) with real Ø52.5mm balls; racking, pockets, collisions and rolling physics all scale with the new ball radius, and the camera is widened for the longer table. All other game modes keep their original physics.
- **Language switch restored, first break selectable (v1.21.3)**: the Interface Language option is back in both the home settings and the in-game settings, applies instantly and is remembered. The sound toggle is removed from both places — audio is always on and volume follows the system. A new "First break" setting under Break order lets you choose whether you or the CPU breaks in the opening frame of a new match; when the CPU breaks, the game watches automatically and the CPU places and strikes right away, while later frames still follow winner/alternate breaks. Settings labels got their missing English strings, and the in-game gear now opens the Settings tab directly.
- **Minimal scene is now the default (v1.21.2)**: a fresh install or cleared save starts in the Minimal room (beige walls, wood floor) instead of the indoor pool hall. Scene picks are written to the local save and restored on the next launch; retired or invalid scene ids in old saves fall back to Minimal automatically, with no need to clear data. The GitHub README now shows all five scenes and the cue-skin screen, and gameplay shots were retaken in the Minimal scene.
- **Snow scene removed (v1.21.1)**: the snow mountain was the only procedural outdoor terrain scene in the project. Its terrain generator, sky dome, dedicated tone mapping and ball-shadow branch are all gone, cutting the scene list from six to five. The default scene and the save-file fallback became "indoor" at that point (changed to Minimal in v1.21.2), and old saves that picked snow migrate automatically. Main bundle drops from 673 KB to 653 KB.
- **Beach leftovers removed (v1.21.0)**: the scene picker lost the beach long ago, but the cue-texture factory and the home-screen scene palette each carried their own embedded copy of the old scene list, still holding a beach entry. Both are cleaned up, so no beach entry or colour remains anywhere in code or build output.
- **Physics calibration (v1.20.14)**: a full audit of power, hit-point and jump shots. Fixes a jump shot that lost gravity and flew straight up after hitting a ball, landing friction that ignored spin, spin amplified 10x at steep cue elevation, and an occasional deadlock when two balls rested exactly tangent. Cloth rolling resistance is corrected from 1/3 of the real value (1 m/s now rolls 1.76 m instead of 5.12 m). AI scratch rate drops from 3.3% to 1.1%.
- **Spurious topspin fix (v1.20.13)**: aiming near a cushion made the ray test think the cue would pass through the table, pushing a centred hit point up into strong topspin so the cue ball rolled forward. Cushions no longer count as obstacles, and neither centre nor draw hits get flipped into topspin.
- **Portrait start-button fix (v1.20.12)**: on a portrait phone the replay button stretched across the whole dock and pushed "Start Game" off-screen; the replay button is now a compact icon and Start Game fills the remaining width. The fix only applies in portrait, leaving landscape untouched.
- **Beach scene removed (v1.20.11)**: the beach environment is fully removed, cutting the scene list from seven to six; the procedural terrain, texture factory and preview image are cleaned up as well, and the frontend bundle shrinks from 687 KB to 656 KB. Saves still pointing at the beach fall back to the snowy mountain.
- **Minimal-room floor (v1.20.10)**: the plank grain is rotated 90° to run parallel to the table's long edge,
  and the texture period drops from 1.2 m to 0.9 m. Individual boards are now about 0.63 m long and 0.16 m wide,
  with visible staggered end joints in the default view.
- **Snooker entry temporarily closed (v1.20.8)**: the table model is being rebuilt, so the home card
  is greyed out and marked "maintenance" and cannot be selected. Existing saves fall back to eight ball,
  and a direct `?ruletype=snooker` link shows a notice and returns to the menu. Once the new model is
  imported, remove `LOCKED_RULES` in `menu-cn.js` and the `is-locked` class on the card to restore it.
- **Snooker table (v1.20.7)**: the model is now fitted to the physical play area — cushion inner
  edges measure 3.380×1.651 m, matching the collision bounds to the millimetre (the model used to be
  3.57×1.84 m, so balls bounced early and pockets sat off-centre). Baulk line, D zone and the six
  colour spots are drawn on the cloth using the rack coordinates. Tapping "Rules" on a mode card now
  also selects that mode, and a touch fallback keeps a slightly shaky tap from being lost.
- **AI overhaul (v1.19 – v1.20)**: all three tiers rewritten. The professional tier gained combination shots,
  one-cushion banks and cluster breakouts, with its offense threshold calibrated against measured pot rates (0.72 → 0.65).
  Steady and Aggressive moved to a shared shot planner with a first-contact self-check. Over 80 racked 8-ball games:
  Steady went from 25.3 to 21.0 shots per rack and 14.0% → 5.8% foul rate; Aggressive from 20.8 to 15.7 shots and 13.4% → 3.6%.
- **Ball-return tray (v1.20.4 – v1.20.6)**: potted balls no longer scatter into the tray corners or overlap
  two-to-a-spot. Slots now fill from the lowest point of the tray: the first row hugs the low wall and spreads
  outward from the centre (up to five balls), and only then does the stack grow upward 5 → 4 → 3 → 2 → 1.
  A single ball rests at the lowest point, the earliest ball is always at the bottom, and the k-th ball's slot
  depends only on k, so the whole pile never reshuffles. The usable tray area was re-measured from the model,
  and replay snapshots use the same layout.
- **Replay and home screen (v1.20.3)**: the replay control strip lost its full dark background; only the seek bar
  and separate pause / speed / top-view buttons remain. The default replay camera moved from 128R to 165R so the
  whole table and both ball-return rails fit on screen, and it resets on every entry. The home screen now puts
  8-ball first and selects it by default, while still remembering the last mode you picked.
- **Settings cleanup (v1.20.1 – v1.20.2)**: removed the leftover volume slider from the in-game Sound section
  (v1.18.2 only removed the home-screen one); volume now follows the system keys. The in-game help page and its
  assets carry a build stamp so a stale browser cache can no longer serve the old panel.
- **Break order (v1.20.0)**: new "winner breaks / alternate breaks" setting, shared by the home screen and the in-game panel;
  the AI can now genuinely break. Fixed the AI scratching on the break (the shot is pre-validated on a cloned table at
  worst-case power and ±angle error, keeping only plans where the cue ball stays up and rests at least 6 ball radii from a pocket)
  and fixed 9-ball breaks failing to spread the rack (the legal target set holds only the 1-ball, so cluster detection saw "no rack"
  and degraded to a soft safety shot).
- **Rules (v1.19.0)**: pocketing the black 8 on the break in Chinese 8-ball now respots it on the foot spot and keeps the breaker at the table.
- **Performance and feel (v1.18.x)**: frame-rate cap (30/60/90/120/unlimited); shadows update on demand instead of every frame;
  adjustable opacity for the cue-ball popup so it stops covering the table.
- **Appearance (v1.9 – v1.18)**: 20+ cue themes; the 3D scene list was consolidated to five in v1.20 – v1.21
  (minimal, indoor, tea room, cell pod, seed embryo; beach and snow are retired); three UI themes covering every secondary page and the in-game HUD.
- **Distribution (since v1.15.0)**: delta auto-update, downloading only changed files (usually 1–2 MB) with no reinstall
  while the native shell version is unchanged; the toggle lives in settings.

---

## Privacy

This app does not send any data to external servers and collects no information:

- The `INTERNET` permission is used for **LAN multiplayer** and the **optional content update**: LAN play listens on a TCP port
  in-process and connects to the opponent's phone purely locally; the update only fetches delta files from this project's release
  site and carries no device information. With the update toggle off, no connection is established
- No storage, location, phone, camera, or any other permissions are declared
- All resources (three.js, models, sounds) are packaged inside the APK with zero external links at runtime
- No account, no telemetry, no ad SDK

Single-player involves no network traffic at all and works even with airplane mode enabled (LAN play requires both phones on the same Wi-Fi / local network).

---

## Directory Structure

```
billiards-cn/          Game engine
  src/                 TypeScript source
    controller/rules/  Rule implementations (8-ball / 9-ball / snooker / 3-cushion)
    network/bot/       Local AI (strategy, shot planning, combos, banks, breakouts)
  dist/                Build output (open menu.html in a browser to try it)
  docs/                Release notes and release log
  webpack.config.js    Bundling configuration

billiards-apk/         Android wrapper
  AndroidManifest.xml  App manifest (INTERNET only, for LAN play)
  src/                 MainActivity.java
  res/                 Icons and string resources
  build-apk.sh         One-click build script

docs/                  Installation guide, release notes, screenshots
开源声明.md             GPL-3.0 derivative notice and third-party component list
```

---

## Building

### Frontend

```bash
cd billiards-cn
yarn install
node_modules/.bin/tsc --noEmit      # type check
node_modules/.bin/webpack           # bundle to dist/
```

The output is `index.js`, `three_core.js`, `three_module.js`, `three_examples.js` under `dist/`.
Open `dist/menu.html` directly in a browser to try it — no server required.

### Android APK

No Gradle dependency; uses the low-level Android SDK toolchain. Requires `platforms/android-34`, `build-tools/34.0.0`, and JDK:

```bash
export ANDROID_SDK=/path/to/android-sdk
cd billiards-apk
./build-apk.sh
```

The script runs `aapt2 compile` → `aapt2 link` → `javac` → `d8` → `zipalign` → `apksigner` in sequence,
then automatically verifies the signature and prints the permission list (should be `INTERNET` only, or empty). If no `release.keystore` exists in the directory, the script auto-generates a self-signed debug key.

> **Build Pitfall**: `aapt2 link` must explicitly pass `--min-sdk-version 21 --target-sdk-version 34`.
> Otherwise aapt2 silently appends `WRITE_EXTERNAL_STORAGE`, `READ_PHONE_STATE`,
> and `READ_EXTERNAL_STORAGE` under legacy compatibility rules, breaking the minimal-permission promise.

---

## License

This project is released under the **GNU General Public License v3.0**, consistent with the original project.
The full license text is in [`LICENSE`](LICENSE), or visit <https://www.gnu.org/licenses/gpl-3.0.html>.

You are free to run, study, modify, and redistribute this project, provided that redistribution follows the same GPL-3.0 terms
and provides the corresponding complete source code.

This program is provided without any warranty; use it at your own risk.
