// Crash reporting for the engine.
//
// Plugins run inside the engine process, so a plugin that crashes takes the engine down with it. We cannot keep the process alive
// (the plugin's memory may be damaged), but just before it dies the engine writes a small file saying which plugin it was running.
// The app reads that file, restarts the engine and reopens the project with the guilty plugin left out.
//
// Every call into plugin code is wrapped in a `crash::Scope`, which records the plugin's node id for the current thread's role (the
// audio thread, or the main thread, which also runs plugin windows). The file is named by the environment variable
// RIGOROUS_CRASH_FILE and holds {"node": <id or null>, "where": "audio"|"main", "reason": "..."}.
#pragma once
#include <atomic>
#include <climits>

namespace crash {

constexpr int kNone = INT_MIN;
inline std::atomic<int> g_audioNode{kNone};  // the plugin the audio thread is inside right now
inline std::atomic<int> g_mainNode{kNone};   // the plugin the main thread is inside right now

// Marks "this thread is running plugin `id`" until it goes out of scope (nested scopes restore the outer one).
struct Scope {
  std::atomic<int>& slot;
  int prev;
  Scope(std::atomic<int>& s, int id) : slot(s), prev(s.load(std::memory_order_relaxed)) { s.store(id, std::memory_order_relaxed); }
  ~Scope() { slot.store(prev, std::memory_order_relaxed); }
  Scope(const Scope&) = delete;
  Scope& operator=(const Scope&) = delete;
};

// The file of the plugin being loaded right now (set by the main thread around plugin.add), so a crash while a plugin starts up
// can be blamed on it even though it has no node id yet. Empty when no load is in progress.
inline char g_loadPath[512] = {0};

// Installs the crash handlers. Does nothing when RIGOROUS_CRASH_FILE is not set.
void install();

}  // namespace crash
