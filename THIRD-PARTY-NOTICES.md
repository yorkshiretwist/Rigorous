# Third-party notices

Rigorous is licensed under the GNU GPL v3 or later. It includes or links the following.

| Component | Licence | Use |
| --- | --- | --- |
| Steinberg VST 3 SDK (v3.8.1) | MIT | VST3 hosting. VST is a trademark of Steinberg Media Technologies GmbH. |
| CLAP headers (1.2.10) | MIT | CLAP hosting. CLAP is a trademark of u-he and Bitwig. |
| RtAudio 6.0.1 | MIT-style | Audio devices (WASAPI, ASIO, CoreAudio, ALSA, Pulse, JACK) |
| RtMidi 6.0.0 | MIT-style | MIDI input and output |
| nlohmann/json 3.12.0 | MIT | JSON in the engine |
| LV2 headers 1.18.10, lilv 0.24.26, serd 0.32.4, sord 0.16.18, sratom 0.6.18, zix 0.6.2 | ISC | LV2 plugin hosting on Linux, compiled into the engine from source (LV2 is a trademark of its owners) |
| ALSA (libasound) and libpulse | LGPL-2.1, linked dynamically on Linux | Linux audio and MIDI; provided by the system |
| JACK (libjack) | LGPL-2.1, loaded at run time on Linux when present | JACK audio; only the headers are used to build |
| X11 (libX11) | MIT | Linux plugin windows; provided by the system |
| GTK 2 and GTK 3 | LGPL-2.1-or-later | Only the optional `rigorous-lv2-ui-gtk2` and `-gtk3` helper programs link GTK, dynamically, from the system, to show the GTK windows of LV2 plugins |
| [renoise-fx-vst-selector](https://github.com/glitch191/renoise-fx-vst-selector) (plugin list) | MIT, Copyright (c) 2026 glitch191 | The tags of well-known plugins, converted into `UI/known-plugins.js`, which holds the full licence text |
| Electron | MIT | The application shell (also bundles Chromium and its own notices) |

ASIO is a trademark and software of Steinberg Media Technologies GmbH. Rigorous uses the ASIO SDK files that ship inside RtAudio, under the GNU GPL v3 option of Steinberg's dual licence (the other option is Steinberg's proprietary ASIO licensing agreement). Rigorous is itself released under the GPL v3 or later with its source code available, which is what that option requires.
