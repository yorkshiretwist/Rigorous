# Rigorous: original plan and design record

A cross-platform host for audio plugins. Plugins sit on a free 2D canvas and are joined by wires (audio and MIDI). The whole setup saves to a file and reloads.

Status: **historical.** This was the plan written before any code, with the decisions made in review rounds; it is kept as a design record. The app now exists (version 0.1.0): see the notes at the end for where it differs from this plan, [developers.md](../developers.md) for how it is built, and the [README](../README.md) for what it does today. The UI mockups were scratch files and are not in the repository.

## Terminology

Use these words in the UI, the user guide and the developer docs.

- **Port**: any input or output on a node, audio or MIDI. Each port is drawn as one dot and can take wires.
- **Audio port**: carries one channel of audio. A **mono** port stands alone; a **stereo pair** is two adjacent audio ports (L and R) drawn in one box.
- **MIDI port**: carries a MIDI stream (all 16 MIDI channels; the channel is chosen in the wire filter).
- **Wire**: a connection from an output port to an input port. Audio wires join audio ports; MIDI wires join MIDI ports.
- **Channel** is kept for hardware device channels and the MIDI channel (1-16), never for a port.

Wiring rules for audio ports: mono to mono; mono to either port of a stereo pair; mono to both ports of a stereo pair (the mono signal is sent to both, stored as two wires); stereo pair to stereo pair as one L+R wire; the L and R ports of a pair can also be wired one at a time. A whole stereo pair cannot be dropped on a single mono port (wire L or R instead).

## Decisions already made

| Topic | Decision |
| --- | --- |
| Architecture | Electron + Vue UI, separate C++ engine process |
| VST2 | Loaded through a clean-room header (as Carla and Ardour do); opt-in build option, never in the repo's default release without your OK |
| Licence | GPL-3.0-or-later (same as MidiToolbox) |
| v1 platforms | Windows x64, macOS (Intel and Apple Silicon), Linux x64 |

## Formats per platform

| Format | Windows | macOS | Linux |
| --- | --- | --- | --- |
| VST3 | yes | yes | yes |
| CLAP | yes | yes | yes |
| VST2 | yes (opt-in) | yes (opt-in) | yes (opt-in) |
| LV2 | yes | yes | yes |
| AU (v2 and v3) | no | yes | no |

Audio back ends: Windows ASIO and WASAPI; macOS CoreAudio; Linux JACK, PipeWire and ALSA. JACK is also available on the other two platforms when installed.

## Stack (reusing MidiToolbox where it fits)

| Layer | Choice | Why |
| --- | --- | --- |
| Shell | Electron, electron-builder | Same as MidiToolbox `App/` |
| UI | Vue 3, Pinia, TypeScript, Vite, Vitest | Same as MidiToolbox `Designer/` |
| Canvas | Vue Flow (MIT) or a small custom SVG canvas | Pan/zoom, drag nodes, port-to-port wires |
| Project file | JSON checked with Ajv against a JSON Schema | Same pattern as MidiToolbox `config/*.json` |
| Engine | C++20, CMake | Real-time audio cannot run in Node |
| Audio I/O | RtAudio (ASIO, WASAPI, CoreAudio, JACK, ALSA, Pulse) | One API for every back end you listed |
| MIDI I/O | RtMidi | Same author as RtAudio |
| VST3 | Steinberg VST3 SDK (MIT licence since 3.8) | Official |
| CLAP | clap headers and clap-helpers (MIT) | Official |
| LV2 | lilv, serd, sord, sratom, suil (ISC) | Standard host stack |
| AU | AudioToolbox and AudioUnit frameworks | macOS only |
| VST2 | vestige-style header | Opt-in |
| IPC | JSON-RPC over a local socket (named pipe on Windows); meters over shared memory | Simple to debug; keeps audio thread out of the UI |

## Process layout

```
Electron main  ──spawns──►  engine (C++)  ──spawns, one per scan──►  scanner (C++)
   │  IPC (JSON-RPC)           │  audio thread: runs the graph
   ▼                           │  main thread: plugin windows (HWND / NSView / X11)
Vue renderer                   └─ plugin processes (optional, phase 2: sandbox each plugin)
```

