// Linux: plugin windows. Each window is a top-level X11 window made here; the plugin is attached to it as a child (VST3
// "X11EmbedWindowID", CLAP "x11"), the way Carla and other Linux hosts do it. Main thread only.
#pragma once
#ifdef __linux__
#include "plugin.hpp"

namespace x11gui {

// Called when the user closes a window (x, y: where it was on screen).
extern std::function<void(int nodeId, int x, int y)> onClosed;

bool open(int nodeId, Plugin* p, const std::string& title, int x, int y, bool center, std::string& err);
void close(int nodeId, bool notify);
void closeAll();

// The connection to the X server, or -1 while no window has been opened. Poll it and call processEvents when it is readable
// (and once per loop run: Xlib can hold events it has already read).
int connectionFd();
void processEvents();

}  // namespace x11gui
#endif
