# Retaking the documentation screenshots

The pictures in `docs/images` are taken from the running app by `capture.mjs`, so they can be redone when the interface changes.

1. Install the free plugins the demo project uses: **Odin2**, **ChordGenius** and **BritChannel** (or edit `demo.rigo` to use plugins you have). Have a MIDI input called **Oxygen 25**, or edit the device name in `demo.rigo` and `capture.mjs`.
2. Sync the UI and start the app with a debug port, an empty user-data folder and the demo project (give the project as a full path):

   ```
   cd App
   node scripts/sync-ui.mjs
   npx electron --inspect=9556 . --remote-debugging-port=9555 --user-data-dir=<an empty folder> <full path of docs/screenshots/demo.rigo>
   ```

   Wait for the project to load, then scan for plugins once (Engine > Scan for plugins), and check the audio status in the toolbar is green. If the default output device cannot be opened, pick another one in Engine > Audio and MIDI settings (the monitor shots need audio running).
   The user-data folder must be an empty one, because the tag pictures add tags. To keep your own plugin list out of it too, set `RIGOROUS_DATA_DIR` to the same folder. `--inspect` lets `tag-import` answer the file dialog; its port is always one more than the other.
3. Run `node docs/screenshots/capture.mjs 9555`. Add a name to retake only some shots (for example `... 9555 wires`).
4. `monitor-audio.png` needs a wire that carries sound, and notes sent to a VST3 synth do not always make any. Load a copy of `demo.rigo` whose *Lead synth* is the **Rigorous Tone Test** plugin (a steady 440 Hz sine, built with the engine tests as `Engine/build/Release/RigorousToneTest.clap`), apply your audio device again, and run `... 9555 monitor-audio`.
5. Run `node docs/build.mjs --check` to rebuild the site and check every image is still there.

Every shot is taken with no dialog open in front of it, and pictures of a panel are cropped to their content. Look at each new picture next to the paragraph that uses it before committing.

Things the script cannot do: plugin windows are native windows that the debug port cannot see, `crash-engine.png` (the "A plugin crashed" message) is not retaken, and `canvas.png` and `canvas2.png` (in the main README) show separate windows over the main one, so they are put together by hand.
