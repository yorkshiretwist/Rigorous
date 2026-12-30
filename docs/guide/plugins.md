---
title: Plugins - scanning and browsing
order: 5
section: Setting up
summary: Let Rigorous find your plugins, then organise, filter, search and favourite them.
---

The **plugin list** on the left holds every plugin Rigorous knows about. This page explains how plugins get into the list and how to find the one you want.

![The plugin list](../images/plugin-list.png)

## Scanning for plugins

Click **Scan...** (top of the list), or choose **Engine > Scan for plugins...**. The first time you run Rigorous it offers to scan for you.

![The Scan for plugins window with the default folders](../images/scan.png)

- Rigorous looks in the **standard plugin folders** for your system (listed below) plus any folder you add with **Add folder...**.
- Every folder in the list has a **Remove** button, including the standard ones. The **Add default paths...** drop-down puts the standard VST3 folders, the standard CLAP folders (on Linux, the LV2 folders too), or all of them, back in the list.
- Tick **Rescan every file** to re-check everything. Without it, files that haven't changed since the last scan are skipped, which is much faster.
- Press **Scan**. A progress bar shows how it's going.

Each file is examined in a **separate process** with a 30-second limit, so a plugin that crashes or hangs is skipped (and listed under "files that could not be read") rather than taking Rigorous down.

### Where Rigorous looks

| System | VST3 | CLAP | LV2 |
| --- | --- | --- | --- |
| Windows | `C:\Program Files\Common Files\VST3`, `%LOCALAPPDATA%\Programs\Common\VST3` | `C:\Program Files\Common Files\CLAP`, `%LOCALAPPDATA%\Programs\Common\CLAP` | not supported |
| macOS | `/Library/Audio/Plug-Ins/VST3`, `~/Library/Audio/Plug-Ins/VST3` | `/Library/Audio/Plug-Ins/CLAP`, `~/Library/Audio/Plug-Ins/CLAP` | not supported |
| Linux | `~/.vst3`, `/usr/lib/vst3`, `/usr/local/lib/vst3` | `~/.clap`, `/usr/lib/clap`, `/usr/local/lib/clap` | `~/.lv2`, `/usr/lib/lv2`, `/usr/local/lib/lv2`, `/usr/lib64/lv2`, and every folder in your `LV2_PATH` |

LV2 plugins are **folders** ending in `.lv2` (a *bundle*, which can hold several plugins). If yours live elsewhere, add the folder that *contains* them.

> **Tip:** You can have Rigorous rescan for new plugins every time it starts. Look for it in [Preferences](preferences.md) under *Housekeeping*.

## Browsing the list

### Group by tag, developer or folder, or show recent plugins

The four tabs at the top of the list change how plugins are shown.

- **Recent**: the plugins you have added to the canvas, with the one you added last at the top. It's a quick way back to the plugins you are using at the moment. Adding a plugin again moves it back to the top, and the list is empty until you add your first plugin.
- **Tag**: what they do, such as *Reverb*, *Delay* or *Synth*. A plugin with two tags is in both groups. Everything that makes sound from notes is under *Instrument*. See [Plugin tags](tags.md).
- **Developer**: the company or person who made them.
- **Folder**: where the files are on disk.

![The plugin list grouped by developer](../images/plugin-list-developer.png)

Click a group's title to fold or unfold it.

### Search and filters

Type in the **Search names or tags** box to narrow the list as you type. It looks at names, developers and tags. (Press **Alt+S** to jump to the box.) The **All / VST3 / CLAP** chips (and **LV2** on Linux) show only one format. Each plugin has a coloured label showing its format. **+ Tag** shows only plugins with a [tag](tags.md#finding-plugins-by-tag) you choose.

![Searching the plugin list for "odin"](../images/plugin-list-search.png)

### Favourites

Click the **star** beside a plugin to mark it as a favourite. Tick **Favourites only** at the top left to show just those. It's a good way to keep a short list of the plugins you actually use out of hundreds.

### Tags

Rigorous tags most plugins by itself. **Right-click** a plugin to change its tags or add your own. See [Plugin tags](tags.md).

## Adding a plugin to your graph

**Drag** a plugin from the list onto the canvas, or **double-click** it. A node appears on the canvas. See [Creating a graph](graph.md).

> **Note:** Rigorous 0.2.0 supports **VST3** and **CLAP** plugins on all systems and **LV2** on Linux. It doesn't support the older VST2 format or Apple's AU format.
