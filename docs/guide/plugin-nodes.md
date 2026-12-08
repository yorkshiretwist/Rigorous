---
title: Managing plugins in your graph
order: 8
section: Building your rig
summary: Power, bypass, rename, duplicate and delete plugins, and what to do if one crashes.
---

Select a plugin by clicking its title bar. Its properties appear in the panel on the right.

![The properties of a selected plugin](../images/plugin-props.png)

## The node buttons

![The buttons along the top of a plugin node](../images/plugin-node-buttons.png)

| Button | What it does |
| --- | --- |
| **Power** | Turns the plugin completely off: no audio, no MIDI. Its node is greyed out, and it uses almost no processor time. Good for plugins you want to keep in your graph but aren't using right now. |
| **Bypass** | Passes sound straight through as if the plugin wasn't there, so you can hear the difference. MIDI passes through too. |
| **Delete (×)** | Removes the plugin and its wires. Rigorous asks first, unless you've turned that off. |

Power and Bypass also appear as switches at the top of the **Parameters** list, and you can control both with [MIDI triggers](triggers.md#triggers-for-plugins).

## Renaming and duplicating

- **Rename:** type in the name box at the top of the properties panel. This is handy for telling several copies of one plugin apart ("Lead synth", "Pad"). Clear the box to go back to the plugin's real name.
- **Duplicate plugin:** adds a copy with the same settings and state, the same power and bypass, a numbered name ("Name (2)") and the **same wires** as the original, both into and out of it. The copy appears just below the original and is selected. MIDI triggers are *not* copied, since two plugins answering the same knob is rarely what you want.

## The plugin's parameters and window

The panel also has the plugin's **parameters** and a button to open its own **window**. See [Plugin windows and parameters](plugin-windows.md). Next to the name there is a cog that opens the plugin window, and beside **Open GUI** under *MIDI triggers* you can set a trigger to open it.

## When a plugin is missing

If you open a project that uses a plugin you haven't installed, the plugin stays on the canvas as a **placeholder**, marked **Missing: not installed**, with all its wires and settings kept. Install the plugin, rescan, and open the project again.

## When a plugin crashes

Plugins are third-party software, and now and then one misbehaves. Plugins run inside Rigorous's **audio engine**, so a crashing plugin takes the engine down with it, but **Rigorous itself stays running**.

![The "A plugin crashed" message](../images/crash-engine.png)

When the engine stops unexpectedly, Rigorous:

1. Notices straight away and **starts a new engine**.
2. **Rebuilds your project** in it.
3. Switches the plugin that crashed **off** and leaves it on the canvas, marked **Crashed: switched off**, with its wires and its last saved settings, so the rest of your rig carries on.
4. Shows a message saying which plugin it was (when the engine could tell).
5. Marks your project as changed.

What you should do:

- **Save your project** to keep the recovered version.
- To try the crashed plugin again, **restart Rigorous** and open the project, or just delete the plugin.
- Settings you changed **inside a plugin's own window** in the last half minute may be lost, because those are copied in the background rather than continuously. Everything you did in Rigorous itself (wires, positions, power, bypass) is safe.
- A plugin that crashes **while loading** is left out of the project for the rest of that session.
- Check the [engine log](troubleshooting.md#the-engine-log) for the details, and please report the plugin's name and format in a [GitHub issue](https://github.com/yorkshiretwist/Rigorous/issues/new/choose), so it can be looked into.

Audio stops for a few seconds while this happens.

> **Careful:** If the engine stops **three times in a minute**, Rigorous stops restarting it, to avoid a loop, and asks you to restart the app. Your project was backed up automatically, and Rigorous offers to recover it when it starts again.

## Crash recovery for Rigorous itself

While Rigorous runs, it keeps a **recovery copy** of your project (about every 30 seconds, when something has changed). If Rigorous ends without closing normally, it offers to recover that copy the next time it starts. See [Saving and loading](files.md).
