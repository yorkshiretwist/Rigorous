---
title: Plugin windows and parameters
order: 9
section: Building your rig
summary: Open a plugin's own control panel, or adjust it from the parameters list.
---

There are two ways to change a plugin's settings: through its **own window**, and through the **parameters list** in Rigorous's right-hand panel.

## Plugin windows

Most plugins come with their own control panel (often called the plugin's **GUI**, or *editor*): knobs, keys, graphs, preset menus. Open it with the **cog button** at the bottom right of the plugin's node, or the cog next to the name in the properties panel.

![The buttons on a plugin node, including the cog that opens its window](../images/plugin-node-buttons.png)

Good to know:

- Plugin windows are **ordinary windows**. A new one always opens in front. You can move and resize them (if the plugin allows) and put them on other monitors.
- By default a window **opens where you last had it**. Positions are saved with the project. (Turn this off in [Preferences](preferences.md).)
- Windows follow your **display scaling** and re-fit when you drag them to a monitor with a different scale.
- Whether a window can be resized is up to the plugin. Some have a fixed size.
- Windows opened by a [MIDI trigger](triggers.md) can open **centred on screen**, and full screen when the plugin lets it be resized. This is handy on stage. It is on by default; see [Preferences](preferences.md).
- **Esc** closes the plugin window that has the focus. (A plugin that wants Escape for itself, to cancel a text edit for example, will close its window instead.)
- On Linux, click inside a plugin window before typing into it.
- **Engine > Close all plugin windows** closes them all at once. It can have a [global MIDI trigger](triggers.md#global-triggers).

> **Careful:** Plugin windows are **not yet available on macOS**. There you adjust plugins from the parameters list instead.

Plugins whose window can't be shown (some LV2 plugins on Linux, for example those with a Qt interface) still show their parameters in the right-hand panel.

## The parameters list

Select a plugin, and its **parameters** are listed in the properties panel. Click **Parameters** to unfold the list.

![The parameters list of a synth plugin](../images/plugin-params.png)

- The **filter box** narrows a long list as you type ("cutoff", "reverb"...).
- **Power** and **Bypass** come first, as switches.
- Every other parameter has a **slider** and shows its current value. Move the slider and you hear the change at once.
- Each row has a **cog** for [MIDI triggers](triggers.md#triggers-for-plugins), so you can control that parameter from a knob or pedal.
- Changes you make in the plugin's own window show up in the list, and vice versa.

> **Tip:** Plugins can have hundreds of parameters. Use the filter box to find the one you want, then give it a MIDI trigger to put it under your fingers.

## Saving settings

Rigorous saves each plugin's **complete state**, including its presets and anything you've changed, in your project file. When you reopen the project the plugin sounds exactly as you left it. See [Saving and loading](files.md).
