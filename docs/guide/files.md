---
title: Saving and loading
order: 14
section: Keeping your work
summary: Save your rig as a .rigo file, open it again, and recover from a crash.
---

Everything about your setup is stored in a **project file** with the extension **`.rigo`**. ([Plugin tags](tags.md#where-your-tags-are-saved) and [preferences](preferences.md) are kept separately, because every project uses the same ones.)

![The File menu](../images/menu-file.png)

## Saving

- **File > Save** (**Ctrl+S**, or **Cmd+S** on a Mac), or the **Save** button on the toolbar. The first time, you choose a name and a place.
- **File > Save as...** (**Ctrl+Shift+S**) saves a copy under a new name.
- An asterisk (*) in the window title means there are **unsaved changes**.

Rigorous asks before throwing away unsaved changes: when you start a new project, open another, or close the app. (You can turn the close-time question off in [Preferences](preferences.md).)

### What's in a project file

- **Every plugin**: its format, file, name, power and bypass, its window position, and its **own complete saved state**, so presets and settings come back exactly.
- **Every wire**, with its filters and its gain.
- **Positions** of all nodes, the **zoom and scroll** position, and the **tempo**.
- **MIDI triggers** you've set up.
- Which **MIDI input and output devices** were switched on.

## Opening

- **File > Open...** (**Ctrl+O**) or the **Open** button.
- **File > Recent files** is a fly-out listing the projects you opened most recently (10 by default; change the number in [Preferences](preferences.md)). Press the **Right** arrow key to open the fly-out from the keyboard.
- **Double-click a `.rigo` file** in your file explorer. If Rigorous is already running, the file opens in that window instead of starting a second copy.
- **File > New project** (**Ctrl+N**) starts from a blank canvas.

> **Tip:** Rigorous can **reopen the last project automatically** when it starts. Turn on **Reopen the last project on startup** in [Preferences](preferences.md).

### Moving a project to another computer

If a project uses a plugin that isn't installed where the file expects it, that plugin **comes back as a placeholder**, with all its wires, and a message tells you. Install the plugin, scan, and open the file again. Likewise a MIDI device that isn't plugged in shows as "Not connected". Its wires wait for it.

## Autosave and recovery

- **Autosave** (off by default) saves a project that already has a file every 1, 2, 5 or 10 minutes. Untitled projects are never autosaved. See [Preferences](preferences.md).
- Separately, while Rigorous runs it keeps a **recovery copy** of the open project (about every 30 seconds, when something has changed). If Rigorous ends without closing normally, for example in a power cut, it **offers to recover that copy** the next time it starts.

## Keeping your project tidy

A `.rigo` file is plain text (JSON), so it works well with version control or file sync. Plugin state is stored inside it, so there is nothing else to copy around. Just remember that the plugins themselves must be installed on the computer you open it on.
