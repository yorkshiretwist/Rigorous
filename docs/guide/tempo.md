---
title: Tempo
order: 12
section: Working on the canvas
summary: Set the speed that tempo-aware plugins follow, by typing it or tapping it.
---

Many plugins care about **tempo**: delays that echo in time with the music, arpeggiators that play notes in rhythm, sequencers, drum machines, tremolos. In a DAW they follow the project's tempo. In Rigorous they follow the **tempo in the toolbar**.

![The Tempo box, BPM label and Tap button](../images/tempo.png)

## Setting the tempo

- **Type it.** Click the number and type a speed in **beats per minute (BPM)**, from 20 to 300. The default is 120.
- **Tap it.** Press the **Tap** button in time with the beat, a few times in a row. Rigorous works out the speed from your tapping and updates the number.
- **Tap it with your foot.** Right-click **Tap** to open its [MIDI triggers](triggers.md#global-triggers), so that a footswitch can act as the tap button. This is the same as the global **Set tempo (tap tempo)** trigger you'll find in the properties panel when nothing is selected.

The tempo is sent to every plugin that asks for it, so they all stay in step.

> **Note:** The tempo is **saved in the project**. When you reopen a project, the tempo comes back too.
