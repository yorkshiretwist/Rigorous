# Plan: plugin tags

Status: **done**. All six steps are built. Not tried yet: the packaged app, Linux and macOS.

Tag plugins as Reverb, Delay, Amp and so on, then browse, filter and search by tag. Most tags are filled in automatically. Your own changes are kept in one file that you can copy to another machine.

The mockups below are drawn with the app's real stylesheet. Open [mockup.html](mockup.html) in a browser to see them full size and switch between dark and light.

## What it looks like

### 1. Browse by tag

The tabs become **Recent, Tag, Developer, Folder**. The old Type tab goes: its Instruments group is now the Instrument tag. A plugin with two tags appears under both. **Untagged** is always last, so it is easy to see what still needs a tag. The search box reads "Search names or tags"; it still matches developers too, as it does now.

Rigorous reopens on the tab you used last. A new user, or someone who was on Type, starts on Tag, because Recent is empty until a plugin has been added.

![The plugin list grouped by tag](01-browse.png)

### 2. Filter by tag

**+ Tag** sits beside the format chips and works on every tab, together with search, format and Favourites only. Choosing two tags shows plugins that have **both**.

![The tag filter menu](02-filter.png)

### 3. Edit a plugin's tags

Right-click a plugin, or press the tag button that appears on its row. Automatic tags have a dashed outline and yours are solid. Removing an automatic tag is remembered, so a rescan does not bring it back.

![The tag editor for one plugin](03-edit.png)

### 4. Tag several plugins at once

Ctrl+click or Shift+click to select plugins, then right-click. A tag that only some of them have shows a dash.

![Tagging four plugins](04-bulk.png)

### 5. Manage tags

**View > Plugin tags...** renames, merges and deletes tags, and holds import and export.

![The Plugin tags window](05-manage.png)

As built, it differs from the picture in three ways: **Import from OwlPlug...** is there too, the last count is "Added or imported", and built-in tags cannot be renamed or deleted, because Rigorous gives them to plugins by itself. Your own tags can be merged into a built-in one.

### 6. Import tags from REAPER

Shows what was found before anything is saved (the numbers are examples). Import adds tags; it never removes any.

![The REAPER import window](06-reaper.png)

As built, it also lists the tags so each can be left out. REAPER categories with no standard tag start unticked. "None" includes plugins whose only tag is Instrument.

**It adds little unless the categories were edited by hand.** On one real library REAPER had categories for 157 of the 266 plugins, and every one only repeated what the plugin says about itself, which the scan already reads. REAPER's names for CLAP plugins are not checked against a real file.

### 7. Choose where the tag file is saved

