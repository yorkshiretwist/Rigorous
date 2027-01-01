# Rigorous

Rigorous is a plugin canvas for audio plugins, for **Windows**, **Linux** and **macOS**. Drop VST3, CLAP and (on Linux) LV2 plugins onto a canvas, draw wires for audio and MIDI between them and your audio interface, set MIDI triggers for almost anything, and save the whole setup as a file.

It is built for live rigs and sound design where you want a few plugins wired exactly the way you like, with no DAW in the way.

> **Version 0.3.0 is an early release.** Windows is the most tested. Linux is tested too: the author has used Rigorous on Linux to play a gig. **macOS is untested**: the author has no Mac, so the macOS build is compiled and started by the automated build but has never been used by a person. It is meant to run the engine, audio (CoreAudio), MIDI (CoreMIDI) and plugins, but nothing on macOS is confirmed to work, and **plugin windows are not available there yet** (you would edit plugins from the parameter list in the side panel). Reports from Mac users are very welcome. See [What works on each system](#what-works-on-each-system).

![Rigorous: a MIDI keyboard wired to a chord plugin, then a synth, then Main out, with a MIDI wire selected, its filters on the right, and an audio monitor open on Main out](docs/images/canvas.png)

*AI USED*: Claude Code was used to write this app and its documentation. Please open an issue if you find errors, omissions or anything that needs clarifying.

## What Rigorous does

- **Hosts VST3, CLAP and LV2 plugins** (instruments and effects) on a free-form canvas. Drag them where you like. LV2 is supported on Linux. Duplicate a plugin, with its settings and wires, from its properties panel.
- **Wires for audio and MIDI.** Audio wires go from output ports to input ports; MIDI wires from your keyboards to instruments. Stereo pairs are one box you drag as a whole (or just the L or R dot), and a mono port can feed one side of a pair or both.
- **Wire properties.** Click a wire (or the small icon in its middle) to enable or disable it (with a very short fade, so no clicks), filter MIDI by channel, note range, transpose and event type, and open a **MIDI monitor** or a 10 second **audio monitor** for that wire.
- **Plugin windows** that follow your screen scaling on Windows, including when you drag them between monitors with different scaling. On Linux they open as X11 windows (also under Wayland, through XWayland); macOS is not done yet (and untested).
- **Plugins that play MIDI** (arpeggiators, sequencers) have a MIDI output port, and plugins with many outputs can show as many as you need.
- **A plugin list you can organise.** Group by tag, developer or folder; star your favourites and show only those; coloured VST3 and CLAP labels; remove any scan folder (and bring the standard ones back from the Default paths drop-down).
- **Plugin tags.** Most plugins are tagged automatically (Reverb, Delay, Amp, Synth and more). Search and filter by tag, add tags of your own, and import tags from OwlPlug or REAPER. Your tags are one file that you can back up or share between computers.
- **Power, bypass and rename** for each plugin, plus a parameter list with a filter box.
- **MIDI triggers**: any number of triggers for Power, Bypass, every plugin parameter, Open GUI, a wire's enable switch, tap tempo and Close all plugin windows, set with the cog button next to each. When you learn a trigger, Rigorous shows every version of the message it received (this device or any device, this value or any value for controllers, this channel or any; notes ignore velocity) and you choose. View > MIDI triggers lists them all.
- **Save and open** `.rigo` project files containing every plugin's state, position, wiring and settings. Plugins that are missing on another machine stay on the canvas as placeholders, with their wires.
- **Auto layout, zoom and zoom to fit** to tidy a busy canvas. Drag either end of a wire to move it to another port.
- **Preferences** (View > Preferences): confirmations, grid snapping, wire style, light, dark or system theme, colour-blind-friendly wire colours, UI scale, reopening the last project, autosave and more.
- **Performance window** (View > Performance): CPU and memory use of Rigorous, the audio processing load, and the processing time of each plugin.
- **Double-click a `.rigo` file** to open it in Rigorous (a second launch hands the file to the running copy).
- **Scans safely.** Every plugin file is checked in a separate process, so a faulty plugin cannot crash the app.
- **Reconnects devices.** If an audio or MIDI device is disconnected for a moment, Rigorous tries to reconnect it when it comes back.
- **Recovers from plugin crashes.** If a plugin crashes while you play, Rigorous restarts the audio engine, reopens your project with that plugin switched off, and tells you which one it was. A backup of the open project is kept in case Rigorous itself ends badly.

![Rigorous with a MIDI monitor on a wire and the Performance window open, with the side panels hidden](docs/images/canvas2.png)

## Download

Released versions are on the repository's **Releases** page. To try an unreleased build, open the **Actions** tab, pick a run of **rigorous-build** (they are started by hand, so there may not be a recent one; a release build is made when a version tag is pushed), and download the artifact for your system.

| System | File | Install |
| --- | --- | --- |
| Windows | `Rigorous-<version>-windows-portable.exe` | No install: double-click it. |
| Linux (64-bit) | `Rigorous-<version>-linux-x64.AppImage` | `chmod +x Rigorous-*.AppImage` then run it. |
| macOS (Apple silicon and Intel), **untested** | `Rigorous-<version>-macos-arm64.zip` or `-x64.zip` | Unzip, then drag `Rigorous.app` somewhere (for example Applications). |

Artifacts from the Actions tab are downloaded as a `.zip` containing the file above, so unzip that first. A few things to know:

- **Windows:** the exe is not code signed, so SmartScreen warns. Choose **More info**, then **Run anyway**.
- **macOS:** this build has not been tested on a real Mac. The app is not notarized. The first time, **right-click it and choose Open**. If macOS says the app is damaged, run `xattr -dr com.apple.quarantine /path/to/Rigorous.app` once.
- **Linux:** AppImages need FUSE. If yours does not run, try `./Rigorous-*.AppImage --appimage-extract-and-run`. If the window is black or the app will not start, try `RIGOROUS_NO_GPU=1 ./Rigorous-*.AppImage`, or `./Rigorous-*.AppImage --no-sandbox`. You need ALSA (and PulseAudio or PipeWire for shared audio), which any desktop Linux already has.

## Getting started

1. **Start Rigorous.** It opens your system's default audio output and shows a **Main out** node on the canvas.
2. **Scan for plugins.** The first run offers to scan. Rigorous looks in the standard plugin folders (listed below); use **Add folder...** to include others.
3. **Add a plugin.** Drag one from the left list onto the canvas (or double-click it).
4. **Wire it up.** Drag from an output port (right side of a node) to an input port (left side).
5. **Add MIDI.** Open **Engine > Audio and MIDI settings** and tick your keyboard. It appears as a node: wire its MIDI port to an instrument's MIDI port.
6. **Play.** Notes from the keyboard reach the instrument, and its sound reaches Main out.
7. **Save** with Ctrl+S (Cmd+S on macOS).

The full walkthrough is in the **[user guide](https://yorkshiretwist.github.io/Rigorous/)**, which is also in the app's **Help > Documentation** menu.

### Where Rigorous looks for plugins

| System | VST3 | CLAP | LV2 |
| --- | --- | --- | --- |
| Windows | `C:\Program Files\Common Files\VST3`, `%LOCALAPPDATA%\Programs\Common\VST3` | `C:\Program Files\Common Files\CLAP`, `%LOCALAPPDATA%\Programs\Common\CLAP` | not supported |
| macOS | `/Library/Audio/Plug-Ins/VST3`, `~/Library/Audio/Plug-Ins/VST3` | `/Library/Audio/Plug-Ins/CLAP`, `~/Library/Audio/Plug-Ins/CLAP` | not supported |
| Linux | `~/.vst3`, `/usr/lib/vst3`, `/usr/local/lib/vst3` | `~/.clap`, `/usr/lib/clap`, `/usr/local/lib/clap` | `~/.lv2`, `/usr/lib/lv2`, `/usr/local/lib/lv2`, `/usr/lib64/lv2`, and every folder in your `LV2_PATH` |

LV2 plugins are folders ending in `.lv2`. If yours live somewhere else, add that folder with **Add folder...** in the scan dialog.

## What works on each system

| | Windows | Linux | macOS |
| --- | --- | --- | --- |
| VST3 and CLAP plugins | yes | yes | yes |
| LV2 plugins | no | yes (windows for X11, GTK 2, GTK 3 and external UIs such as Yoshimi's; not Qt) | no |
| Plugin windows | yes | yes (X11) | **not yet** |
| Audio drivers | ASIO, WASAPI | PulseAudio/PipeWire, ALSA, JACK | CoreAudio |
| MIDI inputs and outputs, plugin MIDI output | yes | yes (ALSA) | yes (CoreMIDI) |
| Canvas, wires, monitors, MIDI learn, save and open | yes | yes | yes |
| Tested by the author | yes | yes, including at a gig | **no (untested)** |

The macOS column shows what the code is written to do, not what has been seen working: treat every macOS entry as unconfirmed until someone with a Mac reports back.

Not in 0.3.0 on any system: VST2 and AU plugins, and LV2 on Windows and macOS; sidechain inputs; plugin delay compensation (parallel paths through plugins with different latency are not time-aligned); undo and redo; re-reading a plugin's channel layout after it changes.

## Having trouble?

Open an issue on this repo with your system, the plugin's name and format, and what you did. The engine writes a log (Help > View engine log); attach it if you can. Logs from earlier runs are kept for 14 days, in a **logs** folder next to it.

## For developers

Want to build Rigorous yourself, or curious how it works? See **[developers.md](developers.md)**.

Want to help? See **[CONTRIBUTING.md](CONTRIBUTING.md)** (bug reports, testing on Linux and macOS, pull requests). Please also read the [Code of Conduct](CODE_OF_CONDUCT.md); security problems go through the [security policy](SECURITY.md). Changes between versions are in the [changelog](CHANGELOG.md).

## Licence

GPL-3.0-or-later. See [LICENSE](LICENSE) and [THIRD-PARTY-NOTICES.md](THIRD-PARTY-NOTICES.md).

## Need something even better?

This is a complex app, and as a hobby project of mine I cannot guarantee bug-free operation, nor support it! If you're a gigging musician and like the look of this, but need to feel really confident in the software you use, then I recommend you look at [Cantabile](https://www.cantabilesoftware.com/). It's _fantastic_, and the support from Brad is great.