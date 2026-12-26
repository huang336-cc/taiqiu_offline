<p align="center">
  <img src="billiards-cn/dist/assets/icon-512.png" alt="Ultraman Billiards" width="140" />
</p>

# Ultraman Billiards · Chinese Offline Edition

<p align="center"><a href="README.md"><b>中文</b></a> | <b>English</b></p>

[![License: GPL v3](https://img.shields.io/badge/License-GPLv3-blue.svg)](https://www.gnu.org/licenses/gpl-3.0)
[![Platform](https://img.shields.io/badge/platform-Android%205.0%2B-brightgreen.svg)](#download)
[![Permissions](https://img.shields.io/badge/Permissions-INTERNET%20%2B%20APK%20install%20update-brightgreen.svg)](#privacy)
[![Version](https://img.shields.io/badge/version-v2.10.0-blue.svg)](../../releases/latest)

A fully Chinese, ad-free Android billiards game. Built on a realistic three.js physics engine with a built-in local AI opponent; single-player is fully offline. Optional **LAN multiplayer** (same Wi-Fi, direct connection) is available, requesting only `INTERNET` and `REQUEST_INSTALL_PACKAGES` (installing APK updates; granted at install time, not a runtime permission). It also includes a **match replay mode**: per-shot clip list, pot-point snapping on the timeline, and replay import/export. Single-player makes no network requests at all — the only outbound access is the optional delta-update check (RSA-signed, SHA-256-verified), which can be switched off in settings. Settings expands the current version inline and links to the [full online changelog](https://a7b9dc0cd0da80587.app.workbuddy.host/changelog.html?sharecode=I67DJCFW6E).

- Current version: **v2.10.0** (2026-12-26 20:50:20)
- Game modes: 8-Ball (Chinese black 8), 9-Ball, Snooker, Free Training (place balls freely, no opponent, no scoring), Practice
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
  <img src="docs/screenshots/freetraining.jpg" alt="Free Training · Free Ball Placement" width="49%" />
  <img src="docs/screenshots/settings.jpg" alt="Settings · Break Order and Frame Cap" width="49%" />
</p>
<p align="center"><em>Free Training: place balls freely, add/remove balls, grid snapping and saved layouts; break order and frame-rate cap in settings</em></p>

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

### Match Replay Mode

<p align="center">
  <img src="docs/screenshots/replay-play.jpg" alt="Replay playback · per-shot clip list and timeline pot markers" width="49%" />
  <img src="docs/screenshots/replay-list.jpg" alt="View replays · saved recording list with import and export" width="49%" />
</p>
<p align="center"><em>Left: the replay page lists every shot by player / opponent, with blue pot markers on the timeline that snap when dragged near; right: “View Replays” on the home screen, with full-match import, export and delete</em></p>

> **Derivative Work Notice**
> This project is a **derivative work** of the open-source project [tailuge/billiards](https://github.com/tailuge/billiards),
> modified on **August 3, 2026**.
> The original project is copyrighted by tailuge and its contributors, and is licensed under the GNU GPL v3.0.
> This derivative work is likewise released under **GPL-3.0**.

---

## Download

**Online Play Page**: <https://a7b9dc0cd0da80587.app.workbuddy.host/?sharecode=I67DJCFW6E>

> The link carries an access token `?sharecode=I67DJCFW6E` — copy it **as a whole**, including the query string.

<p align="center">
  <img src="docs/screenshots/share-qr.png" alt="Online play page QR code" width="190" />
</p>
<p align="center"><em>Scan with a phone to open the online play page: play in the browser or download the latest APK; share this QR image directly with friends</em></p>

No installation needed — **play online** right in your browser, or download the latest APK from that page.

### Release assets

Every [Release](../../releases) ships two assets:

| Asset | Purpose |
|---|---|
| `billiards-cn-v2.5.4.apk` | Android installer, ~10.9 MB, Android 5.0+ |
| `release-v2.5.4.zip` | Full release bundle: APK + frontend source + build output + release notes, ~25.5 MB |

Installation instructions and FAQs can be found in [`docs/安装与使用说明.md`](docs/安装与使用说明.md).

---

## Features

| | |
|---|---|
| **Offline / LAN Play** | Offline single-player by default, optional LAN multiplayer; no account, no ads, no in-app purchases, no telemetry. The only outbound access is the optional content update (can be disabled), which carries no device information |
| **Minimal Permissions** | `AndroidManifest.xml` declares only `INTERNET` (LAN play plus optional content update) and `REQUEST_INSTALL_PACKAGES` (installing APK updates, granted at install time, not a runtime permission), and no storage/location/phone/camera permissions; verify yourself with `aapt2 dump badging` |
| **All Chinese** | Menus, gameplay, settings, foul prompts, and results text fully localized |
| **Realistic Physics** | Inherits the original project's ball collision, spin (English), cushion rebound, and friction models |
| **Five game modes** | 8-Ball (Chinese black 8), 9-Ball, Snooker, Free Training, and Practice, with foul and win conditions implemented to standard rules; Snooker uses a real 12-ft table with Ø52.5mm balls |
| **Free Training** | Solo ball-placement practice: place balls anywhere, add/remove any ball, grid & cushion snapping, three grid-spacing levels, preset racks, multi-slot layout save/restore, reset and undo/redo; no opponent, no scoring, no foul or turn switching |
| **Three AI tiers** | Steady, Aggressive, Professional. The professional tier plays combination shots, one-cushion banks, and cluster breakouts; the lower tiers run a first-contact self-check to avoid fouls. Everything runs locally |
| **Selectable break order** | "Winner breaks" (default) or "Alternate breaks", effective in 8-Ball and 9-Ball; snooker always starts with the player. The AI breaks automatically when it is its turn |
| **Adjustable quality** | Six-tier LOD system plus a frame-rate cap (30 / 60 / 90 / 120 / unlimited), with automatic device detection so low-end phones stay smooth |
| **Five UI themes** | Ivory (light, brass), Mist (light, stone green), Felt green (dark green, gold), Abyss (deep blue, steel cyan) and Neon night (violet-black, electric violet), switched instantly, applied globally and remembered, from the home screen to the in-game HUD |
| **20+ cue themes** | Dragon Slayer, Azure Dragon, Fire Qilin, Ultraman, Ink Cloud Dragon, Star Core, Green Bamboo (sculpted nodes) and more, plus an "auto match the table" option |
| **Five 3D scenes** | Minimal (default, beige walls and wood floor), indoor pool hall, Chinese tea room, cell culture pod, and seed embryo — indoor and tea room are realistic PBR models, the rest are procedural environments. Your pick is saved and restored on the next launch |
| **Multi-view and replay** | Aim / top-down / far view, the far view supports orbit and zoom; the **replay mode** lists every shot by player/opponent, pauses ~0.3 s on the shot’s first frame before playing a clip until the balls stop, snaps to pot points on the timeline, supports bookmarking clips (kept while multi-selecting) and direct list scrolling, exports multi-selected shots as JSON for analysis, imports/exports full match recordings, and offers a mini rail for quick navigation; saved replays take a 12-character inline note on the right of the score (tap to edit, stored locally) |
| **Cue-ball panel & broadcast bar swipe** | The cue-ball panel is a single compact narrow panel docked to the far left: drag the 86px ball disc to set the hit point, adjust elevation in a same-width slim strip showing only the cue tip, and reset from the icon inside the title row; the whole broadcast score bar (including the time capsule) swipes left/right, split down the middle to scroll either player’s pocketed balls |
| **Delta auto-update** | The APK pulls an RSA-signed, SHA-256-verified SHA-1 delta on launch (the APK itself is SHA-256 checked), typically 1–2 MB, applied on the next start; can be disabled in settings. If the render process is reclaimed or crashes, the app rebuilds the page and keeps the current OTA content; only repeated failures in a row fall back to the built-in version |

---

## How to Play

The in-game "Settings → How to Play" mirrors this section, so you can check it any time.

### 1. Touch gestures

| Gesture | Action |
|---|---|
| **Drag left/right** | Rotate the aim direction |
| **Drag up/down** | Raise / lower the camera |
| **Pinch** | Zoom in Far / Top-down view |
| **Drag / pinch on replay** | Freely orbit and zoom the replay camera |

### 2. Bottom bar (5 sections, left to right)

| Button | Action |
|---|---|
| **Shoot / Place ball** | Leftmost ball button with a countdown sweep; tap to shoot. When placing, it reads "Place ball" — tap or drag the cue ball to a legal spot, then tap again to aim |
| **Contact point** | Cue-ball icon; opens the contact-point panel: tap or drag on the disc — top = follow, bottom = draw, left/right = side spin |
| **Camera** | Camera icon; tap to cycle Aim → Top-down → Far, with the current view shown as a small label |
| **Power bar** | Percentage + black 8-ball slider; drag to set shot power, shown live and kept for the next shot |
| **Fine aim bar** | Floating slider at the bottom; drag left/right for very fine aim correction. Centred = this shot's initial direction, auto-recentres on release; keep dragging to fine-tune continuously |

### 3. Top-right buttons

| Button | Action |
|---|---|
| **Settings** (gear) | Opens settings and this help page — theme, graphics, frame-rate cap, break order, aim lines and more; **Changelog** in settings expands the current version inline and links to the [full online changelog](https://a7b9dc0cd0da80587.app.workbuddy.host/changelog.html?sharecode=I67DJCFW6E) |
| **Full-table view** (frame) | Tap to enter / exit the full-table view — see the whole table and its legs |
| **Far-distance slider** | Long-press "Full-table view" ~0.4s for a vertical slider — drag up to move out, down to move in. It adjusts top-view height in Top-down and far distance otherwise. Keep holding and keep sliding to adjust continuously. **To close: while open, tap the button again or tap anywhere blank on screen** |

### 4. Contact-point panel (cue-ball popup)

| Button | Action |
|---|---|
| **Cue-ball disc** | Tap or drag the dot to set the contact point — top = follow, bottom = draw, left/right = side spin; the cue-ball route shows live on the table as you drag |
| **Reset side spin** (⟲) | Zeroes left/right side spin in one tap, returning the contact point to the centre line |
| **Cue elevation** | Drag the cue on the panel's right side to raise its butt angle — for jump and curve shots |

### 5. Match info bar

| Item | Action |
|---|---|
| **Scoreboard** | The two cards at the top show each player's frame score, remaining balls and series progress — the running total any time |
| **Timer** | Clock icon on the scoreboard; time elapsed this frame |
| **Concede frame** | Available from the menu; confirm to lose the current frame |

### 6. Post-game · replay controls

| Button | Action |
|---|---|
| **Replay timeline** | Drag to any moment of the shot; the bright dot marks the "just before pot" snap point — slide near it to snap and find the potting instant |
| **Pause / Resume** | Tap to freeze the current frame, tap again to resume; scrubbing while paused will not auto-resume |
| **Speed** (1x) | Cycles playback speed between 0.5x / 1x / 2x / 4x |
| **Top view** | One tap returns the replay camera to the top-down view |
| **Exit replay** | Ends replay and returns to results / menu |

### 7. Free Training · top toolbar (11 buttons)

| Button | Action |
|---|---|
| **Place / Shoot** | Toggles between free ball placement and shooting; in placement mode drag any ball with one finger |
| **Add / Remove ball** | Adds a ball or removes the selected one |
| **Clear** | Removes all object balls, keeping only the cue ball |
| **Undo / Redo** | Undoes the last placement step, or redoes an undone one |
| **Save / Restore** | Saves the current rack to a multi-slot preset (nameable and deletable), or restores one |
| **Presets** | Applies a built-in rack in one tap |
| **Reset** | Restores the rack to its state on entering Free Training |
| **Settings** | Placement-aids panel: grid lines, cushion snap, grid snap and spacing (half / 1 / 2 balls); saved automatically |

### 8. Settings panel

| Button | Action |
|---|---|
| **Cue extension line** | Shows the cue's extension line while aiming |
| **Pot prediction line** | Solid = cue centre → object-ball contact point, dashed = contact point → pocket; auto-clips at balls or rails, hides the instant you strike |
| **Aim line length** | How far the line extends when no pocket is directly aimed at; drag fully left to also turn it off |
| **Keep three views** | When off, the camera button cycles directly between Aim / Top-down / Far without auto zooming out to show the whole table |
| **Panel opacity** | Opacity of the whole shot-control panel; lower it to fade the panel so it does not cover the table |
| **Next frame break** | Winner / Alternate breaks for 8-Ball and 9-Ball; Snooker always has you break first |
| **Frame rate limit** | Capped at 60 fps by default — steadier and cooler on high-refresh screens; render resolution adapts to measured frame time |

### 9. Menu popup — common actions

| Button | Action |
|---|---|
| **Close** | Closes this Settings & Help popup and returns to the match |
| **Back to main menu** | Ends the current match and returns home |
| **Play again** | Restarts a frame with the same rules and settings |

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

**Android Wrapper** — Native Android WebView shell that declares only `INTERNET` (LAN play and optional content update) and `REQUEST_INSTALL_PACKAGES` (in-app installation of a newer APK). LAN play listens on a TCP port in-process and connects to the opponent's phone purely locally, never contacting any external server.

**Cue-ball panel, broadcast-bar swipe & quality/security hardening (v2.2.0 – v2.7.0)**

- **Giant-file split, middle-pocket rebound & Pro AI fixes (v2.7.0)**: split eight thousand-line files (`cuetexturefactory`, `tableskinfactory`, `sceneenvironment`, `poolassets`, `view`, `camera` and two 4,000+ line stylesheets) into responsibility modules while keeping the original entry paths, export surface and behaviour unchanged; fixed the physics bug where a rail-hugging ball rolling across a middle pocket was bounced back by the "jaw reflection"; fixed Pro AI decisions where position planning switched to a shot above the attack difficulty threshold, corner pockets were wrongly penalised for a rail-tight ghost, and empty candidate arrays were treated as success, skipping kick-defence plans. Added 3 middle-pocket regression tests (10 suites, 49/49).
- **Eight-ball Pro AI endgame fix & self-contained release pipeline (v2.5.4)**: when the opponent has cleared their group, the Pro AI no longer plays pointless safety/touch shots and instead attacks; when no direct pot exists, a new promotion shot uses a cloned-table physics check to nudge an own ball toward the nearest pocket. Three real endgame positions from user replay are now a harness regression probe. The release, changelog and GitHub skills plus all check gates ship inside `.codebuddy/skills/` so any agent can publish straight after cloning; see `PUBLISHING.md`.
- **Full-bleed home screen & paused replay clip seek (v2.5.3)**: the main menu may now extend into the display cutout on short edges, removing the black bands on landscape screens while the brand and theme buttons avoid the notch via safe-area insets; in-game layout keeps its original cutout avoidance so the notch never covers the table or HUD. In replay, clicking a clip while paused only seeks to that shot's first frame and stays paused; clicking while playing still plays the clip after a short pause. This release includes a native shell fix, so `minShell` is raised to v2.5.3 and a new APK must be installed in-app.
- **Home-page animation synced with opponent (v2.5.2)**: switching opponents now immediately replays the staggered ball-entry animation on the home-page table preview and updates the opponent label in the dock; only the animation restarts (the SVG is not rebuilt), so the earlier switching lag does not return. A real-browser startup smoke gate was also added to the release pipeline to catch `[boot]` failures and blank screens.
- **Fixed startup rendering failure (v2.5.1)**: moved the `bootLod` declaration before the `initialise()` call to eliminate the temporal-dead-zone error that aborted startup; browser verification confirms the table and balls render normally with zero console errors.

- **Rendering & physics optimisation (v2.5.0)**: a sub-step remainder accumulator removes frame-rate drift between 60/90/144 Hz displays; low quality levels turn off MSAA with restored dynamic resolution, while anisotropy and shadows follow the selected level and apply immediately when changed in the overlay; camera interpolation, particle activity and scene readiness now gate idle rendering so the renderer stops when the view is static.

- **Removed obsolete chat description (v2.4.11)**: deleted the retired LAN chat entry from the in-game help, main-menu guide and bilingual strings so help text matches actual features.

- **Faster full online changelog (v2.4.10)**: the 666 KB inline archive is split into a 3.7 KB shell plus a separate data file; virtual scrolling mounts only nearby groups (DOM 8,342 → 65 nodes), with native `content-visibility`, collapsed summaries, keyword search and version filters. The full history since v1.0.4 remains intact.

- **Full changelog moved online (v2.4.9)**: in-app changelog now expands inline with the current version only (685 KB → 512 B), with no extra page or dialog; the full history since v1.0.4 lives in the [full online changelog](https://a7b9dc0cd0da80587.app.workbuddy.host/changelog.html?sharecode=I67DJCFW6E), reachable via a button in the expanded area that opens the system browser.

- **Smooth in-app changelog scrolling (v2.4.8)**: the complete 450-group changelog now uses virtual scrolling (only 5–21 groups near the viewport are mounted), with dynamic height calibration and viewport anchoring so the scrollbar reaches v1.0.4 smoothly without jumps; five malformed tags in the archive were cleaned up to remove deep nesting. No version was removed.

- **P2 fixes & full in-app changelog restored (v2.4.7)**: undoes the v2.4.6 changelog slimming and restores the full history with no future truncation; clears all TypeScript errors; synchronises JS/CSS cache-buster parameters across web pages with the release version and aligns `package.json`; adds a 16-case jest regression suite and ESLint flat config (`npm run lint`, `npm test`, `npm run harness` all pass); removes obsolete probes, an unused dependency and crash dumps, and corrects the permission and signing-key docs.

- **Asset compression & OTA signing hardening (v2.4.6)**: scene GLBs are Meshopt-compressed (25.6 MB → 11.8 MB) and `three.standalone.js` is terser-minified (2.0 MB → 0.71 MB); v2.4.6 temporarily trimmed the in-app changelog to the latest 20 versions (675 KB → 12 KB), which v2.4.7 reverted by restoring the full history; the build chain switches to the official complete Android 34 platform (removing renderstub and binary manifest patching), uses a fixed release key with monotonic versionCode, and OTA manifests now carry RSA signatures plus SHA-256 verification.
- **Stability & security hardening (v2.4.5)**: the physics loop clamps each frame to 0.1 s and resets its clock on app visibility changes, so returning from a locked screen no longer replays hundreds of thousands of physics sub-steps in one frame; LAN chat now applies tag + attribute whitelists, stripping event handlers and other unsafe attributes and allowing only http(s) links to block script injection; the Android shell turns off file-URL cross-origin access and mixed content, and completes the WebView lifecycle (pause in background, resume in foreground, clean destroy).
- **OTA resilience (v2.4.4)**: when the render process is reclaimed or crashes, the app no longer wipes all downloaded OTA content but rebuilds the page and keeps the current version; only a second exit within 60 seconds on the same version falls back to the built-in version and skips it.

- **Compact cue-ball panel redesign (v2.4.1 – v2.4.3)**: removed the high / mid / low shortcut buttons so the hit point is dragged directly on the ball disc; the disc shrinks to 86px, elevation becomes a same-width slim strip showing only the cue tip, and the reset icon moves into the title row — a ~106×200 single narrow panel docked to the far left edge of the screen (respecting the notch safe area), no longer covering the table.
- **Whole-bar swipe & replay notes (v2.4.0)**: the broadcast score bar’s swipe area expands to the entire bar and splits down the middle (left half scrolls the player’s pocketed balls, right half the opponent’s; the time capsule below also drags and taps); selecting “Broadcast bar” in settings shows a theme-coloured hint; saved replays gain a tap-to-edit note right of the score (12 chars max, ellipsised without crossing the export button, themed and stored locally); tapping a replay clip pauses ~0.3 s before playback.
- **Aim line & spin fixes (v2.3.8 – v2.3.9)**: the middle-pocket prediction dash now reaches the middle pocket mouth circle (sliding smoothly with the angle, no snapping), restoring fine-adjust feel; `avoidCueTouchingOtherBall` no longer shrinks `aim.offset`, so top spin is not ground down to centre.
- **Pro AI & LAN multiplayer fixes (v2.2.0 – v2.3.5)**: a corner pocket mouth direction (`cornerAimDirection`) stops pro-tier corner pots from clipping the knuckle and bouncing out; defensive shots aim thicker to avoid extreme thin hits, `touchDefense` hits the ball centre and caps defensive power; 8-Ball LAN matches fix four issues — no ball-in-hand after a foul, inverted win/loss, stale colours after “continue match”, and a stuck reconnect dialog — with redesigned themed dialogs.

**Replay export, cue customization & ball-drop animation (v2.1.7 – v2.1.12)**

- **Replay list rail sized to clip count (v2.1.12)**: the thumb length is computed live from the visible/total clip ratio (more clips = shorter thumb), drag distance uses the actual track minus thumb length, and the long-press enlarged state scales accordingly.
- **Fixed slots in the ball tray (v2.1.11)**: the slot table is now a fixed triangle independent of the ball count, and each ball binds its own slot index on registration; a newly potted ball slides from the mouth into an empty slot while settled balls never shift or re-centre, keeping the gravity piling order on the sloped tray.
- **Single continuous drop into the pocket (v2.1.10)**: as soon as a ball enters `Falling` it is taken over by the return proxy ball, with live play and replays sharing the same hand-off; this removes the "drop halfway, vanish, drop again from the pocket" double fall and fixes accumulated delay when several balls pot in a row.
- **Full character artwork on the cue shaft (v2.1.9)**: Minions and Peppa Pig now wrap complete character art around the shaft, repeated front/back and along the axis with seamless edges; the butt cap drops the jarring eyes and snout in favour of a goggle medallion / heart medallion.
- **3D themed cue details (v2.1.8)**: piloting true-geometry pieces on the Minions cue (goggle bands, overall buttons), mounted consistently in-game and in the home 3D preview and cleaned up when switching themes.
- **Richer replay exports (v2.1.7)**: fixed phantom pots in exports, switched coordinates to metres and added table / ball-radius metadata; each shot now includes aim prediction and first contact, 30 Hz trajectory samples, shot/collision/cushion/pot event details, foul reasons and match context, with full-match export upgraded to schema 2.

**Replay, AI & OTA fixes (v2.1.1 – v2.1.6)**

- **OTA update failures thoroughly fixed (v2.1.6)**: for the recurring "size header mismatch" error, the updater now re-fetches the latest manifest on every attempt and rebuilds the delta plan from real files on disk; when a download hits a size/hash mismatch or HTTP 404/5xx, it waits and retries (up to 5 times), so it follows a release in progress and recovers automatically. All update requests disable caching (`no-cache/no-store`, connection cache off), and the version pointer now advances correctly when content matches but the version changed. The fix lives in the native shell, and `minShell` is raised to 2.1.6 — older builds prompt for a one-time APK reinstall, after which content updates are fully automatic again.
- **Oversized replays no longer fail to open (v2.1.5)**: stale accumulated `bcr:` sessionStorage keys are cleared before opening a replay; if it still exceeds quota, the data is staged in a fixed IndexedDB handoff record and read back asynchronously on the replay page, so it survives a refresh; the replay list filters out the handoff record. The in-game "View replay" uses the same fallback path.
- **Turn-number contrast in the broadcast bar (v2.1.5)**: the active player's score number grows to 27px with the theme accent and glow, while the opponent's shrinks to 18px at 58% opacity; the short-landscape tier uses 23px / 16px, with fixed line height and reserved width so the bar never jumps when the turn changes.
- **Direct list scrolling and themed replay dialog (v2.1.4)**: list items explicitly allow vertical scrolling instead of relying on the right-side rail; entering multi-select by long-pressing after selecting a clip clears the old selection; the side-rail scoreboard moves to the top-left beside the list without covering the table; the import icon changes from download to upload; the "View Replays" dialog is redesigned with distinct shapes and button hierarchy for all five themes.
- **Replay list positioning and scoreboard fixes (v2.1.3)**: fixed the dashed line appearing in the middle of the screen under the side-rail scoreboard layout; the replay playlist now positions itself from the actual score card / side rail and no longer overlaps, and shows correctly with the rail layout; turn-number highlights in the broadcast bar follow the active theme colour, with stronger score-number size contrast.
- **Global clip bookmarks in replays (v2.1.2)**: shots in the left playlist can be bookmarked with a lightweight badge, remembered globally, preserved when entering multi-select, and a "Clear marks" button is added to the selection bar; the selection bar is compacted to cover less of the list.
- **Pro AI stops nudging near-pocket balls (v2.1.1)**: balls near a pocket now aim at the true pocket centre (the inset aim point caused large direction errors), the difficulty cap on fallback candidates is no longer overridden by physics filtering, and stall detection switched from grid quantisation to a ball-displacement threshold (1.5 ball radii). Over 30 fixed-seed racks, pot rate went 82.9% → 84.0%, average shots 11.77 → 11.53, and scratch rate 3.1% → 2.3%.

**Replay, themes & settings polish (v2.0.33 – v2.1.0)**

- **Mini rail in the replay clip list (v2.1.0)**: a slim rail sits on the right edge of the replay playlist, nearly invisible by default; long-press or drag enlarges it and shows a "Shot N" tag, collapsing on release, and it syncs both ways with list scrolling. Duplicate native scrollbar on the settings screen is hidden, leaving only the quick group rail.
- **Redesigned replay modal + themed motion (v2.0.37)**: the replay list is now a card-style dialog with icon header, live count subtitle, pill import button and round close button; each of the five themes has its own entrance animation; importing temporarily switches the Android shell to portrait and restores landscape afterwards.
- **Replay clip playlist & exports (v2.0.35 – v2.0.36)**: the left panel lists every shot by player/opponent, plays a shot until balls stop, supports long-press multi-select JSON export for AI shot analysis, full-match export and import; the Android shell gains file chooser support and a native save bridge writing to the system Downloads folder.
- **High-spin break, left-aligned scoreboard, sliding ball strip (v2.0.33 – v2.0.34)**: AI breaks use full-power high spin to spread the rack; the broadcast-bar scoreboard hugs the left edge; the active-turn highlight stays while overflowing potted-ball icons slide in a single row with a half-ball peek.
- **Progress bar snapping (v2.0.36)**: pot markers shrink to 7px and snap within 8px while scrubbing.

**Physics / AI / replay polish (v2.0.12 – v2.0.18)**

- **No flash-back when leaving replay (v2.0.18)**: page-navigation exits now freeze the last replay frame until returning home, with no flicker of the table/bottom bar/reset timer; same-page flows unchanged.
- **Replay clock follows progress + durations in list (v2.0.17)**: the scoreboard clock now maps to playback progress and updates while scrubbing, restoring wall-clock on exit; old recordings derive duration from per-shot times, so every entry shows "duration mm:ss".
- **Breaks you can play right after (v2.0.16)**: break evaluation now scores "playable balls" and prefers racks with an immediate attack; A/B over 40 games cut break-then-defend from 10 to 5 and scratch rate 2.5% to 0%.
- **Fewer pro-AI fouls (v2.0.15)**: no-candidate situations add a center-hit fallback after ghost attempts fail; fouls over 3 seeds × 60 games dropped 2.2% to 1.57% (-29%).
- **Cushion-ball physics fix (v2.0.14)**: a straight shot into a cushion ball now rebounds the cue ball properly instead of both balls freezing; cut-shot behavior unchanged.
- **Leaner scoreboard + cushion breakup + replay buffer (v2.0.13)**: classic scoreboard compressed to a flat block; pro AI detects stalls and nudges cushion balls tangentially; replay clock freezes at recording length with a longer pre-break buffer.
- **How-to icons corrected (v2.0.12)**: SVG icons only for the 7 buttons that really have them in the HUD; the other 36 entries are plain text.

**Free Training release line (v2.0.0 – v2.0.8)**

- **How-to-play fully rewritten (v2.0.8)**: the in-game "How to Play" and this bilingual README now document every button; all README screenshots are refreshed to the current build (including Free Training replacing the old Duya image).
- **Far-camera slider always vertical (v2.0.7)**: the distance slider opened by long-pressing the far-view button is now vertical in every view — top, far and aim (drag up to zoom out, down to zoom in); the controlled value still follows the view (top view adjusts camera height, others adjust far distance).
- **Removed the "Good Luck" splash (v2.0.5)**: all solo modes now start cleanly without the opening banner; the bot match "You break" notice is kept.
- **Ball-setup popup no longer covers the bottom bar (v2.0.4)**: the panel now sizes to its content and the three grid-spacing options sit in one row, so nothing is cut off on short screens.
- **Home table preview & greyed-out opponents (v2.0.3)**: selecting Free Training shows only the cue ball on the home table; difficulty and LAN buttons stay visible but are disabled.
- **Free Training polish (v2.0.1 – v2.0.2)**: toolbar compressed to one row with collapsible settings; opponent selection disabled in the lobby, cue ball only by default, popup themed and kept clear of the bottom bar.
- **Free Training launched (v2.0.0)**: the former "Duya" mode becomes Free Training — fully free, no AI, no scoring; adds free ball placement, add/remove balls, preset racks, multi-slot layout saves, snapping/grid/reset and undo/redo. Opponent selection is fixed to solo in this mode.

**Recent versions (v1.9 – v1.23.41)**

- **Thoroughly blank input by default (v1.23.39)**: the \"Join a room\" input is now cleared every time the panel opens; saved addresses are no longer restored over the grey hint \"Opponent address, e.g. 192.168.1.8\". Typing is not interrupted.\n- **Fixed update-check HTTP 404 (v1.23.41)**: removed a stray temp test page from the OTA manifest that broke update checks; the manifest generator now excludes underscore-prefixed temp files.
- **Symmetric broadcast scoreboard (v1.23.40)**: the current-turn marker is now symmetric on both sides - the broadcast bar layout distinguishes the active player by highlighting the score number, and other layouts keep a marker on both sides instead of only one.\n- **Input back to blank by default (v1.23.38)**: removed the prefilled sample address in the \"Join a room\" input so the grey hint \"Opponent address, e.g. 192.168.1.8\" is visible again; the sample value in old saves is cleared while real addresses the user typed are kept.\n- **Animated waiting icon & input example (v1.23.37)**: the "Room created" dialog icon is now a spinning ring with a pulsing diamond to signal waiting for the opponent; the "Join a room" input is prefilled with the sample address `192.168.5.3823` again.
- **Fixed update failure & theme-synced version badge (v1.23.36)**: fixed the repeated "size header mismatch" update failure caused by the previous release changing home styles without refreshing the OTA manifest; the manifest now matches the live files, so delta updates work again. The version badge next to the home title now follows the current theme's accent colour and changes with the theme.
- **Version tag as an orange badge (v1.23.35)**: the current version now shows in an orange badge to the right of the "Ultraman Billiards" title on the home screen and syncs with every update. Frontend-only, applied silently without reinstalling.
- **Current version on the home screen (v1.23.34)**: a small version tag now sits at the bottom-right of the "Ultraman Billiards" title on the home screen and syncs with every update, so you can tell at a glance whether you are on the latest build. Frontend-only, applied silently without reinstalling.
- **Fixed repeated update failures (v1.23.33)**: fixed "update failed: size header mismatch" — a suspended update downloaded days later used the old file sizes, which no longer matched the newer files on the server, causing repeated failures and leaving the app stuck on an old version. It now re-checks the latest version right before downloading. This build fixes in-app logic, so **one APK reinstall is required**; later updates go back to silent delta updates.

- **LAN room creation waits on the home screen (v1.23.32)**: "Create room" no longer jumps into the match page. The home screen starts the server and shows a "Room created" dialog with the `IP:port`, one-tap copy included. Once the opponent joins, the host enters the match with the actual port; cancelling stops the server. Three obsolete copy/paste hints were removed.
- **Long-press far-view zoom slider (v1.23.31)**: a short tap on the top-right far-view button toggles the full-table view; a 0.4 s long press opens a distance slider, and sliding before lifting continuously zooms out/in (the default is the shortest distance). The "high break streak" badge no longer appears on the result screen.
- **Scoreboard layouts & theme deepening (v1.23.24 – v1.23.30)**: three scoreboard styles (horizontal board / live bar / side rail) switchable in home Settings; time chips use contrast colours across all five themes and sit centred on top; five low-priority Settings hints removed; the cue shadow no longer lingers after a turn ends, and smart power is set automatically at the start of your turn based on the table.
- **Five UI themes (v1.23.1)**: added **Mist** (cool light palette on stone green, no metallic accents) and **Abyss** (near-black blue with steel cyan, a restrained broadcast feel). The home screen now shows five theme dots, and Settings offers five options that wrap to two columns on narrow screens; Ivory, Felt green and Neon night keep their exact colours. The high / centre / low spin presets and the reset button in the cue-ball popup now follow the theme instead of hard-coded gold.
- **Duya added (v1.23.0)**: the fourth home card switches from 3-Cushion to **Duya**, a Chinese 9-ball mode with match scoring. 1–9 are racked in a diamond, you must hit the lowest ball first, and potting the 9 legally wins the rack. Scoring happens once per rack: Big Gold +10, Small Gold +7, normal win +4, each foul gives the opponent +1, and a third foul in the same rack gives +2 more and ends the rack. Saves with `lastRule=threecushion` migrate automatically; the carom rules and old replays are kept, so old links still open.
- **In-game language switch removed (v1.22.10)**: the gear → Settings page no longer lists Interface Language, so the first group is now Controls. The language is still read from the save, so players who picked English stay in English. The language entry in the home settings remains.
- **Cue-ball popup no longer covers the controls (v1.22.9)**: on short landscape screens the hit-point and cue-elevation cards now sit side by side, cutting the popup from 377 px to 190 px, and its bottom edge is pinned 10 px above the bottom bar — it scrolls internally instead of covering the rack / cue-ball / camera buttons. The same build strips the stray crown, chair-rail and skirting strips that used to float on the Minimal scene's walls.
- **Lower default power, three spin presets (v1.22.8)**: default power drops from 35% to 20% (the opening break stays at 65%), and the cue-ball popup gains one-tap high / centre / low hit points. Small draw-stun shots used to send the cue ball too far mostly because of the high default power and a hit point above centre.
- **In-game cue now matches the preview (v1.22.7)**: GLB cue UVs are normalised per cue (saw spans 0.38–1.62, butt 0.62–1.38, and the two run in opposite directions), so the in-game texture finally matches the 3D preview; the redundant wrap spool is hidden as well.
- **Cue textures and bamboo nodes (v1.22.4 – v1.22.6)**: Phoenix Gilt, Ink Cloud Dragon and Thousand-Li Ink Stone were reworked in both texture and geometry; Green Bamboo now modulates its radius per vertex angle to sculpt real node relief (20% amplitude) and gains bamboo-leaf clusters near the butt.
- **Real 12-ft snooker table (v1.22.0)**: imported `snooker_table_12ft.glb` (MIT) from the pool-room asset pack — dark green cloth, dark walnut frame and six leather pockets. The play area now follows WPBSA dimensions (3569×1778 mm) with real Ø52.5mm balls; racking, pockets, collisions and rolling physics all scale with the new ball radius.
- **Break order and language (v1.21.3)**: Interface Language returned to both the home and in-game settings (home only since v1.22.10); the sound toggle was removed and volume now follows the system. A new "First break" setting decides who breaks the opening frame, while later frames still follow winner/alternate breaks.
- **Five scenes (v1.20.10 – v1.21.2)**: the beach and snow scenes are retired and the default is now Minimal (beige walls, wood floor, planks parallel to the table's long edge); invalid scene ids in old saves fall back to Minimal automatically.
- **Physics calibration (v1.20.13 – v1.20.14)**: fixed jump shots losing gravity and flying straight up, landing friction ignoring spin, spin amplified 10x at steep cue elevation, and an occasional deadlock when balls rest tangent. Cloth rolling resistance is corrected from 1/3 of the real value (1 m/s now rolls 1.76 m instead of 5.12 m) and the AI scratch rate drops from 3.3% to 1.1%. Cushions no longer trigger the pass-through check, so centre and draw hits are not flipped into strong topspin.
- **AI and breaks (v1.19 – v1.20.2)**: all three tiers rewritten; the professional tier gained combination shots, one-cushion banks and cluster breakouts, while Steady and Aggressive moved to a shared shot planner with a first-contact self-check. Over 80 racked 8-ball games Steady went from 25.3 to 21.0 shots and 14.0% → 5.8% fouls; Aggressive from 20.8 to 15.7 shots and 13.4% → 3.6%. Winner/alternate breaks added, and the AI no longer scratches on the break or fails to spread a 9-ball rack.
- **Ball-return tray and replay (v1.20.3 – v1.20.6)**: potted balls fill the tray from its lowest point upward, 5 → 4 → 3 → 2 → 1, so the earliest ball always stays at the bottom; the replay strip lost its dark backdrop and the default camera moved from 128R to 165R so the whole table and both return rails fit on screen.
- **Appearance and distribution (v1.9 – v1.18)**: 20+ cue themes, five UI themes, six LOD tiers with a frame-rate cap; delta auto-update downloads only the changed files (usually 1–2 MB).

---

## Privacy

This app does not send any data to external servers and collects no information:

- The `INTERNET` permission is used for **LAN multiplayer** and the **optional content update**: LAN play listens on a TCP port
  in-process and connects to the opponent's phone purely locally; the update only fetches RSA-signed, SHA-256-verified delta
  files from this project's release site and carries no device information. With the update toggle off, no connection is established
- `REQUEST_INSTALL_PACKAGES` is used only to download and launch the system installer for a newer APK; it is granted at install time (not a runtime permission) and still requires the user to allow "Install unknown apps" for this app
- No storage, location, phone, camera, or any other permissions are declared
- All resources (three.js, models, sounds) are packaged inside the APK with zero external links at runtime
- No account, no telemetry, no ad SDK

Single-player involves no network traffic at all and works even with airplane mode enabled (LAN play requires both phones on the same Wi-Fi / local network).

---

## Directory Structure

```
billiards-cn/          Game engine
  src/                 TypeScript source
    controller/rules/  Rule implementations (8-ball / 9-ball / snooker / free training)
    network/bot/       Local AI (strategy, shot planning, combos, banks, breakouts)
  dist/                Build output (open menu.html in a browser to try it)
  docs/                Release notes and release log
  webpack.config.js    Bundling configuration

billiards-apk/         Android wrapper
  AndroidManifest.xml  App manifest (INTERNET + REQUEST_INSTALL_PACKAGES)
  src/                 MainActivity.java
  res/                 Icons and string resources
  build-apk.sh         One-click build script

docs/                  Installation guide, release notes, screenshots
.codebuddy/skills/     Self-contained release, changelog and GitHub skills + check gates
PUBLISHING.md          Publishing and quality-gate guide for any agent
PUBLISH_RULES.md       Release constraints and incident log
PRIVACY_POLICY.md      taiqiu_offline privacy policy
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
then automatically verifies the signature and prints the permission list (should be `INTERNET` + `REQUEST_INSTALL_PACKAGES`). The build script restores the fixed release key from the private backup `~/.config/taiqiu-release/release.keystore` and fails if both copies are missing (no auto-generated debug key); it also verifies the certificate SHA-256 against `release-cert.sha256`.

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
