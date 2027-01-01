# Plan: hidden themes and custom themes

Status: **all six steps are built**. The themes test passes in the packaged app on Windows, Linux and macOS. The twelve themes can be unlocked, and custom themes work. The look of the themes is agreed in mockups.

Twelve creative themes, hidden until the user finds them. Once unlocked, the user can also pick a folder for themes of their own. Themes change Rigorous only, never the windows of plugins.

## What it looks like

### 1. The themes

![The twelve hidden themes](01-themes.jpg)

Dark and Light stay as they are, and are always available. The mockup also has Stained glass and Old book, which will not be built.

### 2. Unlocking

**Help > About Rigorous**, then click the logo five times. The logo turns a little on each click, with a short hint, so an accidental second click gives something away. On the fifth, the window says the themes are unlocked and offers a Theme list there and then.

It is remembered in `settings.json` as `themesUnlocked`. "Reset all preferences" goes back to Dark and forgets the custom themes folder (nothing in it is deleted), but keeps the themes unlocked.

To lock them again for testing, close Rigorous, take `themesUnlocked` out of `settings.json`, set `theme` to `"dark"`, and start it again.

### 3. Preferences

Under **Appearance**. The Theme list gains two groups, "Hidden themes" and "Custom themes", and a new setting appears below it. Before unlocking, none of this shows.

![The custom themes folder in Preferences](02-preferences.png)

| Control | What it does |
| --- | --- |
| **Choose...** | Picks the folder, writes the help file into it, and lists the themes found |
| **Stop using** | Forgets the folder. Deletes nothing. If a custom theme was in use, goes back to Dark |
| **Copy this theme here** | Copies the theme in use into the folder as "Forest copy", then "Forest copy 2". Rigorous then uses the copy, so an edit shows after Reload. This is how a user gets a starting point, because the built-in themes are inside the app. Switched off in Dark and Light, which have no folder to copy |
| **Reload** | Reads the folder again and applies the theme in use again, so an edit shows without a restart |
| **How to make a theme** | Opens the help text |

## How a theme is stored

One folder per theme, the same for built-in and custom ones:

```
forest/
  theme.json    { "name": "Forest", "base": "dark" }
  theme.css
  forest.webp   any pictures and fonts it uses
```

- `base` is `dark` or `light`. It sets `data-theme`, so anything the theme does not style falls back to that look.
- Rules in `theme.css` start with `:root[data-skin]` and never name the theme, so **a copied folder works without editing its CSS**. Tried in the mockup.
- Only the theme in use is loaded, so the others cost disk space and nothing else.

Built-in themes live in `UI/themes/`. The existing `sync-ui.mjs` and packaging already copy everything in `UI/`. They are about 6 MB together, with their fonts.

A shared file, `UI/themes/base.css`, points the colours that `styles.css` hard-codes at variables a theme can set. It applies only when a creative theme is in use, so **Dark and Light keep today's CSS untouched**.

## Loading themes from the user's folder

The page is loaded from a file and its security policy (CSP) allows only files inside the app. That must stay true for scripts and for the internet.

A new read-only address, `rigorous-theme://`, is served by the main process and added to the CSP for styles, pictures and fonts only.

- `rigorous-theme://custom/<number>/<folder>/<file>` reads from the chosen folder. The number goes up with each Reload, so that an edited picture is fetched again.
- Only `.css .webp .png .jpg .jpeg .svg .woff2 .woff .ttf .otf` are served.
- The real path is worked out first, so `..` and links cannot lead outside the folder.
- Fonts need an `Access-Control-Allow-Origin` header, or Chromium refuses them.

**Tried on 31 December 2026** in a small test window with the app's own Electron:

| Test | Result |
| --- | --- |
| Colours, a picture and a font from a user folder | Loaded |
| A script in the theme's folder | Blocked |
| A picture from an internet address | Blocked, and no request was sent |
| `../../secret.txt` | Refused |

Step 5 tests all of these in the app, and links that lead out of the folder. A theme that imports a stylesheet from the internet is refused as a whole. Step 6 added a folder that cannot be written to (in the app), and one that never answers (unit test with a pretend folder: given up on after 5 seconds). Not tried: a real network drive that does not answer.

## Things in the app that must change

| Where | Now | Change |
| --- | --- | --- |
| `applyVisual()` in `UI/app.js` | Sets `data-theme` from three fixed values | Also set `data-skin` and swap one theme stylesheet |
| `mcol()` and the meter, waveform and keyboard drawing | **Done in step 1.** Colours were written in the code, chosen by dark or light | They come from CSS variables: `--draw-...` for the waveform and meter, `--key-...` for the piano keys |
| `syncPop()` and `popWindow()` | Monitor and Performance windows copy `theme`, `cb` and `motion`, and the stylesheets once when opened | Copy `skin` too, and swap the theme stylesheet in windows that are already open |
| Colour-blind wire colours | Set `--audio` and `--midi` | Some themes colour wires directly and would win. **The accessibility setting must win over any theme**, including custom ones |
| Reduce motion | Stops transitions | Also stop any theme animation |
| Window background in `main.js` | `#101216`, so a pale theme starts with a dark flash | **Done in step 2.** The last background colour is kept in settings as `windowBg`. The window also stays hidden until the theme is on |

`Follow the system` continues to mean Dark or Light only.

## When something goes wrong

