---
title: The Rigorous window
order: 3
section: Start here
summary: A tour of the screen: menus, toolbar, plugin list, canvas, properties panel and status bar.
---

Here is the whole window, with each area labelled below.

![The Rigorous window](../images/window.png)

| Area | Where | What it does |
| --- | --- | --- |
| **Menu bar** | Top left | File, View, Engine and Help menus. The red **Panic** button is at the far right. |
| **Toolbar** | Below the menus | Open and Save, the audio status, tempo, and zoom. |
| **Plugin list** | Left | Every plugin Rigorous found. Drag from here onto the canvas. |
| **Canvas** | Middle | Your plugins and the wires between them. |
| **Properties panel** | Right | Details and settings for whatever is selected. |
| **Status bar** | Bottom | What just happened, and a list of recent messages. |

## The menus

### File

![The File menu: New project, Open, Save, Save as, Recent files and Exit](../images/menu-file.png)

New, open, save, **Recent files** (a fly-out of the projects you opened most recently) and exit. See [Saving and loading](files.md).

### View

![The View menu: Auto layout, Zoom to fit, MIDI triggers, Performance, Plugin tags and Preferences](../images/menu-view.png)

- **Auto layout** and **Zoom to fit**: see [Layout and zoom](layout.md).
- **MIDI triggers...**: a list of every trigger in your project. See [MIDI triggers](triggers.md).
- **Performance...**: how hard Rigorous and each plugin is working. See [Monitors and performance](monitors.md).
- **Plugin tags...**: every tag, with import and export. See [Plugin tags](tags.md).
- **Preferences...**: see [Preferences and appearance](preferences.md).

### Engine

![The Engine menu: Audio and MIDI settings, Scan for plugins, Close all plugin windows and Panic](../images/menu-engine.png)

- **Audio and MIDI settings...**: see [Audio and MIDI devices](audio-and-midi.md).
- **Scan for plugins...**: see [Plugins](plugins.md).
- **Close all plugin windows** and **Panic (all notes off)**.

### Help

![The Help menu: Documentation, GitHub repository, View engine log and About Rigorous](../images/menu-help.png)

- **Documentation** opens this site in your web browser.
- **GitHub repository** opens the project's home, where you can download new versions and report problems.
- **View engine log...** shows Rigorous's log, which is useful if you need to report a problem. See [Troubleshooting](troubleshooting.md#the-engine-log).
- **About Rigorous** shows the version, and perhaps more.

> **Tip:** You can open any menu from the keyboard: hold **Alt** and press **F**, **V**, **E** or **H**. The underlined letters show which key does what. Use the arrow keys to move around.

## The toolbar

![The toolbar: Open, Save, the audio status, Tempo and Tap, and the zoom controls](../images/toolbar.png)

From left to right:

- **Open** and **Save**.
- **Audio status**: shows your audio driver, device, sample rate, buffer size and the delay (latency) that buffer causes. A green dot means audio is running. Click it to open the [audio settings](audio-and-midi.md).
- **Tempo** and **Tap**: see [Tempo](tempo.md).
- **Zoom** (`−`, `+`) and **Zoom to fit**: see [Layout and zoom](layout.md).

## The side panels

Both side panels can be **resized** by dragging the thin bar between them and the canvas. Double-click the bar to put it back. The small arrow buttons at the top corners of the canvas **hide and show** the plugin list and the properties panel, which gives the canvas more room. The plugin list won't shrink below the width its top row needs.

## The status bar

The bar along the bottom shows the latest message and when it appeared. Most say what Rigorous has just done ("All notes off sent to every plugin", for example).

A message that needs your attention has a coloured label at the left, which pulses twice:

- **Green**: good news, such as a device that has been connected again.
- **Orange**: a warning, such as an audio glitch or a device that was disconnected.
- **Red**: something failed.

A labelled message stays for at least 8 seconds unless another labelled one replaces it. While Rigorous is waiting for a disconnected audio device, that message comes back after any others until the device returns.

Click **Recent messages** at the right end to see the last 50 messages, newest first. Click elsewhere or press **Escape** to close the list. It is emptied when you close Rigorous.

If you turn on **Reduce motion** in **Preferences**, the labels don't pulse.
