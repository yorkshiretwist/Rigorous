#ifdef __linux__
#include "runloop.hpp"
#include <algorithm>
#include <chrono>
#include <cstdint>

namespace runloop {
namespace {
using Clock = std::chrono::steady_clock;

struct FdEntry { uint64_t id; const void* group; const void* owner; int fd; short events; FdFn fn; };
struct TimerEntry { int id; const void* group; const void* owner; int ms; Clock::time_point next; TimerFn fn; };

std::vector<FdEntry> g_fds;
std::vector<TimerEntry> g_timers;
uint64_t g_nextFd = 1;
std::vector<uint64_t> g_polled;  // the ids of the descriptors handed to poll(), in order
int g_nextTimer = 1;
}  // namespace

void addFd(const void* group, const void* owner, int fd, short events, FdFn fn) {
  for (auto& e : g_fds) if (e.group == group && e.fd == fd) { e.owner = owner; e.events = events; e.fn = std::move(fn); return; }
  g_fds.push_back({g_nextFd++, group, owner, fd, events, std::move(fn)});
}
void modifyFd(const void* group, int fd, short events) {
  for (auto& e : g_fds) if (e.group == group && e.fd == fd) e.events = events;
}
void removeFd(const void* group, int fd) {
  g_fds.erase(std::remove_if(g_fds.begin(), g_fds.end(), [&](const FdEntry& e) { return e.group == group && e.fd == fd; }), g_fds.end());
}
void removeFdsOf(const void* owner) {
  g_fds.erase(std::remove_if(g_fds.begin(), g_fds.end(), [&](const FdEntry& e) { return e.owner == owner; }), g_fds.end());
}
int addTimer(const void* group, const void* owner, int ms, TimerFn fn) {
  ms = std::max(ms, 1);
  int id = g_nextTimer++;
  g_timers.push_back({id, group, owner, ms, Clock::now() + std::chrono::milliseconds(ms), std::move(fn)});
  return id;
}
void removeTimer(int id) {
  g_timers.erase(std::remove_if(g_timers.begin(), g_timers.end(), [&](const TimerEntry& t) { return t.id == id; }), g_timers.end());
}
void removeTimersOf(const void* owner) {
  g_timers.erase(std::remove_if(g_timers.begin(), g_timers.end(), [&](const TimerEntry& t) { return t.owner == owner; }), g_timers.end());
}
void removeGroup(const void* group) {
  g_fds.erase(std::remove_if(g_fds.begin(), g_fds.end(), [&](const FdEntry& e) { return e.group == group; }), g_fds.end());
  g_timers.erase(std::remove_if(g_timers.begin(), g_timers.end(), [&](const TimerEntry& t) { return t.group == group; }), g_timers.end());
}

void fillPoll(std::vector<pollfd>& out) {
  g_polled.clear();
  for (auto& e : g_fds) { out.push_back({e.fd, e.events, 0}); g_polled.push_back(e.id); }
}

int nextTimeoutMs(int capMs) {
  int ms = capMs;
  auto now = Clock::now();
  for (auto& t : g_timers) {
    auto left = std::chrono::duration_cast<std::chrono::milliseconds>(t.next - now).count();
    ms = (int)std::min<long long>(ms, std::max<long long>(left, 0));
  }
  return ms;
}

// A callback may register or unregister anything (including itself), so the work is listed first and each entry is looked up
// again just before it is called.
void dispatch(const std::vector<pollfd>& polled, size_t first) {
  std::vector<std::pair<uint64_t, int>> ready;
  for (size_t i = 0; i < g_polled.size() && first + i < polled.size(); i++)
    if (polled[first + i].revents) ready.push_back({g_polled[i], polled[first + i].revents});
  for (auto& r : ready) {
    FdFn fn;
    int fd = -1;
    for (auto& e : g_fds) if (e.id == r.first) { fn = e.fn; fd = e.fd; break; }
    if (fn) fn(fd, r.second);
  }
  auto now = Clock::now();
  std::vector<int> due;
  for (auto& t : g_timers) if (t.next <= now) due.push_back(t.id);
  for (int id : due) {
    TimerFn fn;
    for (auto& t : g_timers) if (t.id == id) { fn = t.fn; t.next = Clock::now() + std::chrono::milliseconds(t.ms); break; }
    if (fn) fn(id);
  }
}

}  // namespace runloop
#endif
