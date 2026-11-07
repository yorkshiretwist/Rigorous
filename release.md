# Rigorous 0.0.1

Thanks for trying Rigorous! This is an early test build. Grab the file for your operating system below.

# What's in this version

- A patch canvas for VST3 and CLAP plugins: drag plugins on, draw audio and MIDI wires, stereo and mono ports, wire properties and MIDI filters, MIDI and audio monitors, auto layout and zoom.
- Plugin scanning in a separate process, power, bypass, rename, a parameter list, and saved plugin state.
- MIDI learn with device, value and channel choices.
- Save and open `.rigorous` project files.
- Windows: plugin windows (with display-scaling handling), ASIO and WASAPI audio.
- Linux and macOS: the engine, audio, MIDI and plugins. **Plugin windows are not available yet**: use the parameter list in the side panel.

# Downloading and installing

- **Windows**: download `Rigorous-0.0.1-windows-portable.exe` and double-click it. The exe is not code signed, so SmartScreen warns: choose **More info**, then **Run anyway**.
- **Linux (64-bit)**: download `Rigorous-0.0.1-linux-x64.AppImage`, make it executable (`chmod +x Rigorous-*.AppImage`) and run it. If it won't start, try `./Rigorous-*.AppImage --appimage-extract-and-run`.
- **macOS**: download `Rigorous-0.0.1-macos-arm64.zip` (Apple silicon) or `Rigorous-0.0.1-macos-x64.zip` (Intel), unzip, and move `Rigorous.app` to Applications. The app is not notarized: the first time, right-click it and choose **Open**. If macOS says it is damaged, run `xattr -dr com.apple.quarantine /Applications/Rigorous.app`.

Each download has a matching checksum in `SHA256SUMS-<system>.txt`.

# Having trouble?

Open an issue on this repo with your OS, the plugin's name and format (VST3 or CLAP), what you did, and the engine log if you can (Help > Where is the engine log?).
