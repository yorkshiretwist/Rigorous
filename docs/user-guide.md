# Rigorous user guide

This guide walks through Rigorous from first start to a saved, wired-up rig. For what each system supports, see the table in the [README](../README.md#what-works-on-each-system). **macOS is untested** (the author has no Mac), so anything this guide says about macOS describes what the code is meant to do, not something that has been seen working.

## The window

- **Menu bar:** File, View, Engine and Help.
- **Toolbar:** Open and Save; the audio status (click it to open the settings); tempo and Tap; zoom. The **Panic** button is at the right end of the menu bar. **File > Recent files** is a fly-out listing the projects you opened most recently (10 by default; change it in Preferences).
- **Left panel:** your plugins, with a search box and VST3 / CLAP filters (and an LV2 filter on Linux). The tabs at the top group them by **Type** (Instruments and Effects), **Developer** (the company that made them) or **Folder** (where they are on disk). Click a group's title to fold or unfold it. Click the star beside a plugin to mark it as a favourite, and tick **Favourites only** (top left) to show just those. **Scan...** is at the top right. Each plugin carries a coloured VST3, CLAP or LV2 tag. A **Scan for plugins...** button sits at the bottom.
- **Canvas (middle):** your plugins and wires. Scroll to move around; the zoom buttons (or **Zoom to fit**) change the view.
- **Right panel:** the properties of whatever is selected: a plugin, a wire, or (when nothing is selected) global MIDI trigger actions.
- **Status bar:** what is selected, what Rigorous just did, and how many plugins and wires there are.

![The Rigorous window: plugins wired on the canvas, a MIDI wire selected (its properties are on the right) and an audio monitor open on Main out](images/canvas.png)

Both side panels can be resized by dragging the thin bar between them and the canvas (double-click it to reset). The small arrow buttons at the top corners of the canvas hide and show the plugin list and the right panel, to give the canvas more room. The plugin list will not shrink below the width its top row needs.

## Audio and MIDI settings

Open **Engine > Audio and MIDI settings** (or click the audio status in the toolbar).

- **Driver:** Windows has **ASIO** (lowest delay; one program at a time) and **WASAPI** (shares the device). Linux has **Pulse** (PulseAudio and PipeWire; shares the card), **ALSA** (direct to the hardware) and **JACK**. macOS has **CoreAudio**. JACK appears in the list only while a JACK server (or PipeWire's JACK service) is running. Start the server first, then open the settings; Rigorous joins it as the client "Rigorous" and connects to the device's ports, and it uses the server's sample rate and buffer size.
- **Device, sample rate, buffer size:** a smaller buffer means less delay but more risk of crackles. With ASIO the driver may use its own buffer size (set it in your interface's control panel); the toolbar shows the size in use.
- **Use this device's inputs:** turns on an **Audio input** node for the device's input channels.
- **MIDI inputs:** tick each keyboard or controller you want. Every MIDI device has a node on the canvas: devices that are switched off, or unplugged, are greyed out (with "Off" or "Not connected" on them) and keep their wires. The **Power** button on a device node switches it on or off; a device you switched on opens again by itself when it is plugged back in. Power on **Main out** stops or starts audio, and on **Audio input** turns the input on or off.
- **MIDI outputs:** tick each synth or other device you want to send MIDI to. Each appears as a node with a MIDI input port; wire any MIDI output port to it (a keyboard, or a plugin that plays notes).

Click **Apply**. If the device can't be opened, the message says why.

### Which device panes are shown

The audio input and output of the selected audio device are always on the canvas. A MIDI input or output has a pane only while it is enabled in **Engine > Audio and MIDI settings**; a disabled device that still has wires keeps its pane so the wires are not lost.

## Finding and adding plugins

Click **Scan for plugins...** (left panel, or Engine > Scan for plugins). Rigorous checks the standard folders (see the README) and any you add with **Add folder...**. Every folder in the list has a **Remove** button, including the standard ones. The **Default paths** drop-down puts the standard VST3 folders, the standard CLAP folders (on Linux, the standard LV2 folders too), or all of them, back in the list. LV2 plugins are folders ending in `.lv2` (a *bundle*, which can hold several plugins); on Linux Rigorous also looks in the folders in your `LV2_PATH`. Each file is examined in a separate process, with a 30 second limit, so a plugin that crashes or hangs is skipped and listed under "files that failed". Files that haven't changed since the last scan are skipped; tick "Rescan every file" to check everything again.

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

### Changing where a wire goes

Select a wire and a dot appears at each end. Drag the start dot to another output, or the end dot to another input, and release on a valid port. Only the source or target changes: the wire keeps its MIDI filter, enable switch and MIDI triggers. Release anywhere else to leave it as it was.

### Wire properties

Select a wire to see its properties on the right.

![The properties of a selected MIDI wire: Enabled, the monitor button, channel, lowest and highest note with the keyboard, transpose, the events to allow, and the Enable/disable trigger](images/wire-properties.png)

- **Enabled:** switches the wire on and off. Audio wires fade over about 5 milliseconds, so switching during playback does not click. Switching off a MIDI wire also tells the receiving plugin to release any held notes.
- **MIDI filters** (MIDI wires only): **MIDI channel** (any, or 1-16), **lowest and highest note** (on one line, with a keyboard below whose two handles you can drag; the arrow keys also move a focused handle, and Shift moves an octave), **transpose** (-24 to +24 semitones), and which events to **allow** (program changes, controllers, pitch bend, notes).
- **MIDI monitor / Audio monitor:** opens a separate window (the button at the top right of the properties). The MIDI monitor lists every event that passes along the wire (after its filters) with its time, type, channel and data, and has Pause and Clear. The audio monitor shows the last 10 seconds of the audio as a waveform, one lane per channel, with a level meter for each channel on the right (in dB, with a line that holds the recent peak). Both are windows of their own (not panels inside the Rigorous window), so they can be moved to any position and any monitor, outside the Rigorous window, and resized. Each remembers where it was the last time it was open.
- **Monitoring a device:** the **Audio input**, **Main out** and MIDI device nodes have the same monitor button (the small screen icon at the top right of the node), so you can watch what a device sends or receives even when nothing is wired to it. The audio monitor on **Main out** shows one lane and meter for each output channel (four in the first picture above).
- **Gain** (audio wires): a slider from -inf up to +12 dB, 0 dB (unchanged) being the default; double-click it to reset. The wire's audio monitor window has the same slider, vertical, on its right.
- **MIDI triggers:** the cog sets triggers for Enable/disable and, on an audio wire, Gain. A controller or pitch bend on "any value" sets the gain along the slider's curve; any other trigger mutes the wire or restores its gain.

## Plugins

Each plugin node has, at the top right, **Power** (turns the plugin off completely: no audio, no MIDI), **Bypass** (passes audio and MIDI straight through) and **Delete** (asks first). At the bottom right is the cog that **opens the plugin's own window** (Windows and Linux; not yet on macOS).

Select a plugin to see, on the right:

- its **name** (type a different name to tell several copies of one plugin apart; clear it to go back to the real name),
- a **Duplicate plugin** button, which adds a copy of the plugin: it has the same settings and state, the same power and bypass, a numbered name ("Name (2)", then "Name (3)"), and the same wires as the original, both into and out of it. The copy appears just below the original and is selected. MIDI triggers are not copied, because two plugins answering one controller is rarely what you want,
- its **parameters**, with a filter box and a slider for each (Power and Bypass first, as switches),
- **MIDI triggers** for Open GUI, and for Power, Bypass and every parameter (a cog on each row).

### Plugin windows

Plugin windows are ordinary windows, and a new one always opens in front. By default a window opens where you last had it (positions are saved with the project). Windows opened by a MIDI-learned **Open GUI** trigger can instead open in the middle of the screen: turn on **Open windows from an Open GUI trigger centred and full screen** in **View > Preferences** (it is on by default). On Windows that is the main monitor; on Linux it is the monitor Rigorous is on (found through the window manager and RandR; if that cannot be told, the whole X11 screen). Whether one can be resized is up to the plugin: some plugins have a fixed-size window. Windows follow your display scaling and re-fit when you move them to a monitor with different scaling. A few plugins (Soundtoys, for example) scale their own window to the screen; Rigorous recognises this when a window would not fit on its monitor and remembers it for that plugin.

On Linux a plugin window is an X11 window (under Wayland it runs through XWayland, which every desktop that runs Electron apps has). Rigorous supplies the timers and event loop that Linux plugins expect from a host. The window manager's close button closes them. Click inside a plugin window before typing into it. Plugin windows are not available yet on macOS.

**LV2 plugins** (Linux) have a window when they provide an X11 interface, which most plugins from the LV2 community do, a GTK 2 or GTK 3 interface, or an **external** interface (the KXStudio `external-ui` extension, which Yoshimi uses). An external window is created by the plugin itself, as a window of its own that you can put anywhere, on any monitor; Rigorous shows it, keeps it running and closes it with the plugin window button, and the plugin can also close it itself. A GTK window is shown by a small helper program that Rigorous starts (`rigorous-lv2-ui-gtk3` or `rigorous-lv2-ui-gtk2`, installed next to Rigorous); it needs the GTK 2 or GTK 3 libraries on your computer, which a desktop with GTK programs already has. Because the helper is a separate program, a window that crashes cannot take Rigorous down: its window just closes. Plugins whose window needs access to the plugin's own memory (the `instance-access` feature), and plugins whose interface uses Qt, have no window yet: their parameters still show in the right panel, so you can play and automate them, but you cannot open their own editor. An LV2 plugin's parameters are its control ports; plugins that keep their settings in other ways (for example sample paths) save them in the project like any other plugin.

## MIDI triggers

A **trigger** is a MIDI message that does something. An action or parameter can have **any number of triggers**, and one message can be a trigger for several actions or parameters.

Next to each of these there is a **cog** button: grey when there are no triggers, coloured when there are some. Click it to open the window for that action or parameter, which lists its triggers (each with a **Delete** button) and has **Learn a new trigger**.

![The MIDI triggers window for a plugin's Bypass: one trigger with its source, channel, event, controller number, behaviour and value, and the Learn a new trigger and Add manually buttons](images/triggers.png)

- **A plugin:** Power, Bypass and every parameter in the Parameters list (Power and Bypass are the first two entries and always show the plugin's state in Rigorous; the plugin's own Bypass parameter is replaced by them), and Open GUI.
- **A wire:** Enable/disable.
- **Nothing selected (global):** Set tempo (tap tempo), Close all plugin windows. Right-clicking the **Tap** button, or the Power, Bypass and plugin window buttons, also opens their triggers. The option that opens windows from an Open GUI trigger centred on the monitor Rigorous is on, and full screen when the plugin lets its window be resized, is in **View > Preferences** (on by default).

**View > Performance** (shown on the right of the picture below, beside a MIDI monitor) opens a window of its own (like the monitors, it can sit on any monitor), updated every second, with the CPU and memory use of Rigorous: the interface (broken down by process), the audio engine, and the total. CPU is a percentage of one core (100% is one core fully busy). Below that is the **audio processing load**, the share of real time the audio callback spends working (near 100% means crackles), and the **processing time of each plugin**. Plugins run inside the audio engine, so per-plugin memory cannot be separated from the engine's and is not shown; time a plugin spends drawing its own window is not counted.

![A MIDI monitor listing notes and controller changes on a wire, and the Performance window showing CPU, memory, audio processing load and per-plugin time](images/canvas2.png)

**View > MIDI triggers** lists every trigger in the project. It is read-only: **Edit** closes the list and opens the window for that action or parameter.

Press **Learn a new trigger** and move a control on your controller. A window shows what arrived and every way of using it:

- **This device** or **any device**,
- for a controller (CC): **this exact value** (for a button: the value it sends when pressed) or **any value**. Notes ignore velocity: a note trigger fires on every press of that note, since nobody can hit the same velocity on demand,
- an **Any channel** checkbox.

Choose one and press **Use this trigger**. **Listen again** waits for another message; **Cancel** (or Esc) adds nothing.

**Add manually** adds a trigger without a controller. Choose the source (any device or a named one, including one that is not plugged in), the channel and the event; only the fields that matter for that event appear (a note or program number; for a controller, its number and value). For Power, Bypass, Open GUI (open and close values) and wire Enable/disable with a controller, first choose a behaviour: **Toggle** (one value) or **On and Off values** (one controller number with an **On value** that turns it on and an **Off value** that turns it off; "Any" on one of them means every other value). Unlike a toggle, they set the state, so pressing On twice leaves it on.

**Every trigger can be edited in place** in its window: change the source, channel, event, number or value. For Power, Bypass, Open GUI and Enable, a controller shows its **Behaviour**: switch it between Toggle and On and Off values, and an On/Off pair is one row with its two values (other events have an Action choice of toggle, on or off). A good way to work is to learn a trigger and then tweak it. Changes apply at once; a change that would duplicate another trigger is refused.

What a trigger does:

- On an action, Power, Bypass or a parameter that is an on/off switch: it fires once. "Any value" fires when the value rises to 64 or more, so a button's press and release count as one.
- On a plugin parameter, a controller (CC) or pitch bend on **any value** sets the parameter to the value it sends (0 to 127 is the full range). Any other trigger flips the parameter between 0 and 1.

Good to know:

- A message that is a trigger is **still passed on**: monitors, port dots and wires see every message, and a plugin wired to the device will also receive a note that is a trigger. To stop that, use the wire's MIDI filters.
- A trigger for a device that isn't connected is shown in amber and doesn't fire.
- While the learn window is open, existing triggers are paused. MIDI clock and other background messages are ignored.

## If a plugin crashes

Plugins run inside Rigorous's audio engine, so a plugin that crashes takes the engine down with it. Rigorous notices, starts a new engine, and rebuilds your project in it:

- the plugin that crashed is **switched off and left on the canvas as an unavailable plugin** ("Crashed: switched off"), with its wires and its last saved settings, so the rest of your rig carries on;
- a message says which plugin it was (when the engine could tell), and the engine log (Help > Where is the engine log?) has the details;
- the project is marked as changed. **Save it** to keep the recovered version. To try the crashed plugin again, restart Rigorous and open the project, or delete it;
- settings you changed *inside a plugin window* in the last half minute may be lost, because plugin settings are copied in the background, not continuously. Everything you did in Rigorous itself (wires, names, positions, power) is kept;
- a plugin that crashes while it is loading is left out of the project for the rest of that session.

Audio stops for a few seconds while this happens. If the engine stops three times in a minute, Rigorous stops restarting it and asks you to restart the app; the recovery copy of your project is still offered next time. Rigorous cannot rescue a plugin that freezes without crashing.

## Saving and opening

- **Ctrl+S** (Cmd+S) saves; **Ctrl+Shift+S** saves under a new name; **Ctrl+O** opens; **Ctrl+N** starts a new project. Rigorous asks before throwing away unsaved changes.
- **Double-click a `.rigo` file** (or pass it on the command line) to open it. If Rigorous is already running, the file opens in that window instead of starting a second copy.
- A `.rigo` file stores every plugin (format, file, name, power and bypass, window position, and the plugin's **own saved state**, so presets and settings come back exactly), every wire with its filters, positions, tempo, zoom, learned MIDI triggers, and which MIDI input and output devices were on.
- If a plugin isn't installed where the file expects it, it comes back as a placeholder with its wires, and a message says so. Install the plugin and open the file again.
- While Rigorous runs it keeps a recovery copy of the open project (about every 30 seconds, when something changed). If Rigorous ends without closing normally, it offers to recover that copy the next time it starts. See also [If a plugin crashes](#if-a-plugin-crashes).

## Tidying up

- **View > Auto layout** arranges the nodes left to right with room around each one and as few crossed wires as it can manage, then fits the view. Input devices (audio and MIDI) are always the left-hand column, output devices the right-hand column (even when disabled or unwired), and plugins fill the columns between in signal order. It is a one-off command: you can still drag plugins afterwards. It overwrites positions you set by hand, and there is no undo yet.
- **Zoom** with the - and + buttons (25% to 200%); **Zoom to fit** shows every plugin.
- **Panic** (right end of the menu bar) sends "all notes off" to every plugin.

## Keyboard

| Keys | Action |
| --- | --- |
| Ctrl/Cmd+S | Save (add Shift for Save as) |
| Ctrl/Cmd+O | Open |
| Ctrl/Cmd+N | New project |
| Alt+F, V, E, H | Open the File, View, Engine or Help menu (the letters are underlined while Alt is held). Arrow keys move around the menus; Right opens the Recent files fly-out |
| Alt+S | Go to the plugin search box |
| Alt+P | Select the Panic button (press Enter or Space to send it) |
| Delete | Remove the selected wire |
| Esc | Close a dialog, cancel MIDI learn, or close the plugin window that has the focus (a plugin that wants Escape for itself, for example to cancel a text edit, will close its window instead) |

## Preferences

![The Preferences window, showing the Behaviour, Canvas, Plugins and windows, and MIDI and audio sections (scroll for Appearance and Housekeeping)](images/preferences.png)

**View > Preferences** holds the options that apply to the whole app. They are saved with the app settings, not in a project, so every project uses the same ones. **Reset all preferences** puts them all back to their defaults.

- **Behaviour:** confirm before deleting a plugin (on); confirm on exit with unsaved changes (on); reopen the last project on startup (off); autosave interval (off; saves only projects that already have a file).
- **Canvas:** snap plugins to a grid (off); wire style, curved or straight; show wire chips only on hover or selection (off); default zoom for a new project (100%).
- **Plugins and windows:** open windows from an Open GUI trigger centred and full screen (on); remember plugin window positions (on).
- **MIDI and audio:** start audio when Rigorous starts (on); reconnect MIDI devices automatically when plugged back in (on; checked when the window is focused).
- **Appearance:** UI scale; theme (dark, light or follow the system); colour-blind-friendly wire colours (orange and blue, MIDI wires dashed); reduce motion.
- **Housekeeping:** rescan for plugins on startup (off); number of recent files kept (10).

## Troubleshooting

- **No sound:** check that a wire runs from the plugin's output to **Main out**, that neither is powered off or bypassed, and that the wire is enabled. Open an **audio monitor** on the wire to see whether sound reaches it.
- **Delay between a key and the sound:** use a smaller buffer, and on Windows use ASIO.
- **Crackles:** use a larger buffer, close other audio programs, and on Windows with ASIO make sure no other program is using the interface.
- **A plugin is missing from the list:** scan again, and add its folder under Scan for plugins > Add folder. Only VST3 and CLAP plugins appear (and LV2 on Linux). For LV2, add the folder that *contains* the `.lv2` folders.
- **A plugin window is the wrong size (Windows):** close it and open it again. Tell us the plugin's name in an issue.
- **The engine stopped:** the status bar says so. Restart Rigorous and send the engine log (Help > Where is the engine log?).
