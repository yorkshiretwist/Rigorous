---
title: Monitors and performance
order: 13
section: Working on the canvas
summary: See the MIDI and audio passing along a wire, and check how hard your computer is working.
---

When something isn't working, or you just want to see what's going on, **monitors** show you. They're like putting a meter or a probe on a cable.

## Opening a monitor

Select a **wire** and press the small **screen icon** at the top right of its properties. Or click the same icon on a device node (**Audio input**, **Main out**, a MIDI device) to watch that device even when nothing is wired to it.

Monitors open in **windows of their own**, not as panels inside Rigorous. That means you can put them anywhere, including on another monitor, and resize them. Each remembers where it was the last time you opened it.

## MIDI monitor

Lists every MIDI event that passes along the wire (after the wire's filters), with its **time**, **event type**, **channel** and **data**.

![A MIDI monitor listing notes and controller changes on a wire](../images/canvas2.png)

*The MIDI monitor (left) lists notes and controller changes; the Performance window sits beside it.*

- **Pause** freezes the list so you can read it. **Clear** empties it.
- A quick test of your keyboard: open a monitor on its node, play a key, and check the event appears.
- Great for **finding the controller number** of a knob, or checking that a [MIDI filter](wires.md#midi-wire-properties) does what you think.

## Audio monitor

Shows the **last 10 seconds** of the audio on the wire as a **waveform**, one lane per channel (Left and Right for stereo).

![An audio monitor window with waveform lanes, level meters and a gain slider](../images/monitor-audio.png)

- **Level meters** on the right show the level of each channel in dB, with a line that holds the recent peak.
- On an audio wire, the same **gain slider** as in the wire's properties stands upright on the right.
- The audio monitor on **Main out** shows one lane and one meter for each output channel.

> **Tip:** The first thing to check when you hear nothing: open an audio monitor on the wire that goes to Main out. A moving waveform means sound is reaching there; a flat line means it isn't.

## The Performance window

Choose **View > Performance...** to see how hard Rigorous is working. It opens a window of its own (so it can sit on any monitor) and updates every second.

![The Performance window](../images/performance.png)

- **Process / CPU / Memory:** the processor and memory use of Rigorous as a whole, the interface (broken down by part), and the **audio engine** (which includes your plugins). CPU is a percentage of *one core*, so 100% is one core fully busy.
- **Audio processing load:** the share of real time the audio engine spends working. **Near 100% means crackles and dropouts.**
- **Per-plugin processing time:** which plugins use the most processing time. Plugins run inside the audio engine, so their *memory* can't be separated from the engine's, and time a plugin spends drawing its own window isn't counted.

- **Show threads** (the switch at the bottom of the window, off until you turn it on): the CPU of each thread inside the audio engine, busiest first. The **audio callback** is the thread that makes the sound. A thread named after a plugin's file (for example `SomeSynth.vst3`) was started by that plugin for work of its own. That work counts towards the audio engine's CPU, but not towards the plugin's processing time above, so this is where to look when the engine uses much more than its plugins add up to.

> **Tip:** If the audio load is high, try a bigger **buffer size** in the [audio settings](audio-and-midi.md), power off plugins you aren't using, or look for the heavy one in the plugin list.
