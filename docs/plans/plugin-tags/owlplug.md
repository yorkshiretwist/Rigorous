# Using OwlPlug for plugin tags

Status: **the import is built**; export and sync are not. Checked on 30 December 2026 against OwlPlug 2.2.0 (its source at `5131308`, and an installed copy on Windows).

## Recommendation

Keep `plugin-tags.json` as the place Rigorous stores tags, and connect OwlPlug to it:

1. **Import from OwlPlug** through its JSON export. Built in step 5.
2. **Ask OwlPlug's author for label import and export in a shared format.** Export and sync depend on it.
3. **Export and sync** once OwlPlug has that. Do not write to OwlPlug's database.

OwlPlug should not be the main store yet, because it cannot hold tags for CLAP plugins, and its labels cannot be read while it is open.

## What OwlPlug has

OwlPlug 2.2.0 (26 December 2026) added labels: coloured names of up to 40 characters that the user gives to plugins and projects. It has no automatic labels, and new installs start with Favorite, Mixing, Mastering, Trial, Needs Review and Archived. The plugin's own category is a separate field.

| | OwlPlug labels | Rigorous tags |
|---|---|---|
| Stored in | H2 (Java) database, `~/.owlplug/owlplug.mv.db` | `plugin-tags.json` |
| Belong to | A file path | Plugin ID, or name and developer |
| A file with many plugins (Waves) | One set of labels for the whole file | Tags for each plugin |
| VST3 and CLAP versions of a plugin | Separate files, so separate labels | Shared |
| Formats | VST2, VST3, AU, LV2 | VST3, CLAP, LV2 |
| Usable on another computer | Only if the paths are the same | Yes |
| Automatic tags | No | Yes |

### CLAP

No sign was found that it is close. OwlPlug's request ([DropSnorz/OwlPlug#240](https://github.com/DropSnorz/OwlPlug/issues/240)) is open with no milestone, and there is no CLAP branch, pull request or `CLAP` format in the code. Its scanner is built on JUCE, and the author is waiting for JUCE to be able to load CLAP plugins. JUCE 9 was announced as able to *make* CLAP plugins; neither its released nor its development code has a class for loading them.

## The four features

### 1. Use the Rigorous file if OwlPlug is not installed

Already how it works, and best kept for everyone: tags for CLAP plugins need somewhere to go even when OwlPlug is installed. Switching stores depending on what is installed would also make tags seem to vanish when OwlPlug is removed.

### 2. Import from OwlPlug: built

OwlPlug's export window saves JSON with every plugin's `path`, `format`, `name`, `manufacturerName`, `category`, and `footprint.labels[].name`. The CSV export has no labels.

- The user exports JSON in OwlPlug, then picks the file in the Plugin tags window.
- Match by path and format first, then by name and developer. Take the name from `components[]`: the plugin's top-level `name` is often only the file name ("Multiply" for "Acon Digital Multiply"). OwlPlug's `uid` is JUCE's own hash, not the plugin's ID.
- Add labels to `imported`, as planned for REAPER. A label on a file with many plugins goes to all of them, and the preview says so.
- Let the user choose which labels to bring: Trial or Needs Review may not be wanted. Offer to turn Favorite into Rigorous favourites.

**Tried with a real export** of 266 VST3 plugins, three of them labelled, against a fresh Rigorous scan of the same files:

| Match by | Result |
|---|---|
| Path | 266 of 266 |
| Name and developer only, as on another computer | 265 of 266, none wrong. The other one has no developer in OwlPlug |
| Top-level `name` instead of the component's | 217 of 266 names agree |

The labels came through as tags, with Favorite left out: Phaser was added to Acon Digital Multiply, which had Chorus, Delay and Modulation automatically, and Reverb to Solaris, which had no tags. This export had no file with several plugins, no LV2 plugins and no plugins from macOS or Linux, so those are not tried.

**Reading the database directly** would save the export step. It was tried on a throwaway database with the same label tables, using the Java runtime and H2 library inside OwlPlug's own install:

- Reading worked, took about half a second and left the file unchanged.
- **While OwlPlug has the database open, it can be neither read nor copied** on Windows.
- It needs a small helper program that starts OwlPlug's Java, and it relies on tables that OwlPlug may change in any version.

This could be added later. It is not worth it for the first version.

### 3. Export to OwlPlug: wait for OwlPlug

OwlPlug has no way to import labels. Writing to its database also worked in the test, but only with OwlPlug closed, and a mistake or a change to its tables could damage the user's library. CLAP tags would have nowhere to go, and different tags on plugins in one file would be mixed together.

### 4. Sync with OwlPlug: wait for OwlPlug

Sync needs both directions, so it has the same limits as export. Once OwlPlug can import and export:

- Remember what both sides had last time. That shows whether a tag was added on one side or removed on the other.
- If a plugin changed on both sides, keep the additions from both and ask about removals.
- Sync only the user's own tags. Automatic tags would fill OwlPlug with labels.
- Never treat a plugin that OwlPlug does not list, such as a CLAP plugin, as having had its tags removed.

## What to ask OwlPlug for

The author has written that using the same labels on another computer "would be awesome" ([DropSnorz/OwlPlug#570](https://github.com/DropSnorz/OwlPlug/issues/570)), so the request fits their aims. It would be:

- Export and import labels as a file that identifies plugins by format, ID, name and developer, not only by path. `plugin-tags.json` could be the starting point.
- Ideally, a setting for a labels file that OwlPlug reads and writes by itself. Both programs could then share one file, and sync would need little more work.

Contributing the code is possible, but OwlPlug's rules ask for an issue first and **transfer the copyright of contributions to its maintainer**, including issues. OwlPlug and Rigorous are both GPL-3.0, so licences are not an obstacle.

## Changes to the build steps

- Step 5 gains **Import from OwlPlug**, beside REAPER import. Both use the same preview.
- New step 7, after OwlPlug supports it: export and sync.
