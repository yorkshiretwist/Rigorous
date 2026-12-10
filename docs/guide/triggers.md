---
title: MIDI triggers
order: 10
section: Controlling Rigorous
summary: Control wires, plugins and Rigorous itself from knobs, buttons and foot pedals.
---

A **trigger** is a MIDI message that you've told Rigorous to react to. Press a pedal, and a plugin switches off. Turn a knob, and a synth filter cutoff sweeps. Play a specific note, and a wire starts carrying sound.

You can set triggers for:

- a **wire**'s on/off switch (and an audio wire's gain),
- a **plugin**'s Power, Bypass, Open GUI, and **every parameter**,
- **global** actions: tap tempo and "Close all plugin windows".

Any action can have **any number of triggers**, and one message can trigger several things at once.

## The cog button

Next to every action that can have a trigger there is a **cog** button. It is **grey** when no triggers are set and **coloured** when some are.

![A plugin's properties, with a cog next to Open GUI](../images/plugin-props.png)

Click the cog to open the window for that action.

![The triggers window for an action with none set yet](../images/triggers-none.png)

## Adding a trigger

There are two ways.

### Learn it (easiest)

1. Click **Learn a new trigger**.
2. **Move the control** on your keyboard, pedal or controller (press a button, turn a knob).
3. Rigorous shows what it heard, and **every way you could use it**:
   - **This device** or **any device**.
   - For a **controller (CC)**: **this exact value** (for a button, the value it sends when pressed) or **any value**.
   - An **Any channel** checkbox.
   - **Notes ignore velocity.** A note trigger fires on every press of that note, since nobody can hit the same velocity on demand.
4. Choose the one you want and press **Use this trigger**. **Listen again** waits for another message; **Cancel** (or **Esc**) adds nothing.

> **Tip:** For a knob that should sweep a parameter, choose **any value**. For a button that should flip something on and off, choose **this exact value**.

While the learn window is open, existing triggers are paused, and MIDI clock and other background messages are ignored.

### Add it manually

Press **Add manually** to add a trigger without a controller attached.

![Adding a trigger by hand: source, channel, event and note number](../images/triggers-added.png)

Choose the **source** (any device, or a named one, even if it isn't plugged in right now), the **channel** and the **event** (note, controller, program change, pitch bend); the remaining fields depend on the event you pick. Press **Add trigger**.

## Editing a trigger

Every trigger can be **edited in place** in its window: change the source, channel, event, number or value. For **Power, Bypass, Open GUI** and **Enable**, a controller shows a **Behaviour** setting: switch it between **Toggle** and **On and Off values** (an On/Off pair is one row with its two values). Other events have an **Action** choice of toggle, on or off. A good way to work is to learn a trigger and then tweak it. Changes apply at once, and a change that would duplicate another trigger is refused.

![A trigger once added](../images/triggers-one.png)

Press **Delete** beside a trigger to remove it.

## What a trigger does

- On an **action**, on **Power** or **Bypass**, or on a **parameter that is an on/off switch**: it **fires once**. A controller on "any value" fires when the value rises to 64 or more, so a button's press *and* release count as one.
- On a plugin **parameter**: a controller (CC) or pitch bend on **any value** *sets the parameter to the value it sends* (0 to 127 covers the whole range). Any other trigger **flips** the parameter between 0 and 1.
- On a wire's **Gain**: a controller or pitch bend on "any value" sets the gain along the slider's curve. Any other trigger **mutes** the wire or **restores** its gain.

## Triggers for wires

Select a wire and click the cog beside **Enable/disable** (and, on an audio wire, **Gain**).

![A MIDI wire's properties, with the Enable/disable trigger](../images/wire-midi-props.png)

Use it to bring a sound in and out with a pedal: keep two synth wires, and have one footswitch enable one and disable the other.

## Triggers for plugins

Select a plugin and use the cogs beside:

- **Open GUI**: shows the plugin's own window. Pair it with a controller to bring up a plugin on stage.
- **Power** and **Bypass**: the first two entries in the Parameters list. These always show the plugin's state in Rigorous (a plugin's own "bypass" parameter, if it has one, is a separate entry).
- **Any parameter** in the Parameters list.

![A plugin's parameters, each with a cog](../images/plugin-params.png)

## Global triggers

When **nothing is selected**, the properties panel lists the **global** actions.

- **Set tempo (tap tempo)**: each trigger press is a tap. See [Tempo](tempo.md).
- **Close all plugin windows**.

You can also **right-click** the **Tap** button, or a node's Power, Bypass or plugin-window buttons, to open their triggers directly.

## All your triggers in one place

**View > MIDI triggers...** lists every trigger in the project. It is read-only: press **Edit** on a row to close the list and open the window for that action or parameter.

![The list of all MIDI triggers in the project](../images/trigger-list.png)

## Good to know

- A message that is a trigger is **still passed on**. Monitors, port dots and wires all see it, and a plugin wired to the device will also receive a trigger note. To stop that, use the wire's [MIDI filters](wires.md#midi-wire-properties).
- A trigger for a device that **isn't connected** is shown in **amber** and doesn't fire.
- Triggers are **saved in the project**, so they come back when you open it.
- **Duplicating** a plugin doesn't copy its triggers.
