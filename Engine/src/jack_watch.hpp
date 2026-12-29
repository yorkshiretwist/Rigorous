// JACK keeps a stream running when the device it plays through disappears (PipeWire does this when a USB interface drops out): the
// callbacks go on, but nothing is connected any more. RtAudio connects the ports once and does not look again, so this does.
#pragma once
#include <string>

namespace jackwatch {
// True when a port the stream was connected to is gone, or was replaced by a new one of the same name. `port` says which.
// Connections that somebody changed in a patchbay do not count: those ports still exist. Main thread.
bool portLost(std::string& port);
}