- The renderer never touches audio. It sends edits (add node, connect, set param) and receives state, meters and parameter changes.
- **Scanning runs in a throw-away child process** so a crashing plugin cannot stop the app; bad plugins are remembered and skipped.
- **Plugin GUIs are native windows owned by the engine** and float above the app. Embedding them into the canvas is hard in Electron on macOS and Linux, so v1 floats them. The UI shows a live thumbnail-free "GUI open" state on the node.
- **Plugin properties** (the native UI): the engine lists each plugin's parameters (id, name, range, steps, unit, group). The Vue inspector draws sliders, switches and dropdowns from that list, so plugins without a GUI are still controllable.
- **Graph engine**: topologically sorted DAG; edits build a new graph that is swapped in lock-free at a block boundary. Plugin delay compensation (PDC) aligns parallel paths. Cycles are refused when you try to make the wire.

## Project file (`.rigo`, JSON, versioned)

```jsonc
{
  "format": "rigorous-project",
  "version": 1,
  "engine": { "driver": "ASIO", "device": "Focusrite USB ASIO", "sampleRate": 48000, "bufferSize": 128,
              "midiInputs": ["Keystation 49"], "midiOutputs": [] },
  "nodes": [
    { "id": "n1", "kind": "audio-in",  "x": 40,  "y": 80,  "channels": [1, 2] },
    { "id": "n2", "kind": "plugin", "format": "clap", "uid": "org.surge-synth-team.surge-xt",
      "name": "Surge XT", "path": "C:/Program Files/Common Files/CLAP/Surge XT.clap",
      "x": 320, "y": 60, "bypass": false, "guiOpen": true, "guiPos": [900, 120],
      "state": "<base64 of the plugin's own saved state>",
      "params": { "cutoff": 0.62 } }
  ],
  "connections": [ { "from": "n1:out", "to": "n2:in", "type": "audio" } ],
  "view": { "zoom": 1, "panX": 0, "panY": 0 }
}
```

- Each plugin's own state (preset, sample paths, everything) is stored as an opaque blob, so reloading restores it exactly.
- If the file is opened on another machine and a plugin is missing, the node loads as a grey "missing" placeholder that keeps its wires and state, and a dialog offers locate / skip.
- Paths are stored absolute plus a path relative to the project file plus the plugin UID; loading tries UID lookup in the scan cache first.

## CI and release (modelled on MidiToolbox `.github/`)

- `ci.yml`: on pull request and push to main. Jobs: **ui** (typecheck, Vitest, build; ubuntu), **engine** (CMake build and CTest on a Windows / macOS / Ubuntu matrix, ccache). Concurrency cancels older runs.
- `release.yml`: runs only on a `vX.Y.Z` tag that is on main (and manual dispatch, build only). A build matrix of Windows, Linux and macOS builds the engine, copies it into the Electron package, and runs electron-builder: Windows portable + installer, Linux AppImage, macOS universal DMG or zip. SHA-256 sums and build-provenance attestations, then a GitHub release with notes from `release.md`.
- `dependabot.yml` for npm and GitHub Actions, as in MidiToolbox.
- Linux build packages: ALSA, JACK, Pulse, X11 development headers. macOS signing and notarisation are optional steps that run only when the secrets exist.

## Repository layout

```
Rigorous/
  App/            Electron main + preload, engine launcher, electron-builder config
  UI/             Vue 3 renderer (canvas, inspector, dialogs)
  Engine/         C++ engine (graph, audio I/O, hosts/vst3 clap lv2 au vst2, scanner, ipc)
  schemas/        project.schema.json
  docs/           PLAN.md, guides
  mockups/        index.html
  .github/        ci.yml, release.yml, dependabot.yml
```

## Milestones

1. **Skeleton**: repo, CI green on three OSes, Electron shows the canvas with fake nodes.
2. **Engine core**: audio I/O on every back end, graph, one format end to end (VST3), meters.
3. **More formats**: CLAP, LV2, AU, then VST2 (opt-in).
4. **MIDI and wiring**: MIDI devices, MIDI wires, I/O nodes, PDC.
5. **Plugin UI**: native GUI windows, generic parameter inspector, presets.
6. **Project files**: save, open, recent files, missing-plugin handling, schema migration.
7. **Hardening**: scanner sandbox, per-plugin crash recovery, signing, release.

