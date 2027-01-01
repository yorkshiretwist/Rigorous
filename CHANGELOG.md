# Changelog

All notable changes to Rigorous. Each release's full notes are on the [Releases](https://github.com/yorkshiretwist/Rigorous/releases) page.

## 0.3.0 - 2027-01-01

- Plugin tags: most plugins are tagged automatically (Reverb, Delay, Amp, Synth and more), from the categories they declare and a built-in list of well-known plugins. The plugin list has a **Tag** tab, search looks at tags, and **+ Tag** filters by one or more.
- Right-click a plugin, or several selected ones, to add and remove tags.
- **View > Plugin tags...** adds, renames, merges and deletes tags, exports and imports them, and imports from OwlPlug and REAPER.
- Your tags are saved in `plugin-tags.json`, in the folder Rigorous is in. **Preferences** can move it to a folder that is backed up or shared between computers.
- The plugin list tabs are now **Recent**, **Tag**, **Developer** and **Folder**. The **Type** tab is gone: use the **Instrument** tag instead.
- Messages now appear in the bar along the bottom instead of popping up over the canvas. Warnings and errors have a coloured label, and **Recent messages** lists earlier ones. The bar no longer shows the wire colour key.
- Something is hidden in Rigorous. Once you have found it, you can also make themes of your own: see [Custom themes](https://yorkshiretwist.github.io/Rigorous/guide/preferences.html#custom-themes).
- The first start after updating scans every plugin again, once, to read its categories.
- Linux is now documented as tested: the author has used Rigorous on Linux to play a gig.

## 0.2.0 - 2026-12-29

- Rigorous tries to reconnect audio and MIDI devices that are temporarily disconnected. This can be turned off in **Preferences**.
- Audio glitches and clipping are shown in the toolbar and written to the engine log.
- The engine log has the date and time on every line, and the logs of earlier runs are kept (for 14 days; **Preferences > Housekeeping**).
- Fixed (Windows): audio playing through WASAPI could stop just after starting, or when the window was focused, on computers with ASIO drivers.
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
