---
title: Troubleshooting and the engine log
order: 17
section: Help
summary: Fix common problems, and find and share Rigorous's log when you need help.
---

## No sound

Work through the chain from the plugin to your speakers:

1. Is there a **wire** from the plugin's audio output all the way to **Main out**?
2. Is the plugin **powered on** and **not bypassed**?
3. Is each wire **enabled**? (Select it and check the **Enabled** box.)
4. Is **Main out** powered on, and is the audio status in the toolbar green?
5. Open an **audio monitor** on the wire. A moving waveform means sound is there. See [Monitors](monitors.md).
6. If the plugin is an **instrument**, check it receives MIDI: its teal MIDI port should flash white when you play. If it doesn't, check the wire from your keyboard, and the wire's [MIDI filters](wires.md#midi-wire-properties) (channel, note range).
7. Check the sound device in [Engine > Audio and MIDI settings](audio-and-midi.md).

## Delay between pressing a key and hearing it

Use a **smaller buffer size** in the audio settings. On Windows, use **ASIO** if your interface has an ASIO driver.

## Crackles and dropouts

Use a **larger buffer size**, close other audio programs, and power off plugins you aren't using. On Windows with ASIO, make sure no other program is using the interface. Check the [Performance window](monitors.md#the-performance-window) for a high audio load.

## A plugin is missing from the list

**Scan again**, and add the plugin's folder under **Scan > Add folder**. Only VST3 and CLAP plugins appear (and LV2 on Linux). For LV2, add the folder that *contains* the `.lv2` folders. See [Plugins](plugins.md).

## A plugin window is the wrong size (Windows)

Close it and open it again. If the problem repeats, please tell us the plugin's name in a GitHub issue.

## My keyboard doesn't show up

- Is it plugged in, and turned on?
- Is it **ticked** under **MIDI inputs** in the [audio settings](audio-and-midi.md)?
- Does its node say **Not connected**? Then Rigorous can't see the device. Check the cable, or another program that might be using it.

## Something stopped working (a plugin crashed)

See [When a plugin crashes](plugin-nodes.md#when-a-plugin-crashes).

## The engine log

Rigorous's audio engine writes a **log**: a text file of what it's doing, including any problems. If you ask for help, the log is the most useful thing to attach.

Choose **Help > View engine log...**.

![The engine log window](../images/log.png)

- The log appears in a **fixed-width font**, with colour to help you spot things: tags like `[main]` and `[window]` in green, **warnings** in amber, **errors and crashes** in red, and numbers and quoted text picked out.
- The log opens scrolled to the **end**, where the latest messages are. Long logs show only the last part.
- **Show in folder** opens the folder containing the log file in your system's file explorer.
- **Copy** copies the whole text so you can paste it into an issue.
- The file's **location** is shown beneath the text.

> **Note:** The log is replaced each time Rigorous starts. If something went wrong, save the log **before** restarting the app. A plugin's own error messages (such as audio-driver complaints about devices that aren't present) often appear here and are harmless.

## Getting help

Open an issue on the [GitHub repository](https://github.com/yorkshiretwist/Rigorous/issues/new/choose) with:

- your **system** (Windows, Linux or macOS, and which version),
- the **plugin's name and format**, if a plugin is involved,
- what you **did** and what you **saw**,
- the **engine log** and, if it might matter, your `.rigo` project file.

Rigorous is a hobby project, so please be patient, and be kind. See also the [Code of Conduct](https://github.com/yorkshiretwist/Rigorous/blob/main/CODE_OF_CONDUCT.md).
