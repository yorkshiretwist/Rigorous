---
title: Managing wires
order: 7
section: Building your rig
summary: Select, re-route, enable, filter and adjust the gain of the wires in your graph.
---

Wires carry audio and MIDI between nodes. Each wire has a few settings of its own, shown in the **properties panel** on the right when you select it.

## Selecting a wire

Click the wire, or click the small round **chip** in its middle. The wire highlights and its properties appear on the right.

![A selected wire, with its chip in the middle](../images/wire-chip.png)

*An orange audio wire with its chip.*

> **Tip:** If your graph is busy and the chips are in the way, turn on **Show wire chips only on hover or selection** in [Preferences](preferences.md).

## Changing where a wire goes

Select a wire and a **dot appears at each end**. Drag the **start dot** to a different output, or the **end dot** to a different input, and let go on a valid port. Only the source or target changes: the wire **keeps** its filters, its on/off switch and its MIDI triggers. If you let go anywhere else, the wire stays as it was.

## Deleting a wire

Select it and press **Delete**, or press **Delete wire** at the bottom of its properties.

## MIDI wire properties

![The properties of a selected MIDI wire](../images/wire-midi-props.png)

- **Enabled**: switches the wire on and off. When you switch a MIDI wire off, the receiving plugin is told to **release any notes that are still held**, so nothing gets stuck.
- **Monitor button** (the small screen icon at the top right): opens a [MIDI monitor](monitors.md) for the wire.
- **MIDI filters**: rules that decide which messages are allowed along this wire.
  - **MIDI channel**: *Any*, or just channel 1 to 16.
  - **Lowest / Highest note**: only notes between these two pass. Pick them in the boxes, or drag the two **handles** on the keyboard picture beneath. (With a handle selected, the arrow keys move it by one note and **Shift** + arrow moves it by an octave.)
  - **Transpose**: shifts every note up or down, from −24 to +24 semitones (two octaves each way).
  - **Allow MIDI events**: untick *Program changes*, *Controllers (CC)*, *Pitch bend* or *Notes* to block that kind of message.
  - **Reset filters** puts everything back to normal.
- **MIDI triggers**: set up a MIDI message that switches this wire on and off. See [MIDI triggers](triggers.md#triggers-for-wires).

A wire with any active filter shows a different chip, so you can spot filtered wires at a glance.

### Why filter?

A few ideas:

- **Split a keyboard.** Wire one keyboard to two instruments. Set the first wire's *Highest* note to B3 and the second wire's *Lowest* note to C4. Now the left hand plays one sound and the right hand another.
- **Transpose** a bass patch down an octave without touching the keyboard.
- **Keep program changes out** of a plugin that would respond badly to them.
- **Use channels.** Give each plugin its own MIDI channel on a multi-channel controller.

> **Note:** A MIDI message that's used as a *trigger* is **still passed along** the wire. If you don't want a trigger note to also play a plugin, use a MIDI filter on that wire to block it.

## Audio wire properties

![The properties of a selected audio wire](../images/wire-audio-props.png)

- **Enabled**: switches the wire on and off. Audio wires **fade over about 5 milliseconds**, so switching during playback doesn't click.
- **Monitor button**: opens an [audio monitor](monitors.md).
- **Gain**: a slider from −∞ (silence) up to **+12 dB**. 0 dB (the default) leaves the level unchanged. **Double-click the slider to reset it.** The audio monitor window has the same slider, standing upright on its right-hand side.
- **MIDI triggers**: *Enable/disable* and *Gain*. See [MIDI triggers](triggers.md#triggers-for-wires).

> **Tip:** Because you can put a gain on every wire, wires make handy mixer channels: wire three synths into one effect, and set each wire's gain to balance them.

## Watching a device

The **Audio input**, **Main out** and MIDI device nodes have the same monitor button as a wire, so you can watch what a device sends or receives even when nothing is wired to it. See [Monitors](monitors.md).
