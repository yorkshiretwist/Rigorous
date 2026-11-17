// The messages between the engine and a plugin-window helper (rigorous-lv2-ui-gtk2, rigorous-lv2-ui-gtk3).
//
// LV2 plugins whose window uses GTK cannot be shown inside the engine (a process can load only one GTK version, and the engine has
// no GTK). Instead the engine starts a small helper program for the toolkit; the helper loads the plugin's window library, puts the
// window into the host's X11 window with XEmbed (GtkPlug) and talks to the engine over its standard input and output.
//
// A message is a 32-bit payload length, a 32-bit type, then the payload. All numbers are native-endian 32-bit unsigned integers (both
// programs run on one computer); a string is its length (u32) followed by its bytes (no terminator).
#pragma once
#include <stdint.h>

enum {
  // engine -> helper
  BR_OPEN = 1,         // u64 parent X window, float sample rate, string uiBinary, string uiUri, string pluginUri, string bundlePath,
                       // u32 portCount, then portCount strings (the port symbols, in port index order)
  BR_PORT_EVENT = 2,   // u32 port index, u32 size, u32 protocol (0 = a float), bytes[size]
  BR_RESIZE = 3,       // u32 width, u32 height (the host window changed size)
  BR_CLOSE = 4,        // close the window and exit
  BR_MAP_REPLY = 5,    // u32 urid
  BR_UNMAP_REPLY = 6,  // string uri
  // helper -> engine
  BR_OPENED = 101,     // u32 width, u32 height, u64 X window of the plug (the engine resizes it)
  BR_FAILED = 102,     // string message
  BR_WRITE = 103,      // u32 port index, u32 size, u32 protocol, bytes[size]   (the window changed something)
  BR_RESIZE_REQ = 104, // u32 width, u32 height (the window asks the host to resize)
  BR_MAP = 105,        // string uri: the helper needs the URID (it waits for BR_MAP_REPLY)
  BR_UNMAP = 106       // u32 urid (it waits for BR_UNMAP_REPLY)
};
