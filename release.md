# Releases

The notes for each release, newest first. A release is published only when you push a version tag
on a commit that is on `main` (see [CONTRIBUTING.md](CONTRIBUTING.md#making-a-release)); editing this
file or anything else on `main` never builds one. The section whose heading is `## <version>`
(for example `## 0.1.0 - 2026-12-08`) becomes the release notes for the tag `v<version>`.

## 0.3.0 - 2027-01-01

### What's new

- **Plugin tags**: most plugins are tagged automatically (Reverb, Delay, Amp, Synth and more). Browse the plugin list by tag, search for tags, or filter by one or more with **+ Tag**.
- **Your own tags**: right-click a plugin, or several selected ones, to add and remove tags. **View > Plugin tags...** manages them, and imports tags from OwlPlug and REAPER.
- **Message bar**: messages now appear in the bar along the bottom instead of popping up over the canvas. **Recent messages** lists earlier ones.
- **Plugin list tabs** are now Recent, Tag, Developer and Folder. The Type tab is gone: use the **Instrument** tag instead.
- **Something is hidden in Rigorous.** Once you have found it, you can also make themes of your own.
- **Linux is tested**: the author has used Rigorous on Linux to play a gig.

The first time you start this version, Rigorous scans all your plugins again to read their categories. This happens once.

Projects saved in earlier versions open as before. This is still an early release, and the macOS build is still **untested** and has no plugin windows.

### Downloading and installing

- **Windows**: download `Rigorous-0.3.0-windows-portable.exe` and double-click it. The exe is not code signed, so SmartScreen warns: choose **More info**, then **Run anyway**.
- **Linux (64-bit)**: download `Rigorous-0.3.0-linux-x64.AppImage`, make it executable (`chmod +x Rigorous-*.AppImage`) and run it. If it won't start, try `./Rigorous-*.AppImage --appimage-extract-and-run`.
- **macOS** (untested): download `Rigorous-0.3.0-macos-arm64.zip` (Apple silicon) or `Rigorous-0.3.0-macos-x64.zip` (Intel), unzip, and move `Rigorous.app` to Applications. The app is not notarized: the first time, right-click it and choose **Open**. If macOS says it is damaged, run `xattr -dr com.apple.quarantine /Applications/Rigorous.app`.

The checksums of every file are listed below and in `SHA256SUMS.txt`. You can also check a download was built by this repository's workflow with `gh attestation verify <file> --repo yorkshiretwist/Rigorous`.

### Having trouble?

Open an issue on this repo with your OS, the plugin's name and format (VST3, CLAP or LV2), what you did, and the engine log if you can (Help > View engine log).

## 0.2.0 - 2026-12-29

### What's new

- **Reconnecting devices**: Rigorous will try to reconnect audio and MIDI devices that are temporarily disconnected. You can turn this off in Preferences.
- **Glitches and clipping** are shown in the toolbar and written to the engine log.
- **Engine logs are kept**: every line has the date and time, and logs from earlier runs are kept for 14 days. Change this in Preferences, under Housekeeping.
- **Fixed (Windows)**: audio playing through WASAPI could stop just after starting, or when the window was focused, on computers with ASIO drivers.
- **Fixed**: stopping audio could hang when the JACK server had stopped responding.

Projects saved in 0.1.0 open as before. This is still an early release, and the macOS build is still **untested** and has no plugin windows.

### Downloading and installing

- **Windows**: download `Rigorous-0.2.0-windows-portable.exe` and double-click it. The exe is not code signed, so SmartScreen warns: choose **More info**, then **Run anyway**.
- **Linux (64-bit)**: download `Rigorous-0.2.0-linux-x64.AppImage`, make it executable (`chmod +x Rigorous-*.AppImage`) and run it. If it won't start, try `./Rigorous-*.AppImage --appimage-extract-and-run`.
- **macOS** (untested): download `Rigorous-0.2.0-macos-arm64.zip` (Apple silicon) or `Rigorous-0.2.0-macos-x64.zip` (Intel), unzip, and move `Rigorous.app` to Applications. The app is not notarized: the first time, right-click it and choose **Open**. If macOS says it is damaged, run `xattr -dr com.apple.quarantine /Applications/Rigorous.app`.

The checksums of every file are listed below and in `SHA256SUMS.txt`. You can also check a download was built by this repository's workflow with `gh attestation verify <file> --repo yorkshiretwist/Rigorous`.

### Having trouble?

Open an issue on this repo with your OS, the plugin's name and format (VST3 or CLAP), what you did, and the engine log if you can (Help > View engine log).

## 0.1.0 - 2026-12-08

Thanks for trying Rigorous! This is an early release: it works, but expect rough edges. Grab the file for your operating system below.

### What's in this version

- A plugin canvas for VST3 and CLAP plugins: drag plugins on, draw audio and MIDI wires, stereo and mono ports, wire properties and MIDI filters, MIDI and audio monitors (in windows of their own, so they can go on any monitor), auto layout and zoom. Drag a wire's end to move it to another port.
- Duplicate a plugin from its properties panel (same settings, a numbered name and the same wires).
- Crash recovery: if a plugin crashes the audio engine, Rigorous restarts it, restores the project with that plugin switched off, and says which plugin it was. A backup of the open project is kept for the next start.
- Plugin scanning in a separate process, power, bypass, rename, a parameter list, saved plugin state, plugins that output MIDI, and plugins with many outputs.
- MIDI learn: any number of triggers per action or parameter, with device, value and channel choices, manual entry and in-place editing.
- Save and open `.rigo` project files. Double-click a `.rigo` file to open it.
- Preferences (theme, wire style, grid snap, autosave and more) and a Performance window (CPU, memory and per-plugin processing time).
- Windows: plugin windows (with display-scaling handling), ASIO and WASAPI audio.
- Linux: LV2 plugins (audio, MIDI and parameters; plugin windows for X11, GTK 2, GTK 3 and external interfaces such as Yoshimi's), plugin windows for VST3 and CLAP (X11, also under Wayland through XWayland), PulseAudio/PipeWire, ALSA and JACK audio, ALSA MIDI.
- macOS: **untested** (the author has no Mac). The build includes the engine, CoreAudio, CoreMIDI and plugin hosting, but none of it has been confirmed to work on a real Mac. **Plugin windows are not available yet**: use the parameter list in the side panel. Reports from Mac users are welcome.

Not yet: VST2 and AU plugins, LV2 on Windows and macOS, windows for LV2 plugins that use a Qt interface, sidechain inputs, plugin delay compensation, undo and redo.

### Downloading and installing

- **Windows**: download `Rigorous-0.1.0-windows-portable.exe` and double-click it. The exe is not code signed, so SmartScreen warns: choose **More info**, then **Run anyway**.
- **Linux (64-bit)**: download `Rigorous-0.1.0-linux-x64.AppImage`, make it executable (`chmod +x Rigorous-*.AppImage`) and run it. If it won't start, try `./Rigorous-*.AppImage --appimage-extract-and-run`.
- **macOS** (untested): download `Rigorous-0.1.0-macos-arm64.zip` (Apple silicon) or `Rigorous-0.1.0-macos-x64.zip` (Intel), unzip, and move `Rigorous.app` to Applications. The app is not notarized: the first time, right-click it and choose **Open**. If macOS says it is damaged, run `xattr -dr com.apple.quarantine /Applications/Rigorous.app`.

The checksums of every file are listed below and in `SHA256SUMS.txt`. You can also check a download was built by this repository's workflow with `gh attestation verify <file> --repo yorkshiretwist/Rigorous`.

### Having trouble?

Open an issue on this repo with your OS, the plugin's name and format (VST3 or CLAP), what you did, and the engine log if you can (Help > Where is the engine log?).