## Open decisions

See the Decisions tab in the mockups. Summary:

1. Hosting layer inside the engine: own thin wrappers (recommended) vs embedding Carla's host library vs JUCE.
2. ~~MIDI ports~~ Decided: one dot per MIDI port; the MIDI channel is chosen in the wire filter.
3. Plugin GUI placement: floating windows (recommended for v1) vs docked.
4. Project file: single JSON with embedded state (recommended) vs a folder or zip bundle.
5. Per-plugin process sandboxing in v1 or later.
6. Extras: undo/redo, groups/sub-patches, snapshots, tempo map, a mixer view.

## Decided in review rounds 2 and 3

- **Ports**: see Terminology. One dot per port. A side with more than 4 enabled ports shows a scrollable, resizable list. Disabled ports are hidden. The engine rescans a plugin's port layout after any parameter edit; wires to ports that vanish are removed.
- **Stereo wiring**: a stereo pair is two ports in one box. Dragging the L or R port wires that port; dragging the box wires L+R in one go. A stereo (L+R) wire is drawn as one thick wire from the centre of the box, with a dividing line down the middle.
- **Plugin title bar**: Power, Bypass and Delete buttons at the top right, in the style of a file manager's window buttons. Delete asks for confirmation. A cog button (bottom right of the plugin, top right of its panel) opens the plugin's own window; it appears only when the plugin has one. Power and Bypass can be MIDI learned.
- **Wire properties**: every wire (audio and MIDI) has a small icon chip; clicking it shows the wire in the right-hand panel: enabled/disabled, and for MIDI the filters (channel Any or 1-16, lowest/highest note, transpose -24..+24, allow program changes / controllers / pitch bend / notes (all ticked by default)). Stored per connection in the project file (`enabled`, `filter`). Wires into a powered-off plugin are dashed but keep their colour.
- **Tempo**: BPM box with tap tempo in the top bar, sent to plugins. No transport controls (play, stop, position, loop, sync source) for now.
- **Remaining open decisions accepted as recommended**: own thin host wrappers; floating plugin windows; single JSON project file; scan in a child process in v1, per-plugin processes later. No extras (undo/redo, groups, snapshots, tempo map, mixer view, MIDI filter node) for now.
- **Plugin names**: a plugin shows its real name by default; the user can override it (Name field in the right panel, or double-click the title) to tell multiple instances apart. Stored as an optional `name` on the node; Reset clears it. The real name stays visible in the panel and as a tooltip.
- **Wiring feedback**: each stereo pair sits in a box around both ports. Hovering a port highlights it; hovering the box highlights both ports and the box, with a tooltip ("Drag to wire L + R together as a stereo pair"). While dragging, compatible inputs are outlined, the hovered target turns green (valid) or red (invalid, with the reason), the wire snaps to it, and the cursor shows a hand, grabbing or not-allowed. A stereo pair only drops on a pair box; a single port dropped on a pair box wires to both ports.
- **Plugin name field**: the plugin's name in the right panel is itself the editable textbox (no separate label, no help text). Clearing it or typing the real plugin name returns to the default; a small Reset button appears while it is overridden.
- **Stereo hit areas**: in a stereo pair only the two ports (dot and label) are single-port targets; the rest of the box is the pair target, so L+R is the easy default. Mono ports are unchanged. A MIDI wire with filters keeps its small dot but otherwise looks like any MIDI chip.
- **Smaller pair dots and resizable window**: the two dots of a stereo pair are half size (6 px) so the pair bracket and rows are a much larger target; mono dots stay 12 px. The app window fills the browser and resizes freely: the plugin list and properties panel have drag splitters (double-click resets, arrow keys nudge), the canvas fills the remaining space and grows as plugins are moved outward, and wires redraw on every resize.
- **Canvas zoom**: "-" and "+" buttons (with a percentage readout, 25% to 200%, steps of 25%) zoom around the centre of the view; "Zoom to fit" scales (never above 100%) and scrolls so every plugin is visible. Zoom is a view setting saved in the project file (`view.zoom`).
- **Port hit boxes**: every port sits in a visible rounded box in its wire colour (amber audio, teal MIDI). A stereo pair is one box around both rows; a mono audio or MIDI port is a box of its own. Hovering a box fills it with a stronger tint to show it is the drag area; hovering a pair's L or R dot enlarges and rings that dot (single-port wire) while the pair box stays tinted. Drop targets turn green or red.
- **Stereo box details**: L and R dots are the same size as mono/MIDI dots. Within a pair box only the dot and its L/R text select a single port (and only they show the dot hover style); the rest of the box is the L+R target. All port boxes use the hand cursor only (grabbing while dragging).
- **Mono to stereo wire**: a mono output port wired to a stereo pair is one connection (`from` one port, `to` both ports) drawn as one thin wire ending at the middle of the pair box. The engine sends the mono signal to both input ports.
- **MIDI note range**: lowest and highest note sit on one line. The keyboard below shows the range with two draggable handles (arrow keys also work; Shift moves an octave).
- **Auto layout** (View menu): a layered left-to-right layout. Plugins go in columns by their longest path from the inputs, output devices last; order within columns is chosen by barycentre sweeps and swaps to minimise crossings, wires that skip a column get their own lane, and every plugin keeps a margin (about 46 px above and below, 110 px between columns), so none overlap. It is a one-off command and then zooms to fit. Crossings are minimised, not guaranteed to reach zero. Without undo in v1, it overwrites positions you set by hand.
- **Wire monitors** (button in the wire properties panel; each opens its own window, one per wire and kind, closed automatically if the wire is deleted):
  - *MIDI monitor*: a scrolling table of time, event type, MIDI channel and data for every event that leaves the wire after its filters, with Pause and Clear. Events are batched from the engine at about 30 times a second and the window keeps the last few hundred rows.
  - *Audio monitor*: a rolling 10 second waveform, one lane per channel (two for a stereo wire, one for a mono wire). The engine reduces the audio on the wire to min/max peaks at 100 columns a second per channel and streams them over shared memory. A disabled wire shows silence.
  - The engine only taps a wire while a monitor window for it is open, so there is no cost otherwise. All of this is feasible; nothing here is blocked.
