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
| [Exo 2](https://fonts.google.com/specimen/Exo+2) (font) | SIL Open Font License 1.1, Copyright 2013 The Exo 2 Project Authors | The Deep space theme |
| [Alegreya Sans](https://fonts.google.com/specimen/Alegreya+Sans) (font) | SIL Open Font License 1.1, Copyright 2013 The Alegreya Sans Project Authors | The Forest theme |
| [Bangers](https://fonts.google.com/specimen/Bangers) (font) | SIL Open Font License 1.1, Copyright 2010 The Bangers Project Authors | The Comic book theme |
| [Barlow](https://fonts.google.com/specimen/Barlow) (font) | SIL Open Font License 1.1, Copyright 2017 The Barlow Project Authors | The Workshop theme |
| [Chakra Petch](https://fonts.google.com/specimen/Chakra+Petch) (font) | SIL Open Font License 1.1, Copyright 2018 The Chakra Petch Project Authors | The Futuristic theme |
| [Comic Neue](https://fonts.google.com/specimen/Comic+Neue) (font) | SIL Open Font License 1.1, Copyright 2014 The Comic Neue Project Authors | The Comic book theme |
| [Delius](https://fonts.google.com/specimen/Delius) (font) | SIL Open Font License 1.1, Copyright (c) 2010 by Natalia Raices | The Patchwork quilt theme |
| [Fondamento](https://fonts.google.com/specimen/Fondamento) (font) | SIL Open Font License 1.1, Copyright (c) 2011 by Brian J. Bonislawsky DBA Astigmatic (AOETI) | The Forest theme |
| [IM Fell English](https://fonts.google.com/specimen/IM+Fell+English) (font) | SIL Open Font License 1.1, Copyright (c) 2010, Igino Marini | The Steampunk theme |
| [IM Fell English SC](https://fonts.google.com/specimen/IM+Fell+English+SC) (font) | SIL Open Font License 1.1, Copyright (c) 2010, Igino Marini | The Steampunk theme |
| [Lobster](https://fonts.google.com/specimen/Lobster) (font) | SIL Open Font License 1.1, Copyright 2010 The Lobster Project Authors | The Kitchen theme |
| [Nunito](https://fonts.google.com/specimen/Nunito) (font) | SIL Open Font License 1.1, Copyright 2014 The Nunito Project Authors | The Kitchen theme |
| [Permanent Marker](https://fonts.google.com/specimen/Permanent+Marker) (font) | Apache License 2.0, Copyright (c) 2010 by Font Diner, Inc | The Workshop and Graffiti themes |
| [Pixelify Sans](https://fonts.google.com/specimen/Pixelify+Sans) (font) | SIL Open Font License 1.1, Copyright 2021 The Pixelify Sans Project Authors | The 8-bit theme |
| [Rubik](https://fonts.google.com/specimen/Rubik) (font) | SIL Open Font License 1.1, Copyright 2015 The Rubik Project Authors | The Graffiti theme |
| [Special Elite](https://fonts.google.com/specimen/Special+Elite) (font) | Apache License 2.0, Copyright (c) 2010 by Brian J. Bonislawsky DBA Astigmatic (AOETI) | The Wooden shack theme |
| [VT323](https://fonts.google.com/specimen/VT323) (font) | SIL Open Font License 1.1, Copyright 2011, The VT323 Project Authors | The Greenscreen and 8-bit themes |
| Electron | MIT | The application shell (also bundles Chromium and its own notices) |

The licence of each font is next to it, in the folder of its theme in `UI/themes`. Where the pictures in the themes came from is in `UI/themes/SOURCES.md`; they are all CC0, public domain, or made for Rigorous.

ASIO is a trademark and software of Steinberg Media Technologies GmbH. Rigorous uses the ASIO SDK files that ship inside RtAudio, under the GNU GPL v3 option of Steinberg's dual licence (the other option is Steinberg's proprietary ASIO licensing agreement). Rigorous is itself released under the GPL v3 or later with its source code available, which is what that option requires.
