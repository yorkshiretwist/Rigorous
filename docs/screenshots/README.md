# Retaking the documentation screenshots

The pictures in `docs/images` are taken from the running app by `capture.mjs`, so they can be redone when the interface changes.

1. Install the free plugins the demo project uses: **Odin2**, **ChordGenius** and **BritChannel** (or edit `demo.rigo` to use plugins you have). Have a MIDI input called **Oxygen 25**, or edit the device name in `demo.rigo` and `capture.mjs`.
2. Sync the UI and start the app with a debug port, an empty user-data folder and the demo project:

   ```
   cd App
   node scripts/sync-ui.mjs
   npx electron . --remote-debugging-port=9555 --user-data-dir=<an empty folder> ../docs/screenshots/demo.rigo
   ```

   Wait for the project to load, then scan for plugins once (Engine > Scan for plugins).
3. Run `node docs/screenshots/capture.mjs 9555`. Add a name to retake only some shots (for example `... 9555 wire`).
4. Run `node docs/build.mjs --check` to rebuild the site and check every image is still there.

Things the script cannot do: the MIDI monitor only fills when a real controller plays (`canvas2.png` is a manual shot), and plugin windows are native windows that the debug port cannot see.
