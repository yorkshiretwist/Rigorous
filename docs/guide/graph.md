---
title: Creating a graph
order: 6
section: Building your rig
summary: Add plugins to the canvas, understand ports, and build a chain from keyboard to speakers.
---

Everything on the canvas, taken together, is your **graph**: boxes (**nodes**) joined by **wires**. You build a graph by adding nodes and connecting them. There is no right or wrong shape; this page shows the basics.

## A first graph, step by step

Here's the setup from [Getting started](getting-started.md): a keyboard plays a chord plugin, which plays a synth, which goes through an amp plugin to your speakers.

![A graph: keyboard to chord plugin to synth to amp to Main out](../images/window.png)

1. **Turn on your keyboard** in **Engine > Audio and MIDI settings**. It appears as a node on the left.
2. **Drag a chord plugin** (a MIDI effect that turns single notes into chords) from the plugin list onto the canvas.
3. **Drag a synth** onto the canvas.
4. **Drag an effect** (here, an amp simulator) onto the canvas.
5. **Wire them up**, as described below: keyboard → chord plugin → synth (MIDI), then synth → amp → **Main out** (audio).
6. Play!

## Adding and moving nodes

- **Add** a plugin by dragging it from the list, or by double-clicking it.
- **Move** a node by dragging its **title bar**.
- **Move several at once**: press on empty canvas and drag a box around them (every node the box touches is selected), then drag any one of the selected nodes by its title bar.
- Click on **empty canvas** to deselect everything.
- Give a node room: nodes can overlap, but it's much easier to see what's connected if they don't. See [Layout and zoom](layout.md) for tools that tidy up for you.

## Reading a node

![A plugin node](../images/plugin-node.png)

- **Title**: the plugin's name (you can [rename it](plugin-nodes.md#renaming-and-duplicating)) and a coloured tag for its format.
- **Buttons** at the top right: **Power**, **Bypass**, **Delete**. See [Managing plugins in your graph](plugin-nodes.md).
- **Inputs** on the left (under "IN") and **outputs** on the right (under "OUT").
- **Cog button** at the bottom right: opens the plugin's own window. See [Plugin windows and parameters](plugin-windows.md).
- A **status** at the bottom: *Running*, *Powered off*, *Bypassed*, *Missing: not installed* or *Crashed: switched off*.

## Ports

A **port** is a dot where a wire can attach.

- **Orange** ports carry **audio**. **Teal** ports carry **MIDI**.
- The dot of a MIDI port **flashes white** whenever a MIDI message arrives or leaves. A quick way to check that your keyboard is talking to Rigorous.
- Hold the mouse over a port to see its name.
- **Stereo pairs** (Left and Right) share one box. You can drag a wire from the box to connect both channels at once, or from just the **L** or **R** dot to connect one channel.
- **Mono** ports can go to a mono port, to either side of a stereo pair, or to the whole pair (the mono signal is sent to both sides). A whole stereo pair can't go into a single mono port: wire Left or Right on its own.

### Plugins that play notes

Some plugins (arpeggiators, sequencers, chord and note effects) **produce MIDI** as well as take it in. They have a teal **MIDI** port on the *output* side too. Wire it to another plugin's MIDI input, or to a hardware MIDI output device, to chain them. A plugin's MIDI output is switched off together with the plugin; with **Bypass**, incoming MIDI passes straight through.

### Plugins with lots of outputs

Some plugins (a drum machine or a router, say) have many output ports, and a plugin can't tell Rigorous which of them it has switched on. Rigorous shows the ones the plugin says are on by default. Select the plugin and use **Outputs shown** in the properties panel to show as many as you need. Wires to outputs you hide are kept. The port lists scroll, and a handle in the bottom-right corner of the node makes the whole box taller or shorter.

## Wiring things up

To connect two ports, **drag from one port to another**.

- You can start from an **output** and drag to an **input**, or the other way round.
- While you drag, the target turns **green** if the wire is allowed and **red** (with the reason) if it isn't.
- Audio outputs connect to audio inputs; MIDI outputs connect to MIDI inputs. You can't mix them.
- An output can feed **several** inputs (the sound is copied), and an input can receive **several** outputs (they are mixed together).

For selecting, moving, enabling and filtering wires, continue to [Managing wires](wires.md).

## Deleting things

- **Delete a plugin** with the × button on its node. Rigorous asks first (you can turn that off in [Preferences](preferences.md)). Its wires are removed with it.
- **Delete a wire** by selecting it and pressing **Delete** (or use the **Delete wire** button in the properties panel).

> **Tip:** There is no undo in version 0.1.0. If you're about to make a big change, press **Ctrl+S** first, or use **File > Save as** to keep a copy.
