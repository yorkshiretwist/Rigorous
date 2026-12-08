---
title: Layout and zoom
order: 11
section: Working on the canvas
summary: Move, tidy and zoom your graph so you can always see what's connected to what.
---

A graph with a handful of plugins is easy to read. A graph with twenty needs a little care. Rigorous has tools to help.

## Moving things around

- **Drag a node by its title bar** to move it.
- **Drag a box around several nodes** on empty canvas to select them, then drag any selected node to move them all.
- **Scroll** to move around the canvas. The scroll bars along the bottom and right edges work too.
- Turn on **Snap plugins to a grid when moving them** in [Preferences](preferences.md) to line nodes up neatly.

## Auto layout

Choose **View > Auto layout**. Rigorous arranges the nodes **left to right** with room around each one and as few crossed wires as it can manage, then zooms to fit.

![The demo graph after Auto layout](../images/autolayout.png)

- **Input devices** (audio and MIDI) always go in the left-hand column and **output devices** in the right-hand column, so your signal reads like a sentence: in on the left, out on the right.
- It tries to keep wires short and avoid crossing them, so a node's position follows what it is connected to.

> **Tip:** Auto layout moves every node, so use it when things have got messy, then nudge by hand. Because there is no undo in 0.1.0, save first (**Ctrl+S**) if you like your current arrangement.

## Zoom

![The zoom controls on the toolbar](../images/toolbar.png)

- **−** and **+** on the toolbar zoom between **25% and 200%**. The current level is shown between them.
- **Zoom to fit** (or **View > Zoom to fit**) shows every plugin at once.
- A new project starts at the **default zoom** you chose in [Preferences](preferences.md) (100% unless you change it). Each project remembers its own zoom and scroll position.

## Hiding the side panels

The small arrow buttons at the top corners of the canvas hide and show the plugin list and the properties panel. Hide them for a bigger canvas on a small screen, and bring them back when you need them. You can also drag the divider bars to resize them.

## Wire chips and wire style

If wires get in each other's way:

- In [Preferences](preferences.md), choose **Straight** wires instead of **Curved** ones.
- Turn on **Show wire chips only on hover or selection** to clear the little round icons from the middle of every wire until you need one.
- For people who find the orange and teal hard to tell apart, there is a **colour-blind-friendly** option: orange and blue, with MIDI wires dashed.
