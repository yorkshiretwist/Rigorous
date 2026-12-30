---
title: Glossary
order: 2
section: Start here
summary: Plain-English meanings for every term used in Rigorous and in this guide.
---

You don't need to know any of this to start. Come back whenever a word is unfamiliar.

## Audio

**Audio interface**
: A box (usually USB) that connects your computer to speakers, headphones, microphones and instruments. Your computer's built-in sound also counts as an audio device.

**Driver**
: The software that lets Rigorous talk to your audio device. On Windows the choices are **ASIO** (fast, one program at a time) and **WASAPI** (shared with other programs). On Linux: Pulse, ALSA or JACK. On macOS: CoreAudio.

**Sample rate**
: How many times per second the sound is measured. 44.1 kHz and 48 kHz are the usual values. Leave it at the default unless you know you need another.

**Buffer size**
: How much sound is handled in one go, measured in *samples*. A **smaller** buffer means less **latency** but a greater risk of crackles; a **larger** buffer is safer but slower.

**Latency**
: The delay between playing a key and hearing the sound. Under about 10 milliseconds feels instant.

**Gain**
: Volume, measured in decibels (dB). 0 dB means "unchanged". Negative numbers are quieter, positive louder.

**Stereo / mono**
: Stereo has two channels, Left and Right. Mono has one.

**Channel (audio)**
: One strand of sound, such as the Left side of a stereo signal.

## Plugins

**Plugin**
: A small program that makes or changes sound. An **instrument** plugin makes sound when it receives notes (a synth, a piano, a drum machine). An **effect** plugin changes sound that passes through it (reverb, delay, distortion).

**VST3, CLAP, LV2**
: Plugin formats, like file types. VST3 and CLAP work on Windows, Linux and macOS. LV2 works on Linux. Rigorous shows a coloured label on each plugin so you can tell the formats apart.

**Scan**
: Rigorous looking through your plugin folders to build its list of plugins.

**Tag**
: A word that says what a plugin is for, such as *Reverb* or *Synth*. Rigorous adds most of them by itself, and you can add your own. See [Plugin tags](tags.md).

**Parameter**
: One adjustable setting of a plugin: a knob, slider or switch such as *Cutoff*, *Volume* or *Reverb size*.

**Preset**
: A saved collection of parameter settings (a sound). Rigorous saves each plugin's complete state in your project file, so presets come back exactly as you left them.

**Plugin window (GUI)**
: The plugin's own control panel, drawn by the plugin itself and opened with the cog button on its node.

**Bypass**
: Pass sound straight through the plugin as if it weren't there. Good for comparing "with" and "without".

**Power**
: Turn the plugin off completely: no sound, no MIDI, and almost no processor use.

**Host**
: A program that runs plugins. Rigorous is a host; so is a DAW.

**DAW**
: Digital Audio Workstation: a recording and music-making program such as Ableton Live, Reaper or Logic. You don't need one to use Rigorous.

## MIDI

**MIDI**
: A language that keyboards, controllers and computers use to send each other *instructions*, such as "play middle C, fairly hard". MIDI carries no sound, only instructions. An instrument plugin turns those instructions into sound.

**Note**
: A MIDI instruction to start (note on) or stop (note off) a pitch. Notes have a number (60 is middle C) and a velocity (how hard the key was hit).

**Velocity**
: How hard a key was struck, from 1 to 127.

**Controller (CC)**
: A MIDI message from a knob, slider or pedal. It has a number saying *which* control it is (for example 7 is usually volume) and a value from 0 to 127.

**Pitch bend**
: The wheel or stick on a keyboard that bends notes up and down.

**Program change**
: A MIDI message that asks a device to switch to a different sound or preset.

**MIDI channel**
: MIDI messages are tagged with one of 16 channels, so that one cable can carry several parts. "Any" means all of them.

**MIDI clock**
: Background timing messages some devices send constantly. Rigorous ignores them in monitors and when learning triggers.

**Footswitch / foot controller**
: A pedal that sends MIDI messages, handy for triggers when your hands are busy.

**Panic**
: The "all notes off" message. See [Panic and crash recovery](panic-and-crashes.md).

## Rigorous

**Canvas**
: The big middle area where you arrange your plugins.

**Graph**
: Everything on the canvas together: the nodes and the wires between them. Your whole setup is one graph. People also call it a *patch* or a *routing*.

**Node**
: A box on the canvas. It is either a **plugin** or a **device** (audio input, Main out, a MIDI input or output).

**Port**
: A dot on a node where a wire can attach. Audio ports are orange, MIDI ports are teal. Inputs are on the left of a node, outputs on the right.

**Wire**
: A connection from an output port to an input port. An **audio wire** carries sound; a **MIDI wire** carries notes and controls.

**Routing**
: Deciding what is connected to what.

**Chip**
: The small round icon in the middle of a wire. Click it to select the wire and see its properties.

**Filter (MIDI)**
: A rule on a MIDI wire that lets only some messages through, for example only notes between C3 and C5.

**Trigger (MIDI trigger)**
: A MIDI message that you have chosen to make something happen in Rigorous: switch a plugin off, move a parameter, turn a wire on. See [MIDI triggers](triggers.md).

**Learn**
: Setting up a trigger by moving a control on your device and letting Rigorous listen.

**Monitor**
: A window that shows what is passing along a wire (MIDI events as a list, or audio as a waveform).

**Project**
: Your saved setup, stored in a `.rigo` file.

**Placeholder**
: What Rigorous shows if a project uses a plugin that isn't installed on this computer. Its wires and settings are kept.

**Engine**
: The part of Rigorous that actually processes audio, running separately from the window. If a plugin crashes, only the engine restarts; Rigorous itself stays up.

**Tempo / BPM**
: Speed in beats per minute. Plugins that sync to time (delays, arpeggiators) follow Rigorous's tempo.

**Tap tempo**
: Setting the tempo by tapping a button in time with the music.
