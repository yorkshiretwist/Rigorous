---
title: Audio and MIDI devices
order: 4
section: Setting up
summary: Choose your sound device, turn on your keyboards and controllers, and understand the device nodes on the canvas.
---

Rigorous talks to the real world through **devices**: your speakers or audio interface for sound, and keyboards, pedals and controllers for MIDI. Open **Engine > Audio and MIDI settings** (or click the audio status in the toolbar) to set them up.

![The Audio and MIDI settings window](../images/audio-settings.png)

## Audio

- **Driver**: how Rigorous talks to the device.
  - **Windows**: **ASIO** (lowest delay, but only one program can use the device at a time) or **WASAPI** (shares the device with other programs; works with anything).
  - **Linux**: **Pulse** (PulseAudio and PipeWire; shares the card), **ALSA** (direct to the hardware) or **JACK**. JACK only appears while a JACK server is running; start it first, then open the settings.
  - **macOS**: **CoreAudio**.
- **Device**: the sound card or interface to use. The device marked *(default)* is your system's default.
- **Sample rate**: leave at 48 kHz unless you have a reason to change it.
- **Buffer size**: a smaller buffer means less delay, but a greater risk of crackles. The line beneath shows the delay this setting causes. With ASIO the driver may use its own buffer size (set it in your interface's control panel); the toolbar shows the size actually in use.
- **Use this device's inputs**: switches on an **Audio input** node, so that microphones and instruments plugged into your interface can be wired into plugins.

> **Tip:** Not sure what to pick? Start with the defaults. If you hear crackles, increase the buffer size; if there's a noticeable delay between playing and hearing, decrease it (and on Windows, try ASIO).

## MIDI inputs and outputs

- **MIDI inputs**: tick each keyboard, pad controller or foot pedal you want to use. They're the things that send *notes and controls into* Rigorous.
- **MIDI outputs**: tick each hardware synth or other device you want to send MIDI *out to*.

Click **Apply**. If a device can't be opened, a message says why.

## Device nodes on the canvas

Every audio and MIDI device has a box on the canvas, just like a plugin.

| Node | What it is | Ports |
| --- | --- | --- |
| **Main out** | Your speakers or interface outputs | Audio inputs on its left, one per output channel |
| **Audio input** | Your interface's input channels (only when "Use this device's inputs" is ticked) | Audio outputs on its right |
| **MIDI: *name*** (input) | A keyboard or controller | A teal MIDI output on its right |
| **MIDI out: *name*** | A hardware synth | A teal MIDI input on its left |

![A MIDI keyboard node and the Main out node](../images/device-node.png)

![The Main out node, with a Power button and a monitor button](../images/main-out-node.png)

Each device node has two buttons at the top right: **Power** switches the device on or off (on **Main out** it stops or starts all audio), and the little screen icon opens a [monitor](monitors.md) so you can see what the device sends or receives, even when nothing is wired to it.

Devices that are switched off or unplugged are **greyed out** with "Off" or "Not connected" on them, and **keep their wires**. A device you had switched on opens again by itself when you plug it back in (this can be turned off in [Preferences](preferences.md)).

## When a device drops out

A knocked cable can make a USB interface vanish for a second and come back. Rigorous notices, and recovers without any help:

- **Audio** stops, the toolbar shows **Waiting for** the device, and audio starts again when it is back, usually within a second or two of its return. Rigorous never switches to a different device by itself.
- **MIDI** devices open again as soon as they return. Keys and the sustain pedal that were held when the device vanished are let go, so no notes hang.

To stop waiting, press **Power** on **Main out**. If a device drops out more than once, try another USB cable or port.

> **Note:** The audio device you choose always has nodes on the canvas. A MIDI device shows a node only while it is ticked in the settings, or while it still has wires attached, so wires are never lost.

## Devices are saved with the project

The devices you ticked are saved in your project file. When you open the project on another computer where a device isn't present, its node appears as "Not connected" and its wires stay in place, ready for when you plug it in.
