# Rigorous user guide

This guide walks through Rigorous from first start to a saved, wired-up rig. For what each system supports, see the table in the [README](../README.md#what-works-on-each-system).

## The window

- **Menu bar:** File, View, Engine and Help.
- **Toolbar:** Open and Save; the audio status (click it to open the settings); tempo and Tap; zoom. The **Panic** button is at the right end of the menu bar. **File > Recent files** is a fly-out listing the last two projects you opened.
- **Left panel:** your plugins, with a search box and VST3 / CLAP filters. The tabs at the top group them by **Type** (Instruments and Effects), **Developer** (the company that made them) or **Folder** (where they are on disk). Click a group's title to fold or unfold it. Click the star beside a plugin to mark it as a favourite, and tick **Favourites only** (top left) to show just those. **Scan...** is at the top right. Each plugin carries a coloured VST3 or CLAP tag. A **Scan for plugins...** button sits at the bottom.
- **Canvas (middle):** your plugins and wires. Scroll to move around; the zoom buttons (or **Zoom to fit**) change the view.
- **Right panel:** the properties of whatever is selected: a plugin, a wire, or (when nothing is selected) global MIDI learn actions.
- **Status bar:** what is selected, what Rigorous just did, and how many plugins and wires there are.

Both side panels can be resized by dragging the thin bar between them and the canvas (double-click it to reset). The plugin list will not shrink below the width its top row needs.

## Audio and MIDI settings

Open **Engine > Audio and MIDI settings** (or click the audio status in the toolbar).

- **Driver:** Windows has **ASIO** (lowest delay; one program at a time) and **WASAPI** (shares the device). Linux has **Pulse** (PulseAudio and PipeWire; shares the card), **ALSA** (direct to the hardware) and **JACK**. macOS has **CoreAudio**. JACK appears in the list only while a JACK server (or PipeWire's JACK service) is running. Start the server first, then open the settings; Rigorous joins it as the client "Rigorous" and connects to the device's ports, and it uses the server's sample rate and buffer size.
- **Device, sample rate, buffer size:** a smaller buffer means less delay but more risk of crackles. With ASIO the driver may use its own buffer size (set it in your interface's control panel); the toolbar shows the size in use.
- **Use this device's inputs:** turns on an **Audio input** node for the device's input channels.
- **MIDI inputs:** tick each keyboard or controller you want. Each appears as a node on the canvas.
- **MIDI outputs:** tick each synth or other device you want to send MIDI to. Each appears as a node with a MIDI input port; wire any MIDI output port to it (a keyboard, or a plugin that plays notes).

Click **Apply**. If the device can't be opened, the message says why.

## Finding and adding plugins

Click **Scan for plugins...** (left panel, or Engine > Scan for plugins). Rigorous checks the standard folders (see the README) and any you add with **Add folder...**. Every folder in the list has a **Remove** button, including the standard ones. The **Default paths** drop-down puts the standard VST3 folders, the standard CLAP folders, or both, back in the list. Each file is examined in a separate process, with a 30 second limit, so a plugin that crashes or hangs is skipped and listed under "files that failed". Files that haven't changed since the last scan are skipped; tick "Rescan every file" to check everything again.

Add a plugin by dragging it from the list onto the canvas, or by double-clicking it. The plugin's inputs appear on the left of its node and its outputs on the right.

Move a node by dragging its title bar. To move several at once, press on empty canvas and drag a box around them (every node the box touches is selected), then drag any selected node by its title bar. Clicking empty canvas clears the selection.

## Ports and wires

A **port** is any audio or MIDI input or output. Audio ports are amber; MIDI ports are teal, and a MIDI port's dot flashes white whenever a MIDI message arrives at it or leaves it.

- **Make a wire:** press on an output port and drag to an input port. You can also start from an input port and drag to an output port. The target turns green when the wire is allowed and red (with the reason) when it isn't. Hold the mouse over a port to see its name.
- **Plugins with many outputs** (for example a router with 16 stereo outputs): a plugin cannot tell Rigorous which outputs it has switched on, so Rigorous shows the outputs the plugin says are on by default (for a CLAP plugin, its main output). Select the plugin and use **Outputs shown** in the right panel to match the number set in the plugin; wires to outputs you hide are kept. The port lists scroll, and the handle at the bottom-right corner of the box makes the whole box taller or shorter.
- **Plugins that play MIDI** (arpeggiators, sequencers, chord and note effects) have a teal **MIDI** port on the output side too. Wire it to another plugin's MIDI input or to a MIDI output device node. Plugin MIDI output carries notes, polyphonic pressure, controllers, channel pressure, pitch bend and program changes; it is switched off together with the plugin, and Bypass passes the incoming MIDI straight through.
- **Stereo pairs** sit in one box. Drag from anywhere in the box to wire both channels; drag from just the L or R dot (or its label) to wire one channel.
- **Mono ports** can go to a mono port, to either side of a stereo pair, or to the whole pair (the mono signal is sent to both). A whole stereo pair can't go to a single mono port: wire L or R on its own.
- **Select a wire** by clicking it or the small icon in its middle. Press **Delete** to remove the selected wire.

### Wire properties

Select a wire to see its properties on the right.

- **Enabled:** switches the wire on and off. Audio wires fade over about 5 milliseconds, so switching during playback does not click. Switching off a MIDI wire also tells the receiving plugin to release any held notes.
- **MIDI filters** (MIDI wires only): **MIDI channel** (any, or 1-16), **lowest and highest note** (on one line, with a keyboard below whose two handles you can drag; the arrow keys also move a focused handle, and Shift moves an octave), **transpose** (-24 to +24 semitones), and which events to **allow** (program changes, controllers, pitch bend, notes).
- **MIDI monitor / Audio monitor:** opens a separate window. The MIDI monitor lists every event that passes along the wire (after its filters) and has Pause and Clear. The audio monitor shows the last 10 seconds of the audio as a waveform, one lane per channel.
- **MIDI learn:** a trigger for Enable/disable.

## Plugins

Each plugin node has, at the top right, **Power** (turns the plugin off completely: no audio, no MIDI), **Bypass** (passes audio and MIDI straight through) and **Delete** (asks first). At the bottom right is the cog that **opens the plugin's own window** (Windows only for now).

Select a plugin to see, on the right:

- its **name** (type a different name to tell several copies of one plugin apart; clear it to go back to the real name),
- its **parameters**, with a filter box and a slider for each,
- **MIDI learn** for Power, Bypass and Open GUI.

### Plugin windows

Plugin windows are ordinary windows, and a new one always opens in front. By default a window opens where you last had it (positions are saved with the project). Windows opened by a MIDI-learned **Open GUI** trigger can instead open in the middle of the screen: select nothing and tick **Open windows from an Open GUI trigger in the middle of the screen** under MIDI learn. On Windows that is the main monitor; on Linux it is the monitor Rigorous is on (found through the window manager and RandR; if that cannot be told, the whole X11 screen). Whether one can be resized is up to the plugin: some plugins have a fixed-size window. Windows follow your display scaling and re-fit when you move them to a monitor with different scaling. A few plugins (Soundtoys, for example) scale their own window to the screen; Rigorous recognises this when a window would not fit on its monitor and remembers it for that plugin.

On Linux a plugin window is an X11 window (under Wayland it runs through XWayland, which every desktop that runs Electron apps has). Rigorous supplies the timers and event loop that Linux plugins expect from a host. The window manager's close button closes them. Click inside a plugin window before typing into it. Plugin windows are not available yet on macOS.

## MIDI learn

Everywhere you see a **MIDI learn** table you can bind a MIDI control to an action:

- **A plugin:** Power, Bypass, Open GUI.
- **A wire:** Enable/disable.
- **Nothing selected (global):** Set tempo (tap tempo), Close all plugin windows. Right-clicking the **Tap** button also learns tap tempo. The same table has the checkbox that centres windows opened by an Open GUI trigger.

Press **Learn** and move a control on your controller. A window shows what arrived and every way of using it:

- **This device** or **any device**,
- for a controller (CC): **this exact value** (for a button: the value it sends when pressed) or **any value**. Notes ignore velocity: a note trigger fires on every press of that note, since nobody can hit the same velocity on demand,
- an **Any channel** checkbox.

Choose one and press **Use this trigger**. **Listen again** waits for another message; **Cancel** (or Esc) keeps whatever was bound before.

Good to know:

- "Any value" on an on/off action fires once when the value rises to 64 or more, so a button's press and release count as one.
- The same message can be bound to several actions.
- A bound message is **not** passed on to plugins (a bound note won't sound).
- A binding to a device that isn't connected is shown in amber and doesn't fire.
- While the Learn window is open, existing bindings are paused. MIDI clock and other background messages are ignored.

## Saving and opening

- **Ctrl+S** (Cmd+S) saves; **Ctrl+Shift+S** saves under a new name; **Ctrl+O** opens; **Ctrl+N** starts a new project. Rigorous asks before throwing away unsaved changes.
- A `.rigorous` file stores every plugin (format, file, name, power and bypass, window position, and the plugin's **own saved state**, so presets and settings come back exactly), every wire with its filters, positions, tempo, zoom, learned MIDI triggers, and which MIDI input and output devices were on.
- If a plugin isn't installed where the file expects it, it comes back as a placeholder with its wires, and a message says so. Install the plugin and open the file again.
- Early test builds saved `.phproj` files; Rigorous still opens them.

## Tidying up

- **View > Auto layout** arranges the plugins left to right in signal order with room around each one and as few crossed wires as it can manage, then fits the view. It is a one-off command: you can still drag plugins afterwards. It overwrites positions you set by hand, and there is no undo yet.
- **Zoom** with the - and + buttons (25% to 200%); **Zoom to fit** shows every plugin.
- **Panic** (right end of the menu bar) sends "all notes off" to every plugin.

## Keyboard

| Keys | Action |
| --- | --- |
| Ctrl/Cmd+S | Save (add Shift for Save as) |
| Ctrl/Cmd+O | Open |
| Ctrl/Cmd+N | New project |
| Delete | Remove the selected wire |
| Esc | Close a dialog or cancel MIDI learn |

## Troubleshooting

- **No sound:** check that a wire runs from the plugin's output to **Main out**, that neither is powered off or bypassed, and that the wire is enabled. Open an **audio monitor** on the wire to see whether sound reaches it.
- **Delay between a key and the sound:** use a smaller buffer, and on Windows use ASIO.
- **Crackles:** use a larger buffer, close other audio programs, and on Windows with ASIO make sure no other program is using the interface.
- **A plugin is missing from the list:** scan again, and add its folder under Scan for plugins > Add folder. Only VST3 and CLAP plugins appear.
- **A plugin window is the wrong size (Windows):** close it and open it again. Tell us the plugin's name in an issue.
- **The engine stopped:** the status bar says so. Restart Rigorous and send the engine log (Help > Where is the engine log?).
