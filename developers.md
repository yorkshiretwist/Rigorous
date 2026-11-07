# Rigorous — developer guide

How Rigorous is put together, how to build and test it on Windows, Linux and macOS, and how releases are made. For using the app, see the [README](README.md) and the [user guide](docs/user-guide.md). Design decisions and history are in [docs/PLAN.md](docs/PLAN.md); the approved UI mockups are in `mockups/`.

## Layout

```
Rigorous/
  Engine/     C++20 engine: audio, MIDI, graph, VST3 and CLAP hosting, scanner, plugin windows (Windows)
  App/        Electron shell: starts the engine, bridges it to the UI, owns files, settings and packaging
  UI/         The renderer (plain JavaScript, no framework): canvas, inspector, dialogs, monitors
  schemas/    project.schema.json
  tests/      Engine smoke tests (Node) and unit tests (tests/unit)
  docs/       user-guide.md, PLAN.md
  mockups/    the approved HTML mockups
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
- **MIDI learn:** the engine reports raw device messages that match a binding (or any message while the learn window is open) and swallows bound messages; the UI evaluates triggers (device, channel, value, edge rule) and runs the actions.
- **Monitors:** the engine taps a wire only while a monitor window is open (post-filter MIDI events; audio min/max per 10 ms).

## Engine source map

| File | What it does |
| --- | --- |
| `main.cpp` | Request handling, the plugin scanner, the main loop. Windows: Win32 message loop and plugin windows (with DPI handling). Other systems: a condition-variable loop. |
| `engine.cpp/.hpp` | Audio devices (RtAudio), MIDI inputs (RtMidi), the graph, wire fades, monitors, MIDI learn tap. |
| `vst3_host.cpp`, `clap_host.cpp` | One class per plugin format behind the `Plugin` interface in `plugin.hpp`. |
| `platform.cpp/.hpp` | The things that differ per system: data folder, default plugin folders, running the scanner child, loading libraries. |

Plugin windows exist only on Windows; elsewhere `hasGui()` is false and the UI hides the cog. Adding them means an X11 (Linux) or NSView (macOS) host window plus, for VST3 on Linux, an `IRunLoop`.

## Prerequisites

Everywhere: Git, CMake 3.24 or newer, Node.js 24, a C++20 compiler.

- **Windows:** Visual Studio 2022 or later with the "Desktop development with C++" workload.
- **macOS:** Xcode command line tools (`xcode-select --install`).
- **Linux (Debian/Ubuntu):** `sudo apt-get install build-essential cmake pkg-config libasound2-dev libpulse-dev`.

The engine's third-party code (VST3 SDK, CLAP headers, RtAudio, RtMidi, nlohmann/json) is downloaded by CMake the first time you build.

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
```

These need real hardware or plugins and are run by hand on a development machine:

| Script | What it checks |
| --- | --- |
| `engine-scan.mjs` | Scans your plugin folders. |
| `engine-load.mjs` | Loads every scanned plugin and runs audio briefly (opens your default audio device). |
| `engine-audio.mjs` | Surge XT -> Main out: sends a note and checks sound arrives and stops when powered off (plays a short sound). |
| `engine-fade.mjs` | A wire fades silent when disabled and returns when enabled (plays a short sound). |
| `engine-asio.mjs` | Lists drivers, opens an ASIO device briefly (Windows). |
| `engine-gui.mjs`, `engine-guisize.mjs`, `engine-guimove.mjs` | Open plugin windows and report their sizes, including after moving between monitors (Windows). |
| `cdp.mjs` | Drives the running Electron app over the DevTools protocol (start it with `--remote-debugging-port=9335`). |

## Project files

`.rigorous` files are JSON (`schemas/project.schema.json`): format `rigorous-project`, version 1, nodes (position, name, power, bypass, window position, ports, and each plugin's own saved state as text), connections (with filters, enabled flag and learned triggers), tempo, view and global learned triggers. `.phproj` files from the early test builds (format `pluginhost-project`) still open.

## CI and releases

- `.github/workflows/tests.yml` — on every push and pull request: the JavaScript parses and the unit tests pass.
- `.github/workflows/build.yml` — on every push, pull request and manual run: builds the engine, smoke-tests it, packages the app on **Windows, Linux (Ubuntu 22.04, so only glibc 2.35 is needed) and macOS**, and uploads each as an artifact (Actions tab > the run > Artifacts). A tag starting with `v` also publishes a GitHub release, using `release.md` for the title and notes.

To make a release on Windows run `release.cmd`: it asks for a commit message and version, commits, tags `vX.Y.Z` and pushes. The version in `App/package.json` is set from the tag during the build.

## Known gaps

See the README's table. The main engineering items: plugin windows on Linux and macOS, JACK support on Linux, delay compensation, sidechain and multi-output buses, plugin MIDI output, port re-scan after a plugin changes its layout, notarization and signing.
