---
title: Preferences and appearance
order: 15
section: Keeping your work
summary: Every setting in View > Preferences, and how to change how Rigorous looks.
---

Choose **View > Preferences...** to change how Rigorous behaves and looks. Preferences apply to the whole app, so every project uses the same ones. They are saved with the app's settings, not in a project file. **Reset all preferences** puts them all back to how they started. It doesn't delete your plugin tags or any themes you have made.

![The Preferences window](../images/preferences.png)

![The lower part of the Preferences window: Appearance and Housekeeping](../images/preferences-2.png)

## Behaviour

| Setting | Default | What it does |
| --- | --- | --- |
| Confirm before deleting a plugin | On | Asks "Are you sure?" before a plugin is removed. |
| Confirm on exit with unsaved changes | On | Asks whether to save when you close the app with unsaved changes. |
| Reopen the last project on startup | Off | Opens the project you were last working on. |
| Autosave interval | Off | Saves a project that already has a file every 1, 2, 5 or 10 minutes. Untitled projects are never autosaved. |

## Canvas

| Setting | Default | What it does |
| --- | --- | --- |
| Snap plugins to a grid when moving them | Off | Lines nodes up neatly as you drag. |
| Wire style | Curved | **Curved** or **Straight** wires. |
| Show wire chips only on hover or selection | Off | Clears the little round icons off wires until you need one. |
| Default zoom for a new project | 100% | The zoom a blank project starts at. |

## Plugins and windows

| Setting | Default | What it does |
| --- | --- | --- |
| Open windows from an Open GUI trigger centred and full screen | On | A plugin window opened by a [MIDI trigger](triggers.md) appears in the middle of the screen, and full screen if the plugin allows resizing. |
| Remember plugin window positions | On | A plugin window opens where you last had it. |
| Folder for the plugin tag file | The folder Rigorous is in | Where your [plugin tags](tags.md#where-your-tags-are-saved) are saved, as `plugin-tags.json`. Pick a folder that is backed up or shared to keep them safe or use them on another computer. **Use default** goes back to the folder Rigorous is in. |

## MIDI and audio

| Setting | Default | What it does |
| --- | --- | --- |
| Start audio when Rigorous starts | On | Opens your audio device on launch. |
| Reconnect audio and MIDI devices automatically when they come back | On | A device that is unplugged, or drops out for a moment, opens again by itself. See [When a device drops out](audio-and-midi.md#when-a-device-drops-out). |

## Appearance

These change how Rigorous looks.

- **UI scale**: makes everything bigger or smaller. Useful on high-resolution screens or when you're standing a few feet from the screen on stage.
- **Theme**: **dark**, **light**, or **follow the system**. There is more to find here for anyone curious enough to poke around Rigorous.
- **Colour-blind-friendly wire colours**: switches the orange and teal wires to orange and blue, and draws MIDI wires dashed so they differ by more than colour.
- **Reduce motion**: tones down animations.

### Custom themes

Once you have found what is hidden in Rigorous, the **Theme** list is longer and you can make themes of your own. A **Custom themes folder** setting appears below the list. Until then, you won't see it.

A theme is a folder holding a few text files, plus any pictures and fonts it uses. Themes change Rigorous only, never the windows of your plugins.

1. Next to **Custom themes folder**, click **Choose...** and pick an empty folder.
2. Pick a theme you like from the **Theme** list. **Dark** and **Light** can't be copied.
3. Click **Copy this theme here**. The copy appears in your folder, and Rigorous starts using it.
4. Edit the files in the copy's folder, then click **Reload** to see the change.

| Button | What it does |
| --- | --- |
| **Choose...** | Picks the folder. Rigorous adds `How to make a theme.txt` to it and lists the themes it finds. |
| **Stop using** | Forgets the folder. Nothing in it is deleted. |
| **Copy this theme here** | Copies the theme in use into your folder, as a starting point. The themes that come with Rigorous are never changed. |
| **Reload** | Reads the folder again, so changes show without a restart. |
| **How to make a theme** | Shows the instructions: colours, pictures, fonts and the parts of the window. |

To add a theme someone has sent you, unzip it into your folder and click **Reload**. A theme can't run programs or load anything from the internet.

If something goes wrong:

- **A theme isn't in the list**: a message below the folder says which one was left out and why.
- **A theme makes Rigorous impossible to use**: press **Ctrl+Alt+D** to go back to Dark. **Ctrl+Alt+Shift+D** does the same, for Linux desktops that use the first one themselves.
- **The folder isn't available**, because a drive is unplugged for example: Rigorous uses Dark and tells you. Your theme comes back when the folder does.

## Housekeeping

- **Rescan for plugins on startup** (off): checks your plugin folders every time Rigorous starts, so new plugins are there at once.
- **Number of recent files kept** (10): how many projects are listed in **File > Recent files**.
- **Keep old engine logs for** (14 days): how long the [engine log](troubleshooting.md#the-engine-log) of each earlier run is kept. Older ones are deleted when Rigorous starts. Choose **Do not keep them** to keep only the current one.

## Other ways to change the layout

- **Side panels**: drag the thin bars to resize them (double-click to reset), or use the arrow buttons at the canvas corners to hide them. See [The Rigorous window](window.md).
- **Zoom**: see [Layout and zoom](layout.md).
