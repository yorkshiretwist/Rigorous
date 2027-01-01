---
title: Getting started
order: 1
section: Start here
summary: From download to your first sound in about ten minutes. No experience with audio plugins needed.
---

Welcome! This page takes you from "I've just downloaded Rigorous" to "I can hear something". Every word you might not know is explained in the [glossary](glossary.md), and each topic here links to a page that goes deeper.

## What is Rigorous?

Rigorous is a place to **connect audio plugins together**, the way you might connect guitar pedals, synths and mixers with cables, but on screen.

- A **plugin** is a small program that makes or changes sound: a synthesizer, a reverb, a guitar amp simulator, a compressor.
- Normally you use plugins inside a **DAW** (a recording program such as Ableton Live or Reaper). Rigorous lets you use them **without a DAW**, which is handy for playing live or for experimenting with sounds.
- You arrange plugins on a **canvas**, join them with **wires**, and your sound comes out of your speakers or audio interface.

![The Rigorous window, with a MIDI keyboard wired through a chord plugin and a synth to the speakers](../images/window.png)

*A small setup: a keyboard (left) plays a chord plugin, which plays a synth, which goes through an amp plugin to the speakers (right).*

> **Note:** You don't need to own any plugins to read this guide, but you will need at least one to hear something. Plenty of excellent free ones exist. Look for ones in **VST3** or **CLAP** format (Linux users can also use **LV2**).

## 1. Install and start Rigorous

Download the version for your computer from the [Releases page](https://github.com/yorkshiretwist/Rigorous/releases).

| System | File | How to start it |
| --- | --- | --- |
| Windows | `Rigorous-<version>-windows-portable.exe` | Double-click it. Nothing to install. Windows may warn that the app is unrecognised: choose **More info**, then **Run anyway**. |
| Linux | `Rigorous-<version>-linux-x64.AppImage` | Make it executable (`chmod +x Rigorous-*.AppImage`), then run it. |
| macOS (untested) | `Rigorous-<version>-macos-arm64.zip` or `-x64.zip` | Unzip, then right-click `Rigorous.app` and choose **Open** the first time. |

When Rigorous starts it opens your computer's default audio output and shows one box on the canvas called **Main out**. That box is your speakers.

> **Careful:** macOS support is untested, and plugin windows are not yet available there. Windows and Linux are both tested, and Rigorous has been used on Linux to play a gig.

## 2. Find your plugins

Rigorous needs to know which plugins you have. Click **Scan...** at the top of the plugin list on the left (the first time you run it, Rigorous offers to scan for you).

![The Scan for plugins window, listing the standard folders where plugins are usually installed](../images/scan.png)

Rigorous looks in the standard folders where plugins are installed. If yours are somewhere else, use **Add folder...**. Press **Scan** and wait: it checks each plugin in a safe, separate process, so a badly behaved plugin can't crash Rigorous. When it's done, your plugins appear in the list. See [Plugins: scanning and browsing](plugins.md) for everything the list can do.

## 3. Choose your sound device

Open **Engine > Audio and MIDI settings**.

![The Audio and MIDI settings window](../images/audio-settings.png)

- **Driver** and **Device** decide where sound comes out. The defaults are usually fine. On Windows, **ASIO** has the lowest delay if you have an audio interface with an ASIO driver; **WASAPI** works with anything.
- Under **MIDI inputs**, tick your keyboard or controller if you have one. Each device you tick appears as a box on the canvas.

Press **Apply**. See [Audio and MIDI devices](audio-and-midi.md) for the details.

## 4. Add a plugin and wire it up

1. **Drag** a plugin from the list on the left onto the canvas (or double-click it). It appears as a box, called a **node**.
2. Look at the dots on the node. Dots on the **left** are **inputs**; dots on the **right** are **outputs**. Orange dots carry **audio** and teal dots carry **MIDI** (the notes you play).
3. **Drag from an output dot** on your plugin **to an input dot** on **Main out**. A wire appears. The target turns green while you drag if the connection is allowed.
4. If your plugin is an instrument (a synth, a sampler), drag a wire from your keyboard's teal **MIDI** dot to the plugin's teal **MIDI** dot, so that your playing reaches it.

![A plugin node: MIDI and audio inputs on the left, outputs on the right, power, bypass and delete buttons along the top](../images/plugin-node.png)

*Anatomy of a node. The little buttons at the top are power, bypass and delete.*

## 5. Play

Play a note on your keyboard. You should hear the plugin, and the teal MIDI dots flash white as each note goes by. No sound? Try these, in order:

- Is there an unbroken wire from the plugin's audio output all the way to **Main out**?
- Is the plugin's **power** button lit (not greyed out)? Is it **bypassed**?
- Click the wire's little round icon, and check **Enabled** is ticked.
- Open an **audio monitor** on the wire to see whether sound is flowing along it. See [Monitors](monitors.md).
- Still stuck? See [Troubleshooting](troubleshooting.md).

## 6. Save your work

Press **Ctrl+S** (**Cmd+S** on a Mac). Rigorous saves everything (plugins, their settings, wires, positions, MIDI triggers) in a `.rigo` file. Next time, **File > Open** it, or double-click the file. See [Saving and loading](files.md).

## Where next?

- New to the vocabulary? Read the [glossary](glossary.md).
- Want a tour of the screen? See [The Rigorous window](window.md).
- Want to control things with pedals and knobs? See [MIDI triggers](triggers.md).
- Playing live? Read about [Panic and crash recovery](panic-and-crashes.md).