| Situation | What happens |
| --- | --- |
| The folder is missing (drive unplugged, NAS off) | Use Dark, say why in the message bar, keep the setting. Try again when the window gets focus |
| `theme.json` cannot be read | Leave the theme out of the list, and name the folder and the fault in Preferences |
| A picture or font is missing | The theme still works without it |
| A theme makes Rigorous unusable, for example by hiding the menus | **Ctrl+Alt+D** goes back to Dark. Handled in the code, so no theme can disable it. Some Linux desktops use those keys to show the desktop, so Ctrl+Alt+Shift+D works too. It does nothing in Dark or Light |
| The help file is already there | Replaced only if the user has not changed it: compare it with the versions Rigorous has written. A changed one is left alone |
| The folder cannot be written to | Themes in it still work. "Copy this theme here" is switched off and says why |

## The help file

`How to make a theme.txt`: plain text, so it opens anywhere. It covers a quick start, colours, pictures, fonts, the parts of the window, and sharing themes. A theme made from only its examples (colours, pictures and a font) works in the app.

The text is kept once, in `UI/themes/how-to-make-a-theme.txt`, and used for both the file and the window in the app. **The names it lists (`.node`, `--audio` and so on) become a promise**: renaming one breaks users' themes. A test checks that every name in the help file still exists.

## Pictures and fonts

**Pictures.** Every source is CC0 or public domain, or was made for Rigorous. The list is in the mockup's `themes/SOURCES.md` and is now `UI/themes/SOURCES.md`. Done in step 3: the slogans, labels and badge in Kitchen and two building logos in Futuristic were painted out. The Workshop picture is made from the full-size original, at 2560 pixels wide.

**Fonts.** Done in step 3. Each theme has its own fonts in its folder, as `.woff2` files for Latin letters, with the licence next to them. There are 17, all under the SIL Open Font License or Apache 2.0, and all are in `THIRD-PARTY-NOTICES.md`.

`styles.css` names IBM Plex and Chakra Petch but does not include them, so Dark and Light show system fonts on most computers. That is a separate matter and this plan leaves it alone.

## Build steps

Each step leaves the app working and can be its own pull request.

1. **Colours into variables.** (Built.) Move the drawing colours in `UI/app.js` to CSS variables. Nothing should look different. The logo in the About window keeps its own colours.
2. **Theme loading.** (Built.) `UI/themes/`, `base.css`, `data-skin`, the stylesheet swap, separate windows, the colour-blind and reduce-motion rules, the start-up background, and Ctrl+Alt+D. Bring in one theme, Deep space, to prove it.
3. **The other eleven themes** (built), with their pictures, fonts and credits.
4. **Unlocking** (built), and the grouped Theme list in Preferences. The "Custom themes" group came with step 5.
5. **Custom themes.** (Built.) More in `App/electron/themes.js` (copy, write the help file; listing is built), `rigorous-theme://`, the CSP change, and the Preferences controls.
6. **Docs and tests** (built), then a check of the packaged app on Windows (done on 1 January 2027, with Electron 45.5.0: the unpacked app and the portable exe), Linux and macOS (done the same day, on GitHub's machines). `build.yml` now runs `app-themes.mjs` against the packaged app on all three. On Linux it found text six times too big in Patchwork quilt, now fixed. Nobody has looked at the themes on a Linux or Mac screen yet.

## Tests

- **Unit** (`tests/unit/themes.test.js`): listing themes, a damaged `theme.json`, copy names, a missing or read-only folder, the help file left alone when changed, paths and links that try to leave the folder, file types that are not allowed.
- **Unit:** every built-in theme has a valid `theme.json`, uses only files in its own folder, contains no internet address, and has its pictures credited. Every name in the help file exists.
- **App** (`tests/app-themes.mjs`): hidden before unlocking and still unlocked after a restart; each theme applies in the main window and in an open monitor; choose, copy, edit, reload and stop using a folder; a script and an internet address in a theme are blocked; Ctrl+Alt+D works when a theme hides everything.
- **App, readability:** text on panels has a contrast of at least 4.5 to 1 in every theme, and no name or button is cut off.
- **By eye:** every dialog, menu and message in all twelve. The mockup covers only the main window, About and Preferences, so **expect faults here**: tag editor, scan window, monitors, Performance window and the engine log.

## Risks

- **Themes add work to every change.** New parts of the window must be looked at in fourteen themes. The base stylesheet and the contrast test keep this small, but not at zero.
- **Large pictures may slow the canvas** on weak graphics chips, mostly when dragging with wire shadows on. Measured on an Intel UHD 630: dragging a plugin ran at 60 frames a second in Dark and in the nine themes measured, with three wires. Not measured with a large project. If it is slow, drop the shadows first.
- **Custom themes can break in an update.** Keep the documented names, and note any change in the changelog.
- **It is only half a secret.** The repository is public, so anyone reading it will find the themes.

## Decisions to confirm

1. **Unlock:** five clicks on the logo in About.
2. **Way back to Dark:** Ctrl+Alt+D, or with Shift as well (built).
3. **How secret:** the user guide covers custom themes under Preferences and says only that there is more to find. The changelog says "Something is hidden in Rigorous".
4. **Custom themes need unlocking first**. The cost is that someone who only wants their own colours will not know it is possible.

## Not included

- A theme editor inside Rigorous.
- Downloading or sharing themes online.
- Different themes for different projects.
- Sounds.
