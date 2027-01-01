# Rigorous — developer guide

How Rigorous is put together, how to build and test it on Windows, Linux and macOS, and how releases are made. For using the app, see the [README](README.md) and the [user guide](https://yorkshiretwist.github.io/Rigorous/). Design decisions and history are in [docs/PLAN.md](docs/PLAN.md).

## Layout

```
Rigorous/
  Engine/     C++20 engine: audio, MIDI, graph, VST3, CLAP and LV2 (Linux) hosting, scanner, plugin windows (Windows and Linux), crash reporting
  App/        Electron shell: starts the engine, bridges it to the UI, owns files, settings and packaging
  UI/         The renderer (plain JavaScript, no framework): canvas, inspector, dialogs, monitors
  schemas/    project.schema.json
  tests/      Engine smoke tests (Node) and unit tests (tests/unit)
  docs/       guide/ (the user guide source), build.mjs (builds the site), screenshots/ (retakes the pictures), PLAN.md
  .github/    build.yml (all three systems) and tests.yml
```

## How it fits together

```
Electron main  --spawn-->  rigorous-engine  --spawns one per file-->  rigorous-engine --scan-file
   |  JSON lines on stdin/stdout        |  audio thread: runs the graph
   v                                    |  main thread: runs every request (and plugin windows on Windows)
Renderer (UI/)                          +  MIDI threads: one per input device
```

- The renderer never touches audio. It sends edits as requests and receives events (scan progress, MIDI messages, monitors, window closed).
- The protocol is one JSON object per line. A request is `{"id", "method", "params"}`, the reply `{"id", "result"}` or `{"id", "error"}`, and an event `{"event", "params"}`. All methods are in `handle()` in `Engine/src/main.cpp`; the renderer's wrapper is `window.engine` (`App/electron/preload.js`).
- **Graph:** the UI owns the wiring and sends the whole list of wires (`graph.set`). The engine builds an immutable, topologically sorted snapshot and swaps it in atomically; the old one is freed only after the audio thread has moved on. Wires carry persistent fade state, so enabling or disabling a wire ramps over about 5 ms.
- **Scanning** runs `rigorous-engine --scan-file <path> <format>` per plugin file with a 30 second limit, four at a time, and caches results (by file time) in the data folder (`%APPDATA%\Rigorous`, `~/Library/Application Support/Rigorous`, `~/.config/Rigorous`).
- **MIDI learn:** the engine reports raw device messages that match a binding (or any message while the learn window is open), and the message still flows on to the graph; the UI evaluates triggers (device, channel, value, edge rule) and runs the actions.
- **Monitors:** the engine taps a wire only while a monitor window is open (post-filter MIDI events; audio min/max per 10 ms).

## Engine source map

| File | What it does |
| --- | --- |
| `main.cpp` | Request handling, the plugin scanner, the main loop. Windows: Win32 message loop and plugin windows (with DPI handling). Other systems: a condition-variable loop. |
| `gui_x11.cpp/.hpp`, `runloop.cpp/.hpp` | Linux plugin windows (X11, also under XWayland) and the `IRunLoop` (timers and file descriptors) that VST3 plugins expect from a host on Linux. |
| `jack_dl.cpp` | Loads `libjack` when first used, so the engine starts on systems without JACK (only the JACK headers are needed to build). |
| `engine.cpp/.hpp` | Audio devices (RtAudio), MIDI inputs (RtMidi), the graph, wire fades, monitors, MIDI learn tap. |
| `vst3_host.cpp`, `clap_host.cpp`, `lv2_host.cpp` | One class per plugin format behind the `Plugin` interface in `plugin.hpp`. `lv2_host.cpp` (Linux, built when `RIGOROUS_LV2` is on) uses lilv: audio, control, CV and atom ports, MIDI and time atoms, worker, state (saved as base64 of lilv's Turtle text), options, X11UI windows driven by the host's timers, and external windows (`lv2ext:ExternalUI`, as Yoshimi has: the plugin makes its own top-level window and the host calls its `show`, `run` every 33 ms and `hide`; `Plugin::guiExternal()` tells `gui_x11.cpp` not to make a frame window for it). LV2 windows: X11UI windows run in the engine; GtkUI and Gtk3UI windows are shown by helper programs (below); Qt windows are not hosted. |
| `lv2_ui_bridge.c/.h` | The GTK window helper, built twice as `rigorous-lv2-ui-gtk2` and `rigorous-lv2-ui-gtk3` (CMake option `RIGOROUS_LV2_GTK`, needs `libgtk2.0-dev` and/or `libgtk-3-dev`; a version whose files are missing is skipped). A process can load only one GTK version and the engine uses no toolkit, so the engine (`UiBridge` in `lv2_host.cpp`) starts the helper for the plugin's toolkit and talks to it over its standard input and output with the small framed protocol in `lv2_ui_bridge.h`. The helper loads the plugin's window library, creates a `GtkPlug` in the host's X11 window (XEmbed), and passes control values, atom messages, resizes and URID lookups (the engine owns the URID table, because the plugin's DSP shares it). It exits when the pipe closes (`PR_SET_PDEATHSIG` too), and the engine closes the window if the helper dies. Windows that need `instance-access` cannot be shown this way (the plugin's memory is in the engine) and are skipped. |
| `crash.cpp/.hpp` | Crash reporting: the engine wraps every call into plugin code in a `crash::Scope` and, if it dies (access violation, signal), writes the plugin's node id (or, during `plugin.add`, the plugin's file) to the file named by `RIGOROUS_CRASH_FILE`. See "Crash recovery" below. |
| `platform.cpp/.hpp` | The things that differ per system: data folder, default plugin folders, running the scanner child, loading libraries. |

Plugin windows exist on Windows (Win32) and Linux (X11); on macOS `hasGui()` is false and the UI hides the cog. Adding them there means an NSView host window.

**macOS is untested.** The author has no Mac: the macOS engine and app are only compiled, packaged and started by the CI build, and nothing has been run on real hardware (no CoreAudio or CoreMIDI device, no plugin loaded, no packaging or signing check). Treat the macOS code paths as unverified, and expect bugs. Help from someone with a Mac is the most useful contribution there is.

## Prerequisites

Everywhere: Git, CMake 3.24 or newer, Node.js 24, a C++20 compiler.

- **Windows:** Visual Studio 2022 or later with the "Desktop development with C++" workload.
- **macOS:** Xcode command line tools (`xcode-select --install`).
- **Linux (Debian/Ubuntu):** `sudo apt-get install build-essential cmake pkg-config libasound2-dev libpulse-dev libjack-jackd2-dev libx11-dev libgtk-3-dev libgtk2.0-dev`. The JACK headers are optional (the JACK driver is left out without them); the X11 headers are needed for plugin windows; the GTK packages are optional (without them LV2 plugins that have a GTK window have no window).

The engine's third-party code (VST3 SDK, CLAP headers, RtAudio, RtMidi, nlohmann/json and, on Linux, the LV2 headers with lilv, serd, sord, sratom and zix) is downloaded by CMake the first time you build. The LV2 libraries use meson upstream, so CMake only fetches their sources and compiles them into a small static library (`lv2deps`); nothing needs to be installed. CMake options: `-DRIGOROUS_LV2=OFF` builds without LV2 (it is off by default on Windows and macOS), `-DRIGOROUS_PULSE=OFF` builds without PulseAudio (Linux, if `libpulse-dev` is not installed), `-DRIGOROUS_LV2_GTK=OFF` builds without the GTK window helpers, `-DRIGOROUS_ASIO=OFF` builds without ASIO (Windows).

## Building and running

```bash
cd App
npm install
node scripts/build-engine.mjs     # builds the engine and copies it to App/engine
npm start                         # runs the app from source
```

Build only the engine, for example while working on C++:

```bash
cmake -S Engine -B Engine/build -DCMAKE_BUILD_TYPE=Release   # add -A x64 on Windows
cmake --build Engine/build --config Release --target rigorous-engine
```

`npm start` finds the engine in `Engine/build` (or set `RIGOROUS_ENGINE` to a path). Windows builds use the static C runtime, so the exe needs no Visual C++ redistributable. ASIO is on by default on Windows (`-DRIGOROUS_ASIO=OFF` turns it off).

### Packaging

```bash
cd App
npm run dist:win      # portable exe          -> App/dist/Rigorous-<version>-windows-portable.exe
npm run dist:linux    # AppImage              -> App/dist/Rigorous-<version>-linux-x64.AppImage
npm run dist:mac      # zips (arm64 and x64)  -> App/dist/Rigorous-<version>-macos-<arch>.zip
```

On macOS set `RIGOROUS_MAC_UNIVERSAL=1` when running `build-engine.mjs` for an engine that runs on both Apple silicon and Intel, and ad-hoc sign it before packaging (`codesign --force -s - App/engine/rigorous-engine`); Apple silicon will not run unsigned code. Nothing is notarized or code signed with a real certificate yet.

## Tests

```bash
node --test "tests/unit/*.test.js"     # unit tests
node tests/engine-info.mjs             # the engine starts and answers (safe with no audio hardware)
node tests/engine-clap.mjs             # loads the bundled test CLAP plugin (Windows and Linux)
node tests/engine-cats.mjs             # plugin categories, and rescanning after an update (needs no audio device)
node tests/engine-devnames.mjs         # stable MIDI and audio device names (needs no hardware; checks what it finds)
rigorous-devname-test                  # the name rules for Windows, Linux and macOS (build target `rigorous-devname-test`)
```

These need real hardware or plugins and are run by hand on a development machine:

| Script | What it checks |
| --- | --- |
| `engine-scan.mjs` | Scans your plugin folders. |
| `engine-load.mjs` | Loads every scanned plugin and runs audio briefly (opens your default audio device). |
| `engine-audio.mjs` | Surge XT -> Main out: sends a note and checks sound arrives and stops when powered off (plays a short sound). |
| `engine-fade.mjs` | A wire fades silent when disabled and returns when enabled (plays a short sound). |
| `engine-gain.mjs [engine] [plugin folder]` | Wire gain: wires at 0, -6, +12 dB and -inf carry a 440 Hz sine (the test plugin `RigorousToneTest.clap`, build target `test-clap-tone`) in the right ratios, and `wire.setGain` changes a playing wire (opens your default audio device). |
| `engine-asio.mjs` | Lists drivers, opens an ASIO device briefly (Windows). |
| `engine-gui.mjs`, `engine-guisize.mjs`, `engine-guimove.mjs` | Open plugin windows and report their sizes, including after moving between monitors (Windows). |
| `engine-midi-out.mjs <engine> <plugin folder>` | A plugin's MIDI output reaches another plugin through a wire (uses the test plugins in `Engine/test-plugins`). |
| `engine-crash.mjs <engine> <plugin folder>` | A plugin that crashes on purpose (`RigorousCrashTest.clap`): the engine ends and writes a report naming the plugin, both for a crash in a request and for a crash while loading. Needs no audio device. |
| `engine-glitch.mjs [engine] [plugin folder]` | Slow blocks and invalid audio (made by `RigorousToneTest.clap`) are reported, logged and blamed on the plugin. Needs an audio device; skipped without one. |
| `engine-reconnect.mjs <engine> <fake-devices folder> <RigorousToneTest.clap>` | Linux: an interface that drops out and comes back, a JACK server that stops, restarts or changes its buffer size, and held notes let go. Uses a pretend interface (build the `fake-devices` target; needs the JACK headers), so it needs no hardware. |
| `rigorous-lv2-test <bundle>` (built from `Engine/test-plugins/lv2-test`) | The LV2 host without an audio device: scans and loads the test bundle `RigorousLv2Test.lv2`, runs audio and MIDI blocks through it, saves and restores state, and (if `DISPLAY` is set, for example under `xvfb-run`) opens its X11 window and checks the window is driven and its edits arrive, tests the external window (shown, run, closed by the plugin itself, hidden), and does the same for the GTK 3 and GTK 2 windows through the helpers (checking the window sits inside the host window and that killing the helper closes the window). Linux. |
| `engine-gui-x11.mjs` | Opens a plugin window under X11 (Linux; CI runs it under Xvfb). |
| `engine-jack.mjs <engine> <plugin folder>` | Opens the JACK driver against a running JACK server and plays the MIDI test through it (Linux). |
| `app-smoke.mjs <app exe>` | Starts the packaged app and checks the UI draws (used by CI; run under `xvfb-run` on Linux). |
| `app-tags.mjs <app exe or Electron> [App folder]` | Plugin tags in the running app: tabs, search, the tag filter, editing tags, the folder of the tag file, and the scan after updating. Uses made-up plugins and its own settings folder; needs no audio device. |
| `app-messages.mjs <app exe or Electron> [App folder]` | The message bar in the running app: labels, how long a message stays, and the list of recent messages. Uses its own settings folder. |
| `app-themes.mjs <app exe or Electron> [App folder]` | The themes in the running app: unlocking them, changing theme, separate windows, the custom themes folder, what a theme must not be able to do, contrast and cut-off text in every theme, the accessibility settings, and Ctrl+Alt+D. Uses its own settings folder. |
| `app-tag-window.mjs <app exe or Electron> [App folder]` | The Plugin tags window in the running app: new, renamed, merged and deleted tags, export and import, and the imports from REAPER and OwlPlug. Answers the file dialogs itself; needs no audio device. |
| `cdp.mjs` | Drives the running Electron app over the DevTools protocol (start it with `--remote-debugging-port=9335`). |

## Themes

Dark and Light are in `UI/styles.css`. The creative themes are hidden until the user clicks the logo in **Help > About Rigorous** five times (`themesUnlocked` in `settings.json`; to lock them again, close Rigorous, remove that line, and set `theme` to `"dark"`). The design and the reasons are in [docs/plans/themes](docs/plans/themes/README.md).

- **A theme is a folder** holding `theme.json` (`name`, and `base`: `dark` or `light`), `theme.css`, and its pictures and fonts. The built-in ones are in `UI/themes`. `App/electron/themes.js` lists, copies and serves them.
- **Applying one** sets `data-skin` on the page and swaps one stylesheet, `#themecss`. Dark and Light never set `data-skin`, so they are not affected by any theme's CSS. `UI/themes/base.css` is always loaded and turns the colours that `styles.css` writes out in full into variables, for creative themes only. The accessibility settings are there too, and must win over every theme.
- **Custom themes** are read from a folder the user chose, through the read-only address `rigorous-theme://`. It serves only stylesheets, pictures and fonts inside that folder, and the page's security policy allows it for those and nothing else. Keep it that way.

When you change the window:

- Use the colour variables (`--panel`, `--fg` and so on), not fixed colours, and look at the change in a dark and a pale creative theme as well as Dark and Light.
- The names in `UI/themes/how-to-make-a-theme.txt` are a promise to people who have made themes. A unit test fails if one goes missing. If you have to rename one, say so in the changelog.
- If you change that help text after a release, add its new hash to the end of `HELP_SEEN` in `themes.js` (the unit test says what it is). Rigorous then updates copies that users have not edited.

To add a built-in theme, copy a folder in `UI/themes`. Its CSS must start its rules with `:root[data-skin]`, never name the theme, and use only files in its own folder. Credit every picture and font in `UI/themes/SOURCES.md`, put each font's licence next to it, and add the font to `THIRD-PARTY-NOTICES.md`. If a font looks too small or large, `--fsa` evens it out, but only if the x-height in the font file is right: Linux uses that number, while Windows and macOS looked normal with a wrong one. If it is wrong, as in Delius, put `size-adjust` in the `@font-face` rule instead. The unit tests check most of this, and `app-themes.mjs` checks that it can be read.

## Crash recovery

A plugin runs inside the engine process, so its crash ends the engine. What happens next:

1. In the engine, `crash::Scope` records the node id of the plugin the audio thread, or the main thread, is inside (`engine.cpp` around `process()`, `main.cpp` around each request that has a `nodeId`, and the Windows plugin window procedure; `plugin.add` records the plugin's file instead). A handler (`SetUnhandledExceptionFilter` and `SIGABRT` on Windows; `SIGSEGV`, `SIGBUS`, `SIGFPE`, `SIGILL`, `SIGABRT` elsewhere) writes `{"node", "where", "reason"}` (or `"where":"load","path"`) to `RIGOROUS_CRASH_FILE` and ends the process.
2. `App/electron/main.js` sees the engine exit without the app quitting, reads and deletes the report, starts a new engine (at most three times in a minute) and sends the page `engine.exit` (with `crash` and `restarting`) and, when the new engine is ready, `engine.restarted`.
3. `UI/app.js` ("crash recovery") rebuilds the project: `serialize()` gives the structure (plugin states cannot be read from the dead engine, so they are filled in from the last snapshot, taken in the background every 30 seconds when something changed and also written to `recovery.rigo` in the app data folder), the guilty node is marked `crashed` (it becomes a placeholder, like a missing plugin), audio and MIDI are set up again, and `loadProject` loads everything into the new engine. A crash during a project load becomes a placeholder through the failed call and the load carries on in the new engine; a file that crashed while loading is remembered in `quarantine` for the session.
4. `recovery.rigo` is removed when the app quits normally; if it is still there at the next start, the page offers to recover it.

Not handled: a plugin that hangs (no crash, so no restart), and a crash on a thread the engine does not know about (the report then has no node, and everything is restored without blaming a plugin).

## Project files

`.rigo` files are JSON (`schemas/project.schema.json`): format `rigorous-project`, version 1, nodes (position, name, power, bypass, window position, ports, and each plugin's own saved state as text), connections (with filters, enabled flag and learned triggers), tempo, view and global learned triggers. `.phproj` files from the early test builds (format `pluginhost-project`) still open. Launching the app with a `.rigo` path (or double-clicking one, through the file association set up by electron-builder) opens it; the app is single-instance, so a second launch passes the file to the running copy.

## CI and releases

- `.github/workflows/tests.yml` — on every pull request, on pushes to `main` and by hand: the JavaScript parses and the unit tests pass.
- `.github/workflows/build.yml` — on a version tag (`vX.Y.Z`) and on a manual run (Actions tab > rigorous-build > Run workflow), to save build minutes: builds the engine, smoke-tests it, packages the app on **Windows, Linux (Ubuntu 22.04, so only glibc 2.35 is needed) and macOS**, and uploads each as an artifact (the run > Artifacts). A tag also publishes a GitHub release (only if the tagged commit is on `main`), with the section of `release.md` headed `## <version>` as its notes, a `SHA256SUMS.txt` and build attestations. A manual run publishes nothing.

To make a release, merge the new `release.md` section and changelog entry to `main`, then run `release.cmd` (see [CONTRIBUTING.md](CONTRIBUTING.md#making-a-release)). The version in `App/package.json` is set from the tag during the build.

## Known gaps

See the README's table. The main engineering items: testing on macOS at all, plugin windows on macOS, undo and redo, delay compensation, sidechain and extra buses, port re-scan after a plugin changes its layout, notarization and signing.