- **MIDI learn sections**: every learnable action has a row in a "MIDI learn" table (a cog button that opens that action's triggers window; View > MIDI triggers lists every trigger) that shows the bound trigger, stored as `learn: { key: [trigger, ...] }` (an action name, or `p:<parameter id>`; a single trigger object in older projects is read as a one-item list) on the thing it controls. See "MIDI learn windows" below for how a binding is made.
  - Plugin: Power, Bypass, and Open GUI (only for plugins with a custom GUI; right-click the cog also learns it).
  - Wire: Enable/disable.
  - Global (shown when nothing is selected): Set tempo (tap tempo) and Close all plugin windows; right-clicking Tap in the top bar learns the same action. Global mappings are stored in the project file under `learn`.
- **MIDI learn windows**: pressing Learn opens a modal window that waits for a MIDI message. Background messages (MIDI clock, active sensing, SysEx) are ignored, and existing bindings are paused while the window is open. When a message arrives the window freezes on it and offers every version as a radio list; the user picks one:
  - Device: the device it came from, or any device (any enabled MIDI input device node on the canvas).
  - Value (control change and notes): the exact value or velocity, or any value. Program change offers device only; pitch bend always uses any value.
  - An "Any channel" checkbox (off by default). Buttons: Use this trigger, Listen again, Cancel (Esc). Cancel restores the previous binding.
  - Binding format: `{ device: {id, name} | "any", channel: 1-16 | "any", type: "cc"|"note"|"pc"|"pb", number, value | "any" }`. One message may be bound to several actions.
  - "Any value" on an on/off action fires once when the value rises to 64 or more, so a button's press and release count once. An exact value fires only on that exact message.
  - The row shows the bound device ("Any device" or its name); a device that is not connected is shown in amber with "(device not connected)" and does not fire.
  - Learn listens at the device nodes (raw messages, before wires, filters, enable and power), never through the plugin graph. One node per physical device is enforced. Bound messages are still passed on to the graph.

## Version 0.0.1 build notes (what was built, and where it differs from the plan)

Still true in 0.1.0 unless a later section says otherwise.

Built as agreed: Windows only, VST3 and CLAP first, unsigned portable exe, GPL-3.0.

- **Renderer:** plain JavaScript modules in `UI/`, reusing the approved mockup code, not Vue/Pinia/TypeScript. The Vue migration is deferred; the mockup logic is proven and a rewrite would have delayed the first test build.
- **Engine link:** JSON lines over the engine's stdin/stdout (the engine is a child of Electron) instead of a named pipe. Simpler, and the engine ends when the app does. The protocol is in `Engine/src/main.cpp` (`handle`).
- **Audio:** RtAudio with WASAPI (shared mode) and ASIO. ASIO was added after the first test build (high latency over WASAPI). It uses the ASIO SDK files RtAudio ships, under the GPLv3 option of Steinberg's dual licence (October 2025); `RIGOROUS_ASIO` turns it off. ASIO allows one client and cannot be probed while open, so the device list is cached while an ASIO stream runs.
- **Graph:** topologically sorted DAG, immutable snapshots swapped atomically, retired after the audio thread has moved on. No plugin delay compensation yet.
- **Threads:** the engine's main thread owns the Win32 message loop (plugin windows) and executes every request; a reader thread feeds it; the audio thread runs the graph; a MIDI callback thread per device feeds lock-free rings.
- **Scanning:** each plugin file is checked by a child process (`rigorous-engine.exe --scan-file`) with a 30 second timeout, four at a time, cached by file time in `%APPDATA%\Rigorous\plugin-cache.json`.
- **Plugin windows:** top-level Win32 windows owned by the engine (per-monitor DPI aware). The engine is started hidden, so windows are shown with an explicit `SetWindowPos(SWP_SHOWWINDOW)` (the first `ShowWindow` call would otherwise obey the hidden start-up flag).
- **MIDI learn:** the engine reports raw device messages that match a binding (or any message while the learn window is open) and the message still flows on to the graph (monitors, port dots and wires see every message); the UI evaluates triggers (device, channel, value, edge rule) and runs the actions.
- **Monitors:** the engine taps a wire only while a monitor window is open: post-filter MIDI events, and audio min/max peaks per 10 ms.
- **Not in 0.0.1:** sidechain and extra buses, plugin MIDI output, delay compensation, port rescans, undo, VST2/LV2/AU, macOS/Linux builds. (Plugin MIDI output and the macOS and Linux builds arrived later; see below.)
- **Plugin window scaling (found in testing):** per VST3, the host sends the display scale (`setContentScaleFactor`) and then asks for the size. Soundtoys plugins already scale themselves and then scale again (EchoBoy Jr opened at 250% x 250%). This cannot be detected from the plugin's answers (a self-scaling plugin and a normal one give the same size ratios), so the engine uses two rules: vendor Soundtoys skips the scale call, and any window that does not fit on its monitor is reopened without the scale call and the plugin is remembered (`selfDpi`, in the app settings and the project). There is no per-plugin checkbox. If a plugin is found that scales itself and still fits on the screen, add its vendor to the list in `dpiSetting` (UI/app.js).

## Linux and macOS builds (added after the first Windows test build)

- The engine now builds on Linux and macOS through `Engine/src/platform.cpp` (data folder, plugin folders, running the scanner child, loading libraries) and `#ifdef _WIN32` around the Win32 message loop and plugin windows. RtAudio uses ALSA and Pulse on Linux and CoreAudio on macOS; RtMidi uses ALSA and CoreMIDI.
- Plugin windows were not implemented on Linux and macOS at first. Linux now has them (`gui_x11.cpp` and an `IRunLoop` in `runloop.cpp`); macOS still does not (`hasGui()` is false, the cog is hidden, the UI says so).
- JACK is supported on Linux: `jack_dl.cpp` loads libjack the first time it is used, so the engine still starts on systems without it.
- Packaging: AppImage on Ubuntu 22.04 (glibc 2.35), macOS zips for arm64 and x64 (ad hoc signed, not notarized), Windows portable exe. `build.yml` builds all three (by hand or on a `v*` tag); `v*` tags publish a release.
- The app was renamed from PluginHost to Rigorous; the project extension is now `.rigo`.