In **View > Preferences**, under Plugins and windows. See [Where the file is saved](#where-the-file-is-saved).

![The tag file setting in Preferences](07-preferences.png)

## Where tags come from

| Source | Example | Stored in the tag file? |
| --- | --- | --- |
| You | `Live rig`, or removing `Modulation` | Yes |
| REAPER import | `reaper-fxtags.ini` | Yes, because another machine may not have REAPER |
| The plugin itself | VST3 `Fx\|Reverb`, CLAP `reverb`, LV2 `ReverbPlugin` | No, read by the scan |
| Known plugins list | "ValhallaRoom" is a reverb | No, shipped with Rigorous |
| A word in the name | "Mutant **Delay**" | No, and only used when nothing else gave a tag, or to turn a general one into a specific one (Dynamics into Compressor) |

A plugin's tags are everything the sources give it, less what you removed.

**Standard tags.** Sources use different words, so each is translated to one short list: Amp, Analyzer, Channel strip, Chorus, Compressor, Delay, Distortion, Drums, Dynamics, EQ, Filter, Gate, Guitar, Instrument, Limiter, Mastering, Modulation, Multi-effect, Piano, Pitch, Restoration, Reverb, Sampler, Spatial, Synth, Utility, Vocal. A specific tag brings its general one: Compressor, Limiter and Gate add Dynamics; Chorus adds Modulation. You can add any tag you like.

**Instrument** goes on every plugin the scan finds to be an instrument, as well as any narrower tag such as Synth, Sampler or Piano. So an instrument that covers several classes, or fits none, still has a home and is never listed as Untagged.

**Known plugins list.** Converted from [renoise-fx-vst-selector](https://github.com/glitch191/renoise-fx-vst-selector) (MIT; 3,580 effect names are used), pinned to commit `60cc8d9`. A script in the repository does the conversion and its output is committed, so builds do not download anything. The MIT notice is in the generated file, which ships with the app. A name of one word, such as "Spark", only counts when the developer matches too. 58 names (granular, glitch, half-time and similar) are left out because no standard tag fits them. It matters most for Amp, which VST3 has no category for.

**Measured coverage.** On one real library (187 VST3 plugins in the standard folder), 143 of the 161 effects (89%) get a useful tag with no import, and all 26 instruments get Instrument. 129 effects declare something useful, and 102 are in the known plugins list.

## The tag file

The file is called `plugin-tags.json`.

```json
{
  "format": "rigorous-plugin-tags",
  "version": 1,
  "tags": ["Live rig"],
  "plugins": [
    {
      "name": "ValhallaSpaceModulator",
      "vendor": "Valhalla DSP, LLC",
      "ids": ["vst3|56535453704D6476616C68616C6C6173"],
      "add": ["Live rig"],
      "remove": ["Modulation"],
      "imported": ["Modulation"]
    }
  ]
}
```

- **No file paths**, so it works on another machine and on another operating system.
- An entry applies when an `id` matches. If none does, it applies when both name and developer match, ignoring case, spaces and punctuation. This lets the VST3 and CLAP versions of a plugin share tags.
- Entries for plugins that are not installed are kept.
- Saved by writing a temporary file and renaming it. A file that cannot be read, or that has a newer version, is left alone and tag editing is switched off with a message.
- **Export** writes a copy. **Import** merges: added and removed tags from both are kept, and if they disagree about a tag, the imported file wins.

### Where the file is saved

A setting picks the folder, so it can be one that is backed up or shared, such as a Google Drive folder or a NAS.

- **Default: the folder Rigorous is in.** For the Windows portable exe and the Linux AppImage this must be the folder holding the file the user started, not the temporary folder it unpacks to (`PORTABLE_EXECUTABLE_DIR` and `APPIMAGE` give it). On macOS it is the folder holding `Rigorous.app`. When running from source it is the data folder.
- **If the default folder cannot be written to** (Program Files, for example), the file goes in the Rigorous data folder, and Preferences shows the folder really in use.
- **Changing the folder:** if the new one has no tag file, the current file is copied there and the old one is left as a backup. If it already has one, ask: use that file, or merge the current tags into it. Never overwrite it without asking.
- **If Rigorous itself is moved** and the default folder is in use, the tag file is copied to the new place.
- **If the chosen folder is missing** (NAS off, Drive not started), or the file in it has gone since last time, say so, keep showing automatic tags, and switch off tag editing until it is back. Do not start a new file somewhere else, because that would split the tags in two.
- **Shared between computers:** read the file again when the Rigorous window gets focus and just before each save, so a change made elsewhere is not lost. Two computers saving at the same moment can still make a "conflicted copy"; **Import...** can merge it.
- The path is kept in `settings.json`, not in the tag file, because it is different on each computer. "Reset all preferences" goes back to the default folder and does not delete any file.

## Sharing tags online

**A later project, not part of this one, but worth doing.** A public GitHub repository would hold one readable file of plugins and tags, and people would add to it by pull request.

### Does one exist already?

Nothing found covers commercial plugins, holds tags and takes pull requests as a general data source.

| Project | What it has | Why it is not enough |
| --- | --- | --- |
| [OpenAudio](https://github.com/webprofusion/OpenAudio) (CC0, 2,865 stars) | A JSON file of 309 plugins, with community additions. The closest to this idea in how it works. | Open source plugins only. Says Effect or Instrument, but has no tags. |
| [Open Audio Stack registry](https://github.com/open-audio-stack/open-audio-stack-registry) (CC0) | 732 packages with tags, as a public JSON file. Takes pull requests. | Mainly free, open source plugins. No VST3 or CLAP IDs found in its specification. Tag names are not consistent. |
| [renoise-fx-vst-selector](https://github.com/glitch191/renoise-fx-vst-selector) (MIT) | About 3,400 tagged names, including commercial plugins. | Part of a Renoise tool: Lua, effects only, no IDs. |
| [KVR Audio](https://www.kvraudio.com/plugins) | Tens of thousands of products with categories. | A website, not open data. No official public API found, so do not copy from it. |

### How it could work

- **One small file per developer**, so pull requests rarely clash. Each plugin has a name, IDs and standard tags. A build joins them into one JSON file.
- **Automatic checks** on each pull request: valid format, known tag names, no duplicate IDs.
- **Rigorous includes a copy in each release**, so it works offline. A "Check for new tags" button could come later; nothing would be downloaded without asking.
- **"Share my tags..."** would create the text for a pull request, holding only plugin names, developers, IDs and standard tags. No paths and no personal tags. The user sees it before it goes anywhere.
- **Licence:** CC0 for new entries makes reuse easiest. Entries taken from the Renoise list must keep its MIT notice, so keep them in a separate file.

This plan prepares for it: tags are matched by ID and name, and the known plugins list is already a separate data file. The shared repository would replace that file.

## OwlPlug

[Using OwlPlug for plugin tags](owlplug.md) looks at OwlPlug as the source of tags, and at import, export and sync. The import is built (step 5); export and sync wait for OwlPlug.

## Build steps

Each step leaves the app working and can be its own pull request.

1. **Scan. Done.** Add `cats` (the raw category strings) to `PluginDesc`, and fill it in `vst3_host.cpp`, `clap_host.cpp` and `lv2_host.cpp`. Add a version to each `plugin-cache.json` entry; an older entry counts as changed. *Without this, unchanged plugins would never get tags.* The first scan after updating therefore checks every file again, except files that failed last time. Until then a saved plugin has no `cats` at all, which is different from an empty list.
2. **Tag rules. Done.** New `UI/tags.js` with no DOM code: translation, matching, and working out a plugin's tags. Add the known plugins list and its conversion script.
3. **Browse, filter, search. Done.** The new tab order without Type, the Tag tab, the + Tag filter, and search by tag (screens 1 and 2). Useful by itself, with automatic tags only. If the saved list has plugins without `cats`, start a scan and say why.
4. **Edit. Done.** `plugin-tags.json` through `App/electron/tagfile.js` (`tags:load`, `tags:inspect` and `tags:save`); the tag editor and multiple selection (screens 3 and 4); the folder setting (screen 7).
5. **Manage and move. Done.** The Plugin tags window with import, export, REAPER import and OwlPlug import (screens 5 and 6). `UI/tag-import.js` reads both programs and matches their plugins.
6. **Docs. Done.** A new page, `docs/guide/tags.md`, and changes to `docs/guide/plugins.md`, `files.md`, `preferences.md`, `keyboard.md`, README, changelog and screenshots. `docs/screenshots/capture.mjs` clicks the Type tab, so it must change in step 3.

## Tests

- Unit (`tests/unit/tags.test.js`): translation from each source, matching by ID and by name, added and removed tags, merging, damaged and newer files (**done**). `tests/unit/tag-import.test.js`: reading REAPER and OwlPlug, matching, and renaming, merging and deleting tags (**done**). `tests/unit/tagfile.test.js`: choosing the folder: the default on each system, a folder that cannot be written to, one that is missing, and one that already has a tag file; a change by another computer (**done**).
- Engine (`tests/engine-cats.mjs`, and the LV2 host test): the test plugins report `cats`; an old cache entry is scanned again. **Done.**
- App (`tests/app-tag-window.mjs`): the Plugin tags window, export, and all imports. **Done.**
- App (`tests/app-tags.mjs`): tabs, groups, search, the tag filter, the scan after updating, editing one and several plugins, a restart, a change by another computer, and changing the folder. **Done.**

## Risks

- **The first scan is slow once.** The app says why, with its progress, in the notice bar.
- **Synced folders.** Another program can lock or replace the tag file at any moment, so every read and save must cope with failure.
- **Name matching can be wrong** for plugins with ordinary names, such as "Chorus". For those, require the developer to match too.
- **Waves and other shell files** hold many plugins in one file. REAPER adds an ID to those keys, and the import must read it.
- **The list is rebuilt on every change.** Tags should be worked out once per change, not once per row drawn.

## Decisions to confirm

1. Two tags in the filter mean **both**, not either. The Tag tab already covers "either".
2. Tags have **no colours**, because colour already shows the plugin format.
3. Detailed tags such as "spring reverb" are reduced to **Reverb** in this version.
4. A plugin with a narrower instrument tag, such as Synth, is listed under **Instrument** as well.

## Not included

- Tags on canvas nodes: not needed.
- Exporting tags to REAPER: set aside for now.
- Suggesting tags with AI.
- The shared online repository described above.
- Tagging presets, meaning the saved sounds inside a plugin ("Warm pad", "Slap bass"). Tags here are for whole plugins.
