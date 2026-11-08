// Linux: the file descriptors and timers that plugins ask the host to watch for them. (VST3 has Linux::IRunLoop, CLAP has the
// posix-fd-support and timer-support extensions; on Linux a plugin window has no event loop of its own, so the host's main
// loop calls the plugin back through this list.) Everything here runs on the main thread.
#pragma once
#ifdef __linux__
#include <poll.h>
#include <functional>
#include <vector>

namespace runloop {

using FdFn = std::function<void(int fd, int revents)>;  // revents: POLLIN, POLLOUT, POLLERR...
using TimerFn = std::function<void(int id)>;

// `group` is whatever owns the registration (one plugin's window): removeGroup drops everything it registered.
// `owner` is the plugin object that gave the callback (a VST3 handler), so it can be unregistered by that object. May be null.
void addFd(const void* group, const void* owner, int fd, short events, FdFn fn);
void modifyFd(const void* group, int fd, short events);
void removeFd(const void* group, int fd);
void removeFdsOf(const void* owner);
int addTimer(const void* group, const void* owner, int ms, TimerFn fn);  // returns the timer id (> 0)
void removeTimer(int id);
void removeTimersOf(const void* owner);
void removeGroup(const void* group);

// Used by the main loop: append the descriptors to poll, how long it may sleep (at most `capMs`), and call whatever is ready.
void fillPoll(std::vector<pollfd>& out);
int nextTimeoutMs(int capMs);
void dispatch(const std::vector<pollfd>& polled, size_t first);

}  // namespace runloop
#endif
