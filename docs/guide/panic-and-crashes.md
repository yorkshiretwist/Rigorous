---
title: Panic and staying safe on stage
order: 16
section: Keeping your work
summary: The Panic button, and the safety nets that protect a live performance.
---

Rigorous is built for playing live, so a few things are there to catch you when the unexpected happens.

## The Panic button

![The Panic button](../images/panic.png)

The red **Panic** button sits at the **far right of the menu bar**. Press it and Rigorous sends an **"all notes off"** message to **every plugin**.

**When would you need it?** MIDI notes have two halves: "start" and "stop". If the "stop" gets lost (a cable pulled out, a wire switched off at the wrong moment, a crashing controller) a note can **hang**: it keeps sounding, forever. Panic tells every plugin to stop every note immediately.

Other ways to reach it:

- **Engine > Panic (all notes off)** in the menu.
- **Alt+P** selects the Panic button from the keyboard; press **Enter** or **Space** to send it.

The status bar confirms: "All notes off sent to every plugin".

> **Note:** Panic stops *notes*. It doesn't turn off plugins, and it doesn't mute audio. If a sound is still going after a Panic, it may be an effect's tail (a long reverb, say) fading out, or a sound that isn't driven by notes.

## If a plugin crashes

A crashing plugin doesn't take Rigorous with it. The audio engine is restarted, your project is rebuilt, and the culprit is switched off. See [When a plugin crashes](plugin-nodes.md#when-a-plugin-crashes) for exactly what happens and what to do.

## If Rigorous itself ends unexpectedly

A recovery copy of your project is kept up to date while Rigorous runs. The next time you start, Rigorous offers to **recover** it. See [Saving and loading](files.md#autosave-and-recovery).

## Stage checklist

- **Save** your project before the gig, and keep a **copy** somewhere safe.
- Use **autosave** if you edit while playing. See [Preferences](preferences.md).
- Give your most important sounds **MIDI triggers** so you aren't reaching for the mouse. See [MIDI triggers](triggers.md).
- Set a **buffer size** that never crackles, and test it with everything switched on. The [Performance window](monitors.md#the-performance-window) helps.
- Turn up the **UI scale** if you need to read the screen from a distance.
