# Changelog

All notable changes to Rigorous. Each release's full notes are on the [Releases](https://github.com/yorkshiretwist/Rigorous/releases) page.

## Unreleased

- Audio and MIDI devices that drop out while Rigorous is running, even for less than a second, are opened again when they come back. Keys and pedals that were held are let go. The setting that did this for MIDI, when the window was focused, now covers both.
- Audio is started again when the driver stops responding, or when a JACK or PipeWire server restarts or changes its buffer size.
- Audio glitches, clipping and invalid audio are counted, shown in the window, and written to the engine log with the time, the length and the slowest plugin. Invalid audio is muted.
- Every line of the engine log has the date and time. The logs of earlier runs are kept (for 14 days; **Preferences > Housekeeping**) instead of being overwritten.
- Fixed (Windows): looking for ASIO devices, just after starting and each time the window was focused, could stop audio that was playing through WASAPI.
- Fixed: stopping audio could hang when the JACK server had stopped responding.

## 0.1.0 - 2026-12-08

- User guide website (GitHub Pages, rebuilt on every push to main), with a getting-started page, a glossary and screenshots. **Help > Documentation** and **Help > GitHub repository** open it and the repo.
- **Help > View engine log** shows the engine log in a window (fixed-width font, coloured by line) with buttons to show the file in its folder and to copy it. It replaces "Where is the engine log?".
- MIDI and audio devices keep their wires, MIDI learn sources and settings when they are plugged into a different USB port ("Oxygen 25 2" and "Oxygen 25 3" are the same keyboard). Projects saved by earlier versions are converted when they are opened.
- Gain on audio wires: a slider from -inf to +12 dB (0 dB by default), controllable by MIDI.
- Duplicate plugin button in the plugin properties panel.
- Crash resilience: the app restarts a crashed audio engine, restores the project with the guilty plugin switched off, and keeps a recovery copy of the open project.
- LV2 plugin support on Linux (audio, MIDI, parameters, saved state, worker, plugin windows for X11, GTK 2 and GTK 3 interfaces, the GTK ones through helper programs).
- LV2 plugins with an external window (the KXStudio `external-ui` extension, for example Yoshimi) now have a window.
- Audio and MIDI monitors and the Performance window are separate windows (not panels in the main window): put them on any monitor, outside the main window. Their positions are remembered.
- Preferences window, light and system themes, colour-blind-friendly wire colours.
- Performance window: CPU, memory, audio load and per-plugin processing time. A **Show threads** switch (off by default) adds the CPU of each thread in the audio engine, which shows work a plugin does on threads of its own.
- Draggable wire ends; plugins with many outputs; plugins that output MIDI. Escape, or anything else that interrupts a wire drag, now cancels the wire instead of leaving a loose dashed wire on the canvas.
- Linux: plugin windows (X11, also under Wayland), JACK driver.
- `.rigo` project files open by double-click, with a single running instance.
- Project file schema now covers MIDI output devices and per-plugin window settings.
- Project, contribution and security documentation, with screenshots.
- macOS is documented as untested: the author has no Mac, so that build has only been compiled and started by CI.

## 0.0.1

First test build (Windows, with Linux and macOS builds without plugin windows): VST3 and CLAP hosting, plugin canvas, audio and MIDI wires, wire filters and monitors, MIDI learn, save and open.
