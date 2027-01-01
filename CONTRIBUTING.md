# Contributing to Rigorous

Thank you for thinking of helping! This is a small hobby project, so please be patient with replies.
By taking part you agree to follow the [Code of Conduct](CODE_OF_CONDUCT.md).

## Ways to help

- **Report a bug** or ask a question: [open an issue](https://github.com/yorkshiretwist/Rigorous/issues/new/choose).
  Say what you did, what you expected and what happened, and include your operating system, the Rigorous
  version, and the plugin's name, format (VST3 or CLAP) and version. Attach the engine log if you can
  (Help > View engine log).
- **Test on Linux and macOS.** The author has used Rigorous on Linux to play a gig, but there are many
  distributions, desktops and audio setups to try. **macOS has had no testing**: the author has no Mac, so
  every macOS feature is unconfirmed. Reports of what works and what does not, with the plugin and audio
  driver you used, are very welcome, and a Mac contributor who can test and fix macOS problems would be a
  big help.
- **Suggest a feature.** Explain the problem you want solved (the musical or live situation), not just the
  solution.
- **Improve the documentation**, especially the [user guide](https://yorkshiretwist.github.io/Rigorous/) (the Markdown is in `docs/guide`).
- **Send a pull request.** For anything bigger than a small fix, open an issue first so we can agree the
  approach before you spend time on it.

## Licensing of contributions

Rigorous is licensed under the [GNU General Public License v3.0 or later](LICENSE). By submitting a
contribution you confirm that you wrote it (or have the right to share it) and that you license it under
the same terms (GPL-3.0-or-later). There is no separate contributor agreement. If you add code or files
from somewhere else, say where from and under which licence, and add it to
[THIRD-PARTY-NOTICES.md](THIRD-PARTY-NOTICES.md); it must be compatible with the GPL.

Please do not copy code or headers from closed-source plugin SDKs or from other hosts whose licence is
not compatible with the GPL.

## What is where

| Folder | What it is | Needs |
| --- | --- | --- |
| `Engine/` | The audio engine (C++20, CMake): audio, MIDI, graph, VST3 and CLAP hosting, scanner, plugin windows | CMake 3.24+, a C++20 compiler |
| `App/` | The Electron shell: starts the engine, owns files and settings, packaging | Node.js 24 |
| `UI/` | The interface (plain JavaScript, no framework); copied into `App/ui` by `npm run sync-ui` | |
| `schemas/` | `project.schema.json`, the `.rigo` project file format | |
| `tests/` | Engine smoke tests (Node) and unit tests (`tests/unit`) | Node.js 24 |
| `docs/` | The user guide and the original design record | |

[developers.md](developers.md) explains how the pieces fit together and how to build and run them on each
system.

## Building and testing

```bash
cd App
npm ci
node scripts/build-engine.mjs     # builds the engine and copies it to App/engine
npm start                         # runs the app from source
```

Run what applies to your change:

```bash
node --check UI/app.js                  # the renderer parses
node --test "tests/unit/*.test.js"      # unit tests (the schema)
node tests/engine-info.mjs              # the engine starts and answers (needs no audio hardware)
```

The other scripts in `tests/` need real audio hardware or plugins and are run by hand; the table in
[developers.md](developers.md#tests) says what each one checks. The CI workflows
([tests.yml](.github/workflows/tests.yml) and [build.yml](.github/workflows/build.yml)) are run by hand from
the Actions tab, or on a version tag, to save build minutes, so **please run the checks above yourself**
before opening a pull request. A maintainer will run CI on it.

Plugin-related changes should be tried with at least one real VST3 and one CLAP plugin, and on the system
you changed (say which in the pull request).

If you change what a project file can contain, change all of these together: the schema in `schemas/`, the
code that saves and opens projects (`serialize` and its reader in `UI/app.js`), and the docs. Keep old
projects opening.

## Pull requests

- Keep each pull request to one change, and describe what it does and why.
- Add or update tests where it makes sense, and make sure the checks above pass.
- Match the style of the surrounding code and comments.
- Update the [user guide](https://yorkshiretwist.github.io/Rigorous/) if behaviour changes, and the README's feature list or
  system table if what is supported changes.
- Real-time audio code (anything the audio callback runs in `Engine/src/engine.cpp`) must not allocate,
  lock or block. If in doubt, say so in the pull request.
- Do not commit compiled files (`.exe`, `.dll`, `.o`), `node_modules`, `dist` or `build` folders.

## Making a release

Only the maintainer does this. A release is built and published **only when a version tag (`vX.Y.Z`) is pushed on a commit that is on `main`**. Ordinary pushes and merges never make one.

1. In a pull request, add a section headed `## <version> - <date>` at the top of [`release.md`](release.md) (it becomes the release notes) and move the changes into a dated heading in [`CHANGELOG.md`](CHANGELOG.md). Merge it.
2. Run `release.cmd` (Windows). It checks you are on an up-to-date, clean `main`, asks for the version, tags `vX.Y.Z` and pushes the tag. On other systems: `git checkout main && git pull && git tag -a v0.1.0 -m "Rigorous v0.1.0" && git push origin v0.1.0`. The version in `App/package.json` is set from the tag during the build.
3. The [build workflow](.github/workflows/build.yml) builds and tests the Windows, Linux and macOS apps and attaches them, with `SHA256SUMS.txt` and build attestations, to a new GitHub release. If a tag was a mistake, delete the release and the tag (`git push origin --delete v0.1.0`) and tag again.
