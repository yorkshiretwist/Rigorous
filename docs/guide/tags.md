---
title: Plugin tags
order: 5.5
section: Setting up
summary: Find plugins by what they do, add tags of your own, and bring in tags from OwlPlug or REAPER.
---

Tags say what a plugin is for: *Reverb*, *Delay*, *Amp*, *Synth* and so on. Rigorous gives most plugins their tags by itself, and you can add your own, such as *Live rig*.

## Tags you get automatically

When Rigorous scans a plugin it reads the categories the plugin gives itself. It also has a built-in list of what several thousand well-known effects do. If neither helps, it looks for a word like "delay" in the plugin's name.

The **built-in tags** are Amp, Analyzer, Channel strip, Chorus, Compressor, Delay, Distortion, Drums, Dynamics, EQ, Filter, Gate, Guitar, Instrument, Limiter, Mastering, Modulation, Multi-effect, Piano, Pitch, Restoration, Reverb, Sampler, Spatial, Synth, Utility and Vocal.

- Every instrument has the tag **Instrument**, as well as a narrower one such as *Synth* if it fits.
- Compressors, limiters and gates also have **Dynamics**, and choruses also have **Modulation**.
- Plugins Rigorous knows nothing about are under **Untagged**, at the end of the **Tag** tab.

> **Note:** The first time you start this version after updating from 0.2.0 or earlier, Rigorous scans your plugins again to read their categories. This happens once.

## Finding plugins by tag

There are three ways, and you can use them together:

- **The Tag tab** groups the list by tag. A plugin with two tags is in both groups.
- **The search box** looks at tags as well as names and developers. Type "reverb" to see every reverb, whatever it's called.
- **+ Tag**, beside the format buttons, shows only plugins with the tag you choose, in any tab. Choose two tags to see plugins that have **both**. Click a chosen tag to remove it.

![The + Tag filter, showing only plugins tagged Synth](../images/tag-filter.png)

## Changing a plugin's tags

**Right-click** a plugin in the list, or point at it and click the small **tag** button.

![Changing the tags of Odin2: Instrument and Synth are automatic, and Live rig was added](../images/tag-edit.png)

- **Add a tag**: choose one from the list, or type a new name and press **Enter**.
- **Remove a tag**: click its **×**. If it was an automatic tag, Rigorous remembers that you don't want it. **Put back** undoes that.

Tags with a **dashed** outline are automatic. The others were added by you or imported.

### Several plugins at once

Select plugins in the list first: **Ctrl+click** (**Cmd+click** on a Mac) adds one plugin, and **Shift+click** selects everything in between. Then right-click any of them.

![Changing the tags of three plugins at once](../images/tag-edit-several.png)

A tick means all of them have the tag, and a dash means only some do. Click a tag to give it to all of them, and click again to take it away.

## The Plugin tags window

**View > Plugin tags...** lists every tag and how many plugins have it. **Added or imported** counts the plugins that have the tag because of you, not automatically.

![The Plugin tags window](../images/tag-window.png)

- **New tag** makes a tag before you give it to any plugin.
- Point at one of your own tags to **rename** it, **merge** it into another tag or **delete** it. Built-in tags can't be renamed or deleted, because Rigorous gives them to plugins by itself.
- **Export...** saves a copy of your tags. **Import...** adds the tags from a copy to the ones you have. If the two disagree about a tag, the file you import wins.

## Importing from OwlPlug

[OwlPlug](https://owlplug.com/) is a free plugin manager. If you label plugins there, you can bring the labels into Rigorous. You need OwlPlug 2.2.0 or later.

1. In OwlPlug, open **Plugins** and choose **Export**.
2. Change **CSV** to **JSON** (the CSV file has no labels), and save the file.
3. In Rigorous, choose **View > Plugin tags... > Import from OwlPlug...**, then **Choose file...**.

![Choosing which OwlPlug labels to import](../images/tag-import.png)

Rigorous shows what it found before it saves anything. Untick any tag you don't want. *Trial*, *Needs Review* and *Archived* start unticked, because they don't say what a plugin does. Plugins with the label *Favorite* can become [favourites](plugins.md#favourites).

An import only adds tags. It never takes any away, and tags you removed stay removed. It is a one-off copy: if you change labels in OwlPlug later, export and import again.

## Importing from REAPER

**Import from REAPER...** reads the plugin categories from REAPER on the same computer, and works the same way. If you use a portable REAPER, Rigorous asks for the file `reaper-fxtags.ini`, which is in REAPER's folder.

This is mostly useful if you changed the categories in REAPER yourself. Otherwise they usually repeat what Rigorous already knows, and the button says **Nothing new to import**. To begin with, only plugins with no tag, or only *Instrument*, get tags. Untick that option to include the rest.

## Where your tags are saved

Tags you add, remove or import are saved in a file called **`plugin-tags.json`**. It is in the folder Rigorous is in, unless you choose another one in [Preferences](preferences.md#plugins-and-windows). If files can't be saved there, your tags are kept in Rigorous's data folder instead, and Preferences shows which folder that is.

### Backing up, and using more than one computer

Choose a folder that is backed up or shared, such as a Google Drive folder or a network drive. The file identifies plugins by their ID, name and developer, not by where they are on the disk, so it works on another computer, even with a different operating system or only some of the same plugins.

- **If the new folder already has a tag file**, Rigorous asks whether to use it or to merge your tags into it.
- **If the folder isn't available** (a network drive that is off, for example), Rigorous says so. Automatic tags still work, but you can't change tags until the folder is back.
- **If you change tags on two computers at the same moment**, your sync program may leave a second copy of the file, often called a "conflicted copy". Use **Import...** to add its tags to yours.
