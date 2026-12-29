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

Rigorous counts **glitches** (moments when audio could not be made in time) and shows the number beside the audio status in the toolbar, which turns amber for a while after each one. **CLIPPING** there means the sound going to **Main out** is too loud and is being distorted: turn a plugin or a [wire's gain](wires.md) down.

The [engine log](#the-engine-log) says when each glitch happened and why:

| In the log | What it means |
| --- | --- |
| *blocks took too long ... slowest plugin* | The plugins needed more time than the buffer allows. The plugin named took the longest. |
| *blocks asked for late* | The computer or the audio driver was held up, not the plugins. |
| *dropouts reported by the audio driver* | The driver noticed a gap itself. |
| *waited for memory to be read from disk* | (Linux) Something, often a sampler's sounds, had been moved out of memory while it was idle. |
| *does not have realtime priority* | (Linux) Other programs can interrupt the sound. |
| *audio lost ... audio is back* | The [device dropped out](audio-and-midi.md#when-a-device-drops-out) and returned. |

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

- Each line starts with the **date and time**, so you can find the moment something went wrong.
- The log appears in a **fixed-width font**, with colour to help you spot things: tags like `[main]` and `[window]` in green, **warnings** in amber, **errors and crashes** in red, and numbers and quoted text picked out.
- The log opens scrolled to the **end**, where the latest messages are. Long logs show only the last part.
- **Show in folder** opens the folder containing the log file in your system's file explorer.
- **Copy** copies the whole text so you can paste it into an issue.
- The file's **location** is shown beneath the text.

### Logs from earlier runs

Rigorous starts a new log each time it opens, and keeps the earlier ones in a folder called **logs** next to it (press **Show in folder** to find it). Each is named after the date and time it ended. They are kept for 14 days; you can change that in [Preferences](preferences.md#housekeeping) under *Housekeeping*.

> **Note:** A plugin's own error messages (such as audio-driver complaints about devices that aren't present) often appear here and are harmless.

## Getting help

Open an issue on the [GitHub repository](https://github.com/yorkshiretwist/Rigorous/issues/new/choose) with:

- your **system** (Windows, Linux or macOS, and which version),
- the **plugin's name and format**, if a plugin is involved,
- what you **did** and what you **saw**,
- the **engine log** and, if it might matter, your `.rigo` project file.

Rigorous is a hobby project, so please be patient, and be kind. See also the [Code of Conduct](https://github.com/yorkshiretwist/Rigorous/blob/main/CODE_OF_CONDUCT.md).
