#include "engine.hpp"
#include <cmath>
#include "crash.hpp"
#include "devname.hpp"
#include "platform.hpp"
#include <chrono>
#include <cstring>
#include <set>
#include <thread>
#ifdef _WIN32
#include <psapi.h>
#include <tlhelp32.h>
#else
#include <dirent.h>
#include <unistd.h>
#include <fstream>
#endif
#ifdef __linux__
#include <pthread.h>
#include <sys/resource.h>
#endif


namespace {
std::vector<std::string> channelLabels(int n, bool input) {
  if (n == 1) return {input ? "In" : "Out"};
  if (n == 2) return {"L", "R"};
  std::vector<std::string> v;
  for (int i = 1; i <= n; i++) v.push_back(std::to_string(i));
  return v;
}
int portIndex(const json& id) {
  std::string s = id.is_string() ? id.get<std::string>() : "";
  return s.size() > 1 ? std::atoi(s.c_str() + 1) : 0;
}
bool applyFilter(const Filter& f, const MidiEv& e, MidiEv& o) {
  uint8_t type = e.st & 0xF0;
  int ch = (e.st & 0x0F) + 1;
  if (f.ch && ch != f.ch) return false;
  o = e;
  switch (type) {
    case 0x80: case 0x90: {
      if (!f.notes || e.d1 < f.lo || e.d1 > f.hi) return false;
      int n = e.d1 + f.tr;
      if (n < 0 || n > 127) return false;
      o.d1 = (uint8_t)n;
      return true;
    }
    case 0xB0: case 0xA0: case 0xD0: return f.cc;
    case 0xC0: return f.pc;
    case 0xE0: return f.pb;
  }
  return true;
}
}  // namespace

Engine::Engine() {}
Engine::~Engine() { audioStop(); midiSetInputs({}); midiSetOutputs({}); }

// ---------- devices ----------
static json probeApi(RtAudio& r, RtAudio::Api api) {
  json a = {{"api", RtAudio::getApiName(api)}, {"name", RtAudio::getApiDisplayName(api)}, {"devices", json::array()}};
  unsigned defOut = r.getDefaultOutputDevice();
  for (unsigned id : r.getDeviceIds()) {
    RtAudio::DeviceInfo di = r.getDeviceInfo(id);
    a["devices"].push_back({{"id", id}, {"name", di.name}, {"inputs", di.inputChannels}, {"outputs", di.outputChannels}, {"sampleRates", di.sampleRates}, {"preferredRate", di.preferredSampleRate}, {"isDefault", id == defOut}});
  }
  return a;
}

json Engine::audioDevices() {
  json out = json::array();
  std::vector<RtAudio::Api> apis;
  RtAudio::getCompiledApi(apis);
  for (auto api : apis) {
    if (api == RtAudio::RTAUDIO_DUMMY) continue;
    std::string key = RtAudio::getApiName(api);
    // An open ASIO stream blocks probing (ASIO allows one client), so reuse the earlier list while it runs.
    if (running_ && apiName_ == key && key == "asio") {
      if (apiCache_.count(key)) out.push_back(apiCache_[key]);
      continue;
    }
    RtAudio r(api);
    json a = probeApi(r, api);
    apiCache_[key] = a;
    if (key == "jack" && a["devices"].empty()) continue;  // no JACK server is running: do not offer the driver
    out.push_back(a);
  }
  return out;
}

// ---------- performance ----------
static uint64_t procCpuNs() {
#ifdef _WIN32
  FILETIME c, e, k, u;
  if (!GetProcessTimes(GetCurrentProcess(), &c, &e, &k, &u)) return 0;
  auto v = [](FILETIME f) { return ((uint64_t)f.dwHighDateTime << 32 | f.dwLowDateTime) * 100ull; };
  return v(k) + v(u);
#else
  std::ifstream f("/proc/self/stat");
  std::string s((std::istreambuf_iterator<char>(f)), std::istreambuf_iterator<char>());
  size_t p = s.rfind(')');
  if (p == std::string::npos) return 0;
  unsigned long long ut = 0, st = 0;
  // fields after the command name: state ppid pgrp session tty tpgid flags minflt cminflt majflt cmajflt utime stime
  if (sscanf(s.c_str() + p + 2, "%*c %*d %*d %*d %*d %*d %*u %*u %*u %*u %*u %llu %llu", &ut, &st) != 2) return 0;
  return (uint64_t)((ut + st) * (1000000000.0 / (double)sysconf(_SC_CLK_TCK)));
#endif
}
static uint64_t procRamBytes() {
#ifdef _WIN32
  PROCESS_MEMORY_COUNTERS pmc{};
  if (K32GetProcessMemoryInfo(GetCurrentProcess(), &pmc, sizeof(pmc))) return (uint64_t)pmc.WorkingSetSize;
  return 0;
#else
  std::ifstream f("/proc/self/statm");
  unsigned long long total = 0, rss = 0;
  f >> total >> rss;
  return (uint64_t)rss * (uint64_t)sysconf(_SC_PAGESIZE);
#endif
}
// One thread of this process: its total CPU time, and what started it. On Windows that is the module the thread's entry point lies in
// (a plugin's own DLL when a plugin made the thread); on Linux it is the thread's name.
struct ThreadSample { uint64_t id = 0, cpuNs = 0; std::string owner; int prio = 0; bool generic = false; };
static std::vector<ThreadSample> sampleThreads() {
  std::vector<ThreadSample> out;
#ifdef _WIN32
  using QueryFn = LONG(NTAPI*)(HANDLE, int, PVOID, ULONG, PULONG);
  static QueryFn query = (QueryFn)GetProcAddress(GetModuleHandleW(L"ntdll.dll"), "NtQueryInformationThread");
  HANDLE snap = CreateToolhelp32Snapshot(TH32CS_SNAPTHREAD, 0);
  if (snap == INVALID_HANDLE_VALUE) return out;
  DWORD pid = GetCurrentProcessId();
  HMODULE self = GetModuleHandleW(nullptr);
  THREADENTRY32 te{}; te.dwSize = sizeof te;
  auto v = [](FILETIME f) { return ((uint64_t)f.dwHighDateTime << 32 | f.dwLowDateTime) * 100ull; };
  for (BOOL ok = Thread32First(snap, &te); ok; ok = Thread32Next(snap, &te)) {
    if (te.th32OwnerProcessID != pid) continue;
    HANDLE h = OpenThread(THREAD_QUERY_INFORMATION, FALSE, te.th32ThreadID);
    if (!h) continue;
    FILETIME c, e, k, u;
    if (GetThreadTimes(h, &c, &e, &k, &u)) {
      ThreadSample s; s.id = te.th32ThreadID; s.cpuNs = v(k) + v(u); s.prio = GetThreadPriority(h);
      PVOID start = nullptr;
      HMODULE hm = nullptr;
      if (query && query(h, 9 /* ThreadQuerySetWin32StartAddress */, &start, sizeof start, nullptr) == 0 && start &&
          GetModuleHandleExW(GET_MODULE_HANDLE_EX_FLAG_FROM_ADDRESS | GET_MODULE_HANDLE_EX_FLAG_UNCHANGED_REFCOUNT, (LPCWSTR)start, &hm)) {
        wchar_t w[MAX_PATH]; DWORD n = GetModuleFileNameW(hm, w, MAX_PATH);
        std::wstring ws(w, n);
        size_t sl = ws.find_last_of(L"\\/");
        if (sl != std::wstring::npos) ws = ws.substr(sl + 1);
        int bytes = WideCharToMultiByte(CP_UTF8, 0, ws.c_str(), (int)ws.size(), nullptr, 0, nullptr, nullptr);
        if (bytes > 0) { s.owner.resize((size_t)bytes); WideCharToMultiByte(CP_UTF8, 0, ws.c_str(), (int)ws.size(), s.owner.data(), bytes, nullptr, nullptr); }
        if (hm == self) s.owner = "Rigorous engine";
        else {
          std::string lo = s.owner; for (auto& ch : lo) ch = (char)std::tolower((unsigned char)ch);
          // threads started through the C runtime or the system show that DLL, which says nothing about who wanted the thread
          for (const char* g : {"ntdll", "kernel32", "kernelbase", "ucrtbase", "msvcp", "vcruntime", "msvcr"}) if (lo.rfind(g, 0) == 0) s.generic = true;
        }
      }
      out.push_back(std::move(s));
    }
    CloseHandle(h);
  }
  CloseHandle(snap);
#else
  if (DIR* d = opendir("/proc/self/task")) {
    while (dirent* de = readdir(d)) {
      if (de->d_name[0] < '0' || de->d_name[0] > '9') continue;
      std::ifstream f(std::string("/proc/self/task/") + de->d_name + "/stat");
      std::string st((std::istreambuf_iterator<char>(f)), std::istreambuf_iterator<char>());
      size_t a = st.find('('), b = st.rfind(')');
      if (a == std::string::npos || b == std::string::npos || b < a) continue;
      unsigned long long ut = 0, stm = 0;
      if (sscanf(st.c_str() + b + 2, "%*c %*d %*d %*d %*d %*d %*u %*u %*u %*u %*u %llu %llu", &ut, &stm) != 2) continue;
      ThreadSample s; s.id = (uint64_t)std::atoll(de->d_name); s.owner = st.substr(a + 1, b - a - 1);
      s.cpuNs = (uint64_t)((ut + stm) * (1000000000.0 / (double)sysconf(_SC_CLK_TCK)));
      out.push_back(std::move(s));
    }
    closedir(d);
  }
#endif
  return out;
}
struct BusyTimer {
  std::atomic<uint64_t>& a; uint64_t t0 = wallNs();
  explicit BusyTimer(std::atomic<uint64_t>& x) : a(x) {}
  ~BusyTimer() { a.fetch_add(wallNs() - t0, std::memory_order_relaxed); }
};

// CPU is a percentage of one core (as the Task Manager's "per core" view); the audio load is a percentage of real time (100 means the callback takes as long as the audio it makes).
json Engine::perf(bool threads) {
  uint64_t now = wallNs(), proc = procCpuNs(), audio = audioNs_.load(std::memory_order_relaxed);
  double dw = perfWall_ ? (double)(now - perfWall_) : 0;
  json r;
  r["cpu"] = dw > 0 ? (double)(proc - perfProc_) / dw * 100.0 : 0.0;
  r["ram"] = procRamBytes();
  r["audio"] = dw > 0 ? (double)(audio - perfAudio_) / dw * 100.0 : 0.0;
  r["cores"] = (int)std::thread::hardware_concurrency();
  json nodes = json::array();
  for (auto& kv : nodes_) {
    NodeRT& n = *kv.second;
    if (n.kind != NodeRT::Plug) continue;
    uint64_t b = n.busyNs.load(std::memory_order_relaxed), pb = perfBusy_.count(kv.first) ? perfBusy_[kv.first] : b;
    perfBusy_[kv.first] = b;
    nodes.push_back({{"nodeId", kv.first}, {"cpu", dw > 0 ? (double)(b - pb) / dw * 100.0 : 0.0}});
  }
  r["nodes"] = nodes;
  if (threads) {
    // each thread's CPU since the last reading that asked for threads; the first reading has nothing to compare with and reports 0
    uint64_t audioTid = g_audioThreadId.load(std::memory_order_relaxed);
    std::map<uint64_t, uint64_t> seen;
    json list = json::array();
    for (auto& s : sampleThreads()) {
      auto it = perfThreads_.find(s.id);
      double cpu = dw > 0 && it != perfThreads_.end() ? (double)(s.cpuNs - it->second) / dw * 100.0 : 0.0;
      seen[s.id] = s.cpuNs;
      list.push_back({{"id", s.id}, {"cpu", cpu}, {"owner", s.owner}, {"prio", s.prio}, {"generic", s.generic}, {"audio", s.id == audioTid}});  // (never true on Linux, where the audio thread's id is not a system thread id)
    }
    perfThreads_.swap(seen);
    r["threads"] = list;
  } else perfThreads_.clear();
  perfWall_ = now; perfProc_ = proc; perfAudio_ = audio;
  return r;
}

json Engine::audioStatus() {
  return {{"running", running_}, {"api", apiName_}, {"device", deviceName_}, {"sampleRate", sr_}, {"bufferSize", block_}, {"inputs", inCh_}, {"outputs", outCh_}, {"error", rtError()},
          {"waiting", waiting_}, {"glitches", glitches_}};
}

// RtAudio reports from whichever thread is running. A stream that has lost its device can report many times a second.
void Engine::onRtError(RtAudioErrorType type, const std::string& msg) {
  std::lock_guard<std::mutex> l(rtErrMx_);
  lastRtError_ = msg;
  if (type == RTAUDIO_DEVICE_DISCONNECT) deviceGone_ = true;
  uint64_t now = wallNs();
  if (msg == rtErrLast_ && now - rtErrAt_ < 10000000000ull) { rtErrRepeats_++; return; }
  if (rtErrRepeats_) LOGF("RtAudio: (the last message was repeated %u times)", rtErrRepeats_);
  LOGF("RtAudio: %s", msg.c_str());
  rtErrLast_ = msg; rtErrAt_ = now; rtErrRepeats_ = 0;
}
std::string Engine::rtError() { std::lock_guard<std::mutex> l(rtErrMx_); return lastRtError_; }

json Engine::audioStart(const json& cfg, std::string& err) {
  audioStop();
  glitches_ = 0;
  openAudio(cfg, false, err);
  return audioStatus();
}

void Engine::audioStop() {
  waiting_ = false;
  if (rt_) LOGF("audio stopped");
  closeAudio();
}

json Engine::openAudio(const json& cfg, bool strict, std::string& err) {
  struct Busy { bool& b; explicit Busy(bool& x) : b(x) { b = true; } ~Busy() { b = false; } };
  closeAudio();
  Busy busy(busy_);
  std::vector<RtAudio::Api> apis;
  RtAudio::getCompiledApi(apis);
  RtAudio::Api api = apis.empty() ? RtAudio::UNSPECIFIED : apis[0];
  std::string want = cfg.value("api", "");
  if (want.empty())  // no choice made yet: the driver that shares the device and works everywhere that system has it
    for (const char* pref : {"wasapi", "core", "pulse", "alsa", "jack", "asio"}) {
      bool found = false;
      for (auto a : apis) if (RtAudio::getApiName(a) == pref) { api = a; found = true; }
      if (found) break;
    }
  for (auto a : apis) if (RtAudio::getApiName(a) == want) api = a;
  { std::lock_guard<std::mutex> l(rtErrMx_); lastRtError_.clear(); }
  deviceGone_ = false;
  auto why = [this](const char* otherwise) { std::string e = rtError(); return e.empty() ? std::string(otherwise) : e; };
  rt_ = std::make_unique<RtAudio>(api, [this](RtAudioErrorType t, const std::string& m) { onRtError(t, m); });
  apiName_ = RtAudio::getApiName(api);
  // ASIO cannot be probed once its stream is open, so remember its device list now. Without this, starting on ASIO at launch
  // (from the saved settings) left the settings dialog with no ASIO entry at all.
  if (apiName_ == "asio") apiCache_[apiName_] = probeApi(*rt_, api);
  unsigned id = rt_->getDefaultOutputDevice();
  std::string dev = cfg.value("device", "");
  if (!dev.empty()) {  // by name; a name saved from another USB port still finds its device
    std::vector<unsigned> ids = rt_->getDeviceIds();
    std::vector<std::string> names;
    for (unsigned d : ids) names.push_back(rt_->getDeviceInfo(d).name);
    int k = devnames::audioResolve(dev, names);
    if (k >= 0) id = ids[(size_t)k];
    else if (strict) { err = "the device is not connected"; rt_.reset(); return {}; }
  }
  RtAudio::DeviceInfo info = rt_->getDeviceInfo(id);
  if (info.outputChannels == 0) { err = "that device has no outputs"; rt_.reset(); return {}; }
  deviceName_ = info.name;
  sr_ = cfg.value("sampleRate", 48000u);
  if (std::find(info.sampleRates.begin(), info.sampleRates.end(), sr_) == info.sampleRates.end()) sr_ = info.preferredSampleRate;
  unsigned bf = std::clamp(cfg.value("bufferSize", 512u), 32u, (unsigned)CAP);
  RtAudio::StreamParameters outP{id, std::min(info.outputChannels, 32u), 0}, inP{id, std::min(info.inputChannels, 32u), 0};
  bool useIn = cfg.value("useInput", true) && info.inputChannels > 0;
  RtAudio::StreamOptions opt;
  opt.flags = RTAUDIO_NONINTERLEAVED | RTAUDIO_SCHEDULE_REALTIME;
  opt.streamName = "Rigorous";
  RtAudioErrorType r = rt_->openStream(&outP, useIn ? &inP : nullptr, RTAUDIO_FLOAT32, sr_, &bf, &Engine::rtCallback, this, &opt);
  if (r != RTAUDIO_NO_ERROR) { err = why("could not open the audio device"); rt_.reset(); return {}; }
  block_ = bf;
  outCh_ = (int)outP.nChannels;
  inCh_ = useIn ? (int)inP.nChannels : 0;
  sr_ = rt_->getStreamSampleRate();
  auto ain = std::make_shared<NodeRT>(); ain->kind = NodeRT::AudioIn; ain->id = -1; ain->allocate(0, inCh_, CAP);
  auto aout = std::make_shared<NodeRT>(); aout->kind = NodeRT::AudioOut; aout->id = -2; aout->allocate(outCh_, 0, CAP);
  nodes_[-1] = ain; nodes_[-2] = aout;
  for (auto& n : nodes_) if (n.second->plugin) n.second->plugin->prepare(sr_, (int)block_);
  // MIDI that came in while audio was stopped is stale, and may have held the note-offs of notes that were sounding
  for (auto& n : nodes_) if (n.second->kind == NodeRT::MidiIn) { uint32_t v; while (n.second->ring->pop(v)) {} n.second->release = true; }
  samples_ = 0;
  rebuild();
  lastBlock_ = 0; lastFaults_ = -1; rtPriority_ = -1; warmUp_ = std::max(8u, sr_ / 2 / std::max(1u, block_));
  { BlockReport old; while (reports_.pop(old)) {} }
  if (rt_->startStream() != RTAUDIO_NO_ERROR) { err = why("could not start the stream"); closeAudio(); return {}; }
  running_ = true;
  audioCfg_ = cfg;
  seenBlocks_ = blocks_.load(); watchAt_ = paceAt_ = portsAt_ = wallNs(); paceFrames_ = frames_.load(); stallNs_ = 0; stuckLogged_ = prioLogged_ = false;
  LOGF("audio started: %s, %s, %u Hz, %u samples (%.1f ms), %d in, %d out", apiName_.c_str(), deviceName_.c_str(), sr_, block_, 1000.0 * block_ / sr_, inCh_, outCh_);
  return audioStatus();
}

void Engine::closeAudio(bool dead) {
  bool was = busy_;
  busy_ = true;
  if (rt_) {
    if (apiName_ == "jack") {
      // Not stopStream(): it waits for the next callback, and waits for ever if the server has stopped calling. If the server went away
      // RtAudio is already closing the stream on a thread of its own: let it finish.
      if (deviceGone_) { for (int i = 0; i < 50 && rt_->isStreamOpen(); i++) plat::sleepMs(20); plat::sleepMs(50); }
    } else if (!dead && !deviceGone_ && rt_->isStreamRunning()) rt_->stopStream();
    if (rt_->isStreamOpen()) rt_->closeStream();
    rt_.reset();
  }
  running_ = false;
  inBlock_ = false;
  if (nodes_.count(-1)) { zombies_.push_back(nodes_[-1]); nodes_.erase(-1); }
  if (nodes_.count(-2)) { zombies_.push_back(nodes_[-2]); nodes_.erase(-2); }
  rebuild();
  zombies_.clear();
  inCh_ = outCh_ = 0;
  busy_ = was;
}

int Engine::rtCallback(void* out, void* in, unsigned frames, double, RtAudioStreamStatus status, void* user) {
  static_cast<Engine*>(user)->audioBlock(static_cast<float*>(in), static_cast<float*>(out), frames, status != 0);
  return 0;
}

// Audio thread: makes one block, and notes anything that went wrong with it.
void Engine::audioBlock(float* in, float* out, unsigned frames, bool dropout) {
  uint64_t t0 = wallNs();
  inBlock_.store(true, std::memory_order_relaxed);
  slowNode_ = 0; slowNs_ = 0;
  process(in, out, frames);
  BlockReport r;
  checkOutput(out, std::min(frames, (unsigned)CAP), r);
  uint64_t t1 = wallNs();
  double period = 1e9 * frames / std::max(1u, sr_);
#ifdef __linux__
  rusage ru{};
  if (getrusage(RUSAGE_THREAD, &ru) == 0) { if (lastFaults_ >= 0) r.faults = (uint32_t)(ru.ru_majflt - lastFaults_); lastFaults_ = ru.ru_majflt; }
  if (rtPriority_.load(std::memory_order_relaxed) < 0) {
    int policy = 0; sched_param sp{};
    if (pthread_getschedparam(pthread_self(), &policy, &sp) == 0) rtPriority_.store((policy & 0xFF) == SCHED_FIFO || (policy & 0xFF) == SCHED_RR ? sp.sched_priority : 0, std::memory_order_relaxed);
  }
#endif
  if (warmUp_) warmUp_--;  // the first blocks after a start are often irregular
  else {
    if (t1 - t0 > period) r.what |= BlockReport::Slow;
    // drivers that share the device call in small bursts, so only a gap no buffering would cover counts
    if (lastBlock_ && t0 - lastBlock_ > std::max(3 * period, period + 20e6)) r.what |= BlockReport::Late;
    if (dropout) r.what |= BlockReport::Driver;
  }
  if (r.what) {
    r.blockMs = (float)((t1 - t0) / 1e6);
    r.gapMs = lastBlock_ ? (float)((t0 - lastBlock_) / 1e6) : 0.f;
    r.slowNode = slowNode_; r.slowMs = (float)(slowNs_ / 1e6);
    reports_.push(r);
  }
  lastBlock_ = t0;
  frames_.fetch_add(frames, std::memory_order_relaxed);
  inBlock_.store(false, std::memory_order_relaxed);
}

void Engine::checkOutput(float* out, unsigned frames, BlockReport& r) {
  auto valid = [](const float* p, unsigned n) { bool ok = true; for (unsigned i = 0; i < n; i++) ok &= std::fabs(p[i]) < 1e9f; return ok; };  // false for NaN too
  bool bad = false;
  for (int c = 0; c < outCh_; c++) {
    float* p = out + (size_t)c * frames;
    if (!valid(p, frames)) { bad = true; std::memset(p, 0, sizeof(float) * frames); continue; }
    float peak = 0;
    for (unsigned i = 0; i < frames; i++) peak = std::max(peak, std::fabs(p[i]));
    r.peak = std::max(r.peak, peak);
  }
  if (r.peak > 1.f) r.what |= BlockReport::Clip;
  if (!bad) return;
  r.what |= BlockReport::Invalid;
  if (Graph* g = graph_.load(std::memory_order_acquire))
    for (NodeRT* n : g->order) {
      if (n->kind != NodeRT::Plug) continue;
      for (auto& ch : n->out) if (!valid(ch.data(), frames)) { r.badNode = n->id; return; }
    }
}

json Engine::midiInputs() {
  json out = json::array();
  try {
    RtMidiIn m(RtMidi::UNSPECIFIED, "Rigorous");
    std::vector<std::string> raw = midiPortNames(m), canon = devnames::midiCanonicalList(raw);
    for (size_t i = 0; i < raw.size(); i++) out.push_back({{"name", canon[i]}, {"raw", raw[i]}});
  } catch (...) {}
  return out;
}

std::vector<std::string> Engine::midiResolve(const std::vector<std::string>& names, bool output) {
  std::vector<std::string> raw;
  try {
    if (output) { RtMidiOut m(RtMidi::UNSPECIFIED, "Rigorous"); raw = midiPortNames(m); }
    else { RtMidiIn m(RtMidi::UNSPECIFIED, "Rigorous"); raw = midiPortNames(m); }
  } catch (...) {}
  std::vector<std::string> canon = devnames::midiCanonicalList(raw), out;
  for (auto& n : names) {
    int i = devnames::midiResolve(n, raw, canon);
    out.push_back(i >= 0 ? canon[(size_t)i] : n);  // an unplugged device keeps its name
  }
  return out;
}

void Engine::midiCallback(double, std::vector<unsigned char>* msg, void* user) {
  auto* d = static_cast<MidiDev*>(user);
  d->eng->onMidi(d->name, d->ring.get(), *msg);
}

void Engine::midiSetInputs(const std::vector<std::string>& wanted) {
  std::vector<std::string> names;
  for (auto& n : midiResolve(wanted, false)) if (std::find(names.begin(), names.end(), n) == names.end()) names.push_back(n);
  // close devices that are no longer wanted
  for (auto it = midiDevs_.begin(); it != midiDevs_.end();) {
    if (std::find(names.begin(), names.end(), (*it)->name) == names.end()) {
      (*it)->in.reset();
      if (nodes_.count((*it)->nodeId)) { zombies_.push_back(nodes_[(*it)->nodeId]); nodes_.erase((*it)->nodeId); }
      it = midiDevs_.erase(it);
    } else ++it;
  }
  std::vector<std::string> raw;
  try { RtMidiIn m(RtMidi::UNSPECIFIED, "Rigorous"); raw = midiPortNames(m); } catch (...) {}
  for (auto& name : names) {
    MidiDev* dev = nullptr;
    for (auto& d : midiDevs_) if (d->name == name) dev = d.get();
    if (!dev) {
      auto d = std::make_unique<MidiDev>();
      d->eng = this; d->name = name; d->ring = std::make_unique<MidiRing>();
      d->nodeId = -(1000 + nextId_++);
      auto n = std::make_shared<NodeRT>();
      n->kind = NodeRT::MidiIn; n->id = d->nodeId; n->midiDevice = name; n->ring = d->ring.get(); n->allocate(0, 0, 1);
      nodes_[n->id] = n;
      dev = d.get();
      midiDevs_.push_back(std::move(d));
    }
    if (!dev->in && !openMidi(*dev, raw)) LOGF("MIDI input not available: %s", name.c_str());
  }
  rebuild();
  zombies_.clear();
}

// Opens the port that `d` means, if it is in the list `raw` (and no other device has it open).
bool Engine::openMidi(MidiDev& d, const std::vector<std::string>& raw) {
  int port = devnames::midiResolve(d.name, raw, devnames::midiCanonicalList(raw));
  if (port < 0) return false;
  for (auto& o : midiDevs_) if (o->in && o->raw == raw[(size_t)port]) return false;
  try {
    auto in = std::make_unique<RtMidiIn>(RtMidi::UNSPECIFIED, "Rigorous");
    in->setCallback(&Engine::midiCallback, &d);
    in->ignoreTypes(true, true, true);
    in->openPort((unsigned)port, "in");
    // without this, closing the port of a device that has been unplugged can throw from a destructor, which ends the program
    in->setErrorCallback([](RtMidiError::Type, const std::string& m, void*) { LOGF("MIDI: %s", m.c_str()); });
    d.in = std::move(in); d.raw = raw[(size_t)port];
    LOGF("MIDI input opened: %s", d.name.c_str());
    return true;
  } catch (std::exception& e) { LOGF("MIDI error: %s", e.what()); }
  return false;
}
bool Engine::openMidi(MidiOutDev& d, const std::vector<std::string>& raw) {
  int port = devnames::midiResolve(d.name, raw, devnames::midiCanonicalList(raw));
  if (port < 0) return false;
  for (auto& o : midiOutDevs_) if (o->out && o->raw == raw[(size_t)port]) return false;
  try {
    auto out = std::make_unique<RtMidiOut>(RtMidi::UNSPECIFIED, "Rigorous");
    out->openPort((unsigned)port, "out");
    out->setErrorCallback([](RtMidiError::Type, const std::string&, void*) {});  // sending to a device that has gone fails every time
    std::lock_guard<std::mutex> l(d.mx);
    d.out = std::move(out); d.raw = raw[(size_t)port];
    LOGF("MIDI output opened: %s", d.name.c_str());
    return true;
  } catch (std::exception& e) { LOGF("MIDI output error: %s", e.what()); }
  return false;
}

void Engine::setBindings(const json& b) {
  auto v = std::make_shared<std::vector<Binding>>();
  for (auto& x : b) {
    Binding bi;
    bi.device = x.value("device", "any");
    bi.ch = x.contains("ch") && x["ch"].is_number() ? x["ch"].get<int>() : 0;
    bi.type = x.value("type", "");
    bi.num = x.contains("num") && x["num"].is_number() ? x["num"].get<int>() : -1;
    v->push_back(bi);
  }
  std::lock_guard<std::mutex> l(bindMx_);
  bindings_ = v;
}

void Engine::onMidi(const std::string& device, MidiRing* ring, const std::vector<unsigned char>& msg) {
  if (msg.size() < 2 || msg[0] >= 0xF0) return;
  uint8_t st = msg[0], d1 = msg[1], d2 = msg.size() > 2 ? msg[2] : 0;
  uint8_t type = st & 0xF0;
  int ch = (st & 0x0F) + 1;
  std::string t; int num = d1, val = d2;
  if (type == 0x90 && d2 > 0) t = "note";
  else if (type == 0x80 || type == 0x90) { t = "note"; val = 0; }
  else if (type == 0xB0) t = "cc";
  else if (type == 0xC0) { t = "pc"; val = d1; }
  else if (type == 0xE0) { t = "pb"; num = -1; val = ((d2 << 7) | d1) - 8192; }
  // A message that matches a trigger is reported to the app, but it still flows on to the graph: monitors, port dots and wires see every message.
  if (!t.empty()) {
    bool matched = false;
    std::shared_ptr<std::vector<Binding>> b;
    { std::lock_guard<std::mutex> l(bindMx_); b = bindings_; }
    for (auto& x : *b)
      if ((x.device == "any" || x.device == device) && (x.ch == 0 || x.ch == ch) && x.type == t && (x.num < 0 || x.num == num)) matched = true;
    if (matched || learn_) {
      std::lock_guard<std::mutex> l(evMx_);
      if (midiOut_.size() < 2000) midiOut_.push_back({{"device", device}, {"ch", ch}, {"type", t}, {"num", num}, {"val", val}});
    }
  }
  ring->push((uint32_t)st << 16 | (uint32_t)d1 << 8 | d2);
}

json Engine::midiOutputs() {
  json out = json::array();
  try {
    RtMidiOut m(RtMidi::UNSPECIFIED, "Rigorous");
    std::vector<std::string> raw = midiPortNames(m), canon = devnames::midiCanonicalList(raw);
    for (size_t i = 0; i < raw.size(); i++) out.push_back({{"name", canon[i]}, {"raw", raw[i]}});
  } catch (...) {}
  return out;
}

void Engine::midiSetOutputs(const std::vector<std::string>& wanted) {
  std::vector<std::string> names;
  for (auto& n : midiResolve(wanted, true)) if (std::find(names.begin(), names.end(), n) == names.end()) names.push_back(n);
  // close devices that are no longer wanted (the graph is rebuilt first so the audio thread has stopped using their nodes)
  std::vector<std::unique_ptr<MidiOutDev>> closing;
  for (auto it = midiOutDevs_.begin(); it != midiOutDevs_.end();) {
    if (std::find(names.begin(), names.end(), (*it)->name) == names.end()) {
      if (nodes_.count((*it)->nodeId)) { zombies_.push_back(nodes_[(*it)->nodeId]); nodes_.erase((*it)->nodeId); }
      closing.push_back(std::move(*it));
      it = midiOutDevs_.erase(it);
    } else ++it;
  }
  std::vector<std::string> raw;
  try { RtMidiOut m(RtMidi::UNSPECIFIED, "Rigorous"); raw = midiPortNames(m); } catch (...) {}
  for (auto& name : names) {
    MidiOutDev* dev = nullptr;
    for (auto& d : midiOutDevs_) if (d->name == name) dev = d.get();
    if (!dev) {
      auto d = std::make_unique<MidiOutDev>();
      d->name = name; d->ring = std::make_unique<MidiRing>();
      d->nodeId = -(1000 + nextId_++);
      auto n = std::make_shared<NodeRT>();
      n->kind = NodeRT::MidiOut; n->id = d->nodeId; n->midiDevice = name; n->ring = d->ring.get(); n->allocate(0, 0, 1);
      nodes_[n->id] = n;
      dev = d.get();
      d->th = std::thread([dev] {
        uint32_t v;
        std::vector<unsigned char> msg;
        while (!dev->stop.load()) {
          bool any = false;
          while (dev->ring->pop(v)) {
            any = true;
            uint8_t st = (uint8_t)(v >> 16);
            msg.assign({st, (uint8_t)(v >> 8)});
            if ((st & 0xF0) != 0xC0 && (st & 0xF0) != 0xD0) msg.push_back((uint8_t)v);
            std::lock_guard<std::mutex> l(dev->mx);
            try { if (dev->out) dev->out->sendMessage(&msg); } catch (...) {}
          }
          if (!any) plat::sleepMs(1);
        }
      });
      midiOutDevs_.push_back(std::move(d));
    }
    if (!dev->out && !openMidi(*dev, raw)) LOGF("MIDI output not available: %s", name.c_str());
  }
  rebuild();
  zombies_.clear();
  for (auto& d : closing) { d->stop = true; if (d->th.joinable()) d->th.join(); }
}

// ---------- nodes ----------
json Engine::nodeJson(NodeRT& n) {
  json j = {{"nodeId", n.id}, {"numIn", n.nIn}, {"numOut", n.nOut}};
  if (n.plugin) {
    j["name"] = n.plugin->name;
    j["vendor"] = n.plugin->vendor;
    j["acceptsMidi"] = n.plugin->acceptsMidi;
    j["producesMidi"] = n.plugin->producesMidi;
    j["hasGui"] = n.plugin->hasGui();
    j["inLabels"] = channelLabels(n.nIn, true);
    j["outLabels"] = channelLabels(n.nOut, false);
    j["outBusEnds"] = n.plugin->outBusEnds;
    j["autoOut"] = n.plugin->autoOut;
  }
  return j;
}
json Engine::describeNode(int id) { auto it = nodes_.find(id); return it == nodes_.end() ? json() : nodeJson(*it->second); }

int Engine::addPlugin(const std::string& format, const std::string& path, const std::string& uid, json& info, std::string& err) {
  std::unique_ptr<Plugin> p;
  if (format == "clap") p = loadClap(path, uid, err);
#ifdef RIGOROUS_HAS_LV2
  else if (format == "lv2") p = loadLv2(path, uid, err);
#endif
  else if (format == "vst3") p = loadVst3(path, uid, err);
  else err = "this build cannot load " + format + " plugins";
  if (!p) return 0;
  if (!p->prepare(sr_, (int)block_)) { err = "the plugin refused to start (prepare failed)"; return 0; }
  if (p->numIn > 64 || p->numOut > 64) { err = "too many channels"; return 0; }
  auto n = std::make_shared<NodeRT>();
  n->kind = NodeRT::Plug; n->id = nextId_++;
  n->allocate(p->numIn, p->numOut, CAP);
  n->plugin = std::move(p);
  nodes_[n->id] = n;
  { int nid = n->id; n->plugin->onEdit = [this, nid](const std::string& pid, double v) { paramEdited(nid, pid, v); }; }
  info = nodeJson(*n);
  info["format"] = format;
  return n->id;
}

void Engine::removeNode(int id) {
  auto it = nodes_.find(id);
  if (it == nodes_.end()) return;
  zombies_.push_back(it->second);
  nodes_.erase(it);
  rebuild();
  zombies_.clear();
}

void Engine::paramEdited(int nodeId, const std::string& id, double v) {
  std::lock_guard<std::mutex> l(parMx_);
  if (parDirty_.size() < 5000) parDirty_[{nodeId, id}] = v;
}

Plugin* Engine::plugin(int id) { auto it = nodes_.find(id); return it == nodes_.end() ? nullptr : it->second->plugin.get(); }

void Engine::setFlags(int id, const json& f) {
  auto it = nodes_.find(id);
  if (it == nodes_.end()) return;
  if (f.contains("power")) it->second->power = f["power"].get<bool>();
  if (f.contains("bypass")) it->second->bypass = f["bypass"].get<bool>();
}

NodeRT* Engine::byRef(const json& ref) {
  if (ref.is_number_integer()) { auto it = nodes_.find(ref.get<int>()); return it == nodes_.end() ? nullptr : it->second.get(); }
  std::string s = ref.is_string() ? ref.get<std::string>() : "";
  if (s == "audio-in") return nodes_.count(-1) ? nodes_[-1].get() : nullptr;
  if (s == "audio-out") return nodes_.count(-2) ? nodes_[-2].get() : nullptr;
  if (s.rfind("midi:", 0) == 0) for (auto& d : midiDevs_) if (d->name == s.substr(5)) return nodes_[d->nodeId].get();
  if (s.rfind("midiout:", 0) == 0) for (auto& d : midiOutDevs_) if (d->name == s.substr(8)) return nodes_[d->nodeId].get();
  return nullptr;
}

void Engine::setGraph(const json& g) { graphJson_ = g; rebuild(); }

static float dbToLin(double db) { return db <= -100.0 ? 0.f : (float)std::pow(10.0, std::min(db, 12.0) / 20.0); }

void Engine::setWireGain(int id, double db) {
  auto it = wireState_.find(id);
  if (it != wireState_.end()) it->second.tgt.store(dbToLin(db), std::memory_order_relaxed);
}

void Engine::rebuild() {
  auto* gr = new Graph();
  std::vector<WireRT> wires;
  if (graphJson_.contains("wires")) {
    for (auto& w : graphJson_["wires"]) {
      WireRT wr;
      wr.src = byRef(w["a"]); wr.dst = byRef(w["b"]);
      if (!wr.src || !wr.dst || wr.src == wr.dst) continue;
      wr.id = w.value("id", 0);
      wr.midi = w.value("type", "audio") == "midi";
      wr.en = w.value("en", true);
      for (auto& p : w["pa"]) wr.pa.push_back(portIndex(p));
      for (auto& p : w["pb"]) wr.pb.push_back(portIndex(p));
      if (!wr.midi) {
        bool ok = true;
        for (int i : wr.pa) if (i >= wr.src->nOut) ok = false;
        for (int i : wr.pb) if (i >= wr.dst->nIn) ok = false;
        if (!ok || wr.pa.empty() || wr.pb.empty()) continue;
      }
      if (w.contains("filter") && w["filter"].is_object()) {
        auto& f = w["filter"];
        wr.f.ch = f.contains("ch") && f["ch"].is_number() ? f["ch"].get<int>() : 0;
        wr.f.lo = f.value("lo", 0); wr.f.hi = f.value("hi", 127); wr.f.tr = f.value("tr", 0);
        wr.f.pc = f.value("pc", true); wr.f.cc = f.value("cc", true); wr.f.pb = f.value("pb", true); wr.f.notes = f.value("notes", true);
      }
      auto m = mons_.find(wr.id);
      if (m != mons_.end()) wr.mon = m->second.get();
      auto ws = wireState_.find(wr.id);
      float lin = dbToLin(w.value("gain", 0.0));
      if (ws == wireState_.end()) { ws = wireState_.try_emplace(wr.id).first; ws->second.gain = wr.en ? lin : 0.f; ws->second.en = wr.en; }
      ws->second.tgt.store(lin, std::memory_order_relaxed);
      wr.st = &ws->second;
      wires.push_back(wr);
    }
  }
  // topological order of every node
  std::vector<NodeRT*> all;
  for (auto& n : nodes_) all.push_back(n.second.get());
  std::map<NodeRT*, int> indeg;
  for (auto* n : all) indeg[n] = 0;
  for (auto& w : wires) indeg[w.dst]++;
  std::vector<NodeRT*> queue;
  for (auto* n : all) if (indeg[n] == 0) queue.push_back(n);
  for (size_t i = 0; i < queue.size(); i++)
    for (auto& w : wires) if (w.src == queue[i] && --indeg[w.dst] == 0) queue.push_back(w.dst);
  for (auto* n : all) if (std::find(queue.begin(), queue.end(), n) == queue.end()) queue.push_back(n);  // cycles: still run
  gr->order = queue;
  gr->wires = wires;
  gr->into.assign(queue.size(), {});
  for (size_t i = 0; i < queue.size(); i++)
    for (size_t k = 0; k < wires.size(); k++) if (wires[k].dst == queue[i]) gr->into[i].push_back((int)k);
  publish(gr);
  // forget the fade state of wires that no longer exist (safe now: the audio thread has left the old graph)
  std::set<int> live;
  for (auto& w : wires) live.insert(w.id);
  for (auto it = wireState_.begin(); it != wireState_.end();) { if (live.count(it->first)) ++it; else it = wireState_.erase(it); }
}

void Engine::waitAudio() {
  if (!running_) return;
  uint32_t b = blocks_.load();
  for (int i = 0; i < 500 && blocks_.load() < b + 3; i++) plat::sleepMs(1);
}

void Engine::publish(Graph* g) {
  Graph* old = graph_.exchange(g, std::memory_order_acq_rel);
  if (old) retired_.push_back(old);
  waitAudio();
  for (auto* r : retired_) delete r;
  retired_.clear();
}

// ---------- audio thread ----------
// Records the signal on an audio device node into its monitor (peak per channel, one column per block).
static void tapDevice(Monitor* mon, std::vector<std::vector<float>>& ch, int nch, unsigned frames) {
  if (!mon || !mon->audio.load(std::memory_order_relaxed)) return;
  Monitor::Col col{};
  int lanes = std::min(mon->lanes, std::min(nch, (int)Monitor::MAXL));
  for (int l = 0; l < lanes; l++) {
    const float* sp = ch[l].data();
    float mn = 0, mx = 0;
    for (unsigned i = 0; i < frames; i++) { mn = std::min(mn, sp[i]); mx = std::max(mx, sp[i]); }
    col.mn[l] = mn; col.mx[l] = mx;
  }
  col.frames = frames;
  uint32_t h = mon->head.load(std::memory_order_relaxed);
  if (h - mon->tail.load(std::memory_order_acquire) < Monitor::N) { mon->cols[h % Monitor::N] = col; mon->head.store(h + 1, std::memory_order_release); }
}

void Engine::process(float* inBuf, float* outBuf, unsigned frames) {
  BusyTimer callbackTimer(audioNs_);
  uint64_t tid = currentThreadId();
  if (g_audioThreadId.load(std::memory_order_relaxed) != tid) g_audioThreadId = tid;
  blocks_.fetch_add(1, std::memory_order_release);
  if (frames > (unsigned)CAP) frames = CAP;
  for (int c = 0; c < outCh_; c++) std::memset(outBuf + (size_t)c * frames, 0, sizeof(float) * frames);
  Graph* g = graph_.load(std::memory_order_acquire);
  if (!g) return;
  bool doPanic = panic_.exchange(false);
  Transport t;
  t.bpm = bpm_.load(); t.sampleRate = sr_; t.samples = samples_;
  for (size_t oi = 0; oi < g->order.size(); oi++) {
    NodeRT* n = g->order[oi];
    for (int c = 0; c < n->nIn; c++) std::memset(n->in[c].data(), 0, sizeof(float) * frames);
    n->midiIn.clear();
    for (int wi : g->into[oi]) {
      WireRT& w = g->wires[wi];
      NodeRT* s = w.src;
      if (!w.midi) {
        // enabling or disabling a wire fades over about 5 ms instead of cutting, which would click
        float target = w.en ? w.st->tgt.load(std::memory_order_relaxed) : 0.f, g0 = w.st->gain;
        if (g0 == 0.f && target == 0.f) {
          // a disabled wire carries silence; keep the monitor's time line moving
          if (w.mon && w.mon->audio.load(std::memory_order_relaxed)) {
            Monitor::Col col{};
            col.frames = frames;
            uint32_t h = w.mon->head.load(std::memory_order_relaxed);
            if (h - w.mon->tail.load(std::memory_order_acquire) < Monitor::N) { w.mon->cols[h % Monitor::N] = col; w.mon->head.store(h + 1, std::memory_order_release); }
          }
          continue;
        }
        bool unity = g0 == 1.f && target == 1.f;
        if (!unity) {
          float step = 1.f / std::max(1.f, 0.005f * (float)sr_), gi = g0;
          for (unsigned i = 0; i < frames; i++) { if (gi < target) gi = std::min(target, gi + step); else if (gi > target) gi = std::max(target, gi - step); ramp_[i] = gi; }
          w.st->gain = gi;
        }
        const float* rp = ramp_.data();
        auto mix = [&](float* d, const float* sp) { if (unity) for (unsigned i = 0; i < frames; i++) d[i] += sp[i]; else for (unsigned i = 0; i < frames; i++) d[i] += sp[i] * rp[i]; };
        size_t np = w.pa.size();
        if (np == 1 && w.pb.size() == 2) {
          for (int k = 0; k < 2; k++) mix(n->in[w.pb[k]].data(), s->out[w.pa[0]].data());
        } else {
          for (size_t k = 0; k < np && k < w.pb.size(); k++) mix(n->in[w.pb[k]].data(), s->out[w.pa[k]].data());
        }
        if (w.mon && w.mon->audio.load(std::memory_order_relaxed)) {
          Monitor::Col col{};
          int lanes = (int)std::min<size_t>(w.pa.size() == 2 ? 2 : 1, 2);
          for (int l = 0; l < lanes; l++) {
            const float* sp = s->out[w.pa[l]].data();
            float mn = 0, mx = 0;
            for (unsigned i = 0; i < frames; i++) { float v = unity ? sp[i] : sp[i] * rp[i]; mn = std::min(mn, v); mx = std::max(mx, v); }
            col.mn[l] = mn; col.mx[l] = mx;
          }
          col.frames = frames;
          uint32_t h = w.mon->head.load(std::memory_order_relaxed);
          if (h - w.mon->tail.load(std::memory_order_acquire) < Monitor::N) { w.mon->cols[h % Monitor::N] = col; w.mon->head.store(h + 1, std::memory_order_release); }
        }
      } else {
        if (!w.en) {
          // a disabled MIDI wire would leave notes hanging: tell the receiver once to release everything
          if (w.st->en) { w.st->en = false; for (int ch = 0; ch < 16; ch++) { n->midiIn.push({0, (uint8_t)(0xB0 | ch), 123, 0}); n->midiIn.push({0, (uint8_t)(0xB0 | ch), 120, 0}); } }
          continue;
        }
        w.st->en = true;
        for (int i = 0; i < s->midiOut.n; i++) {
          MidiEv o;
          if (!applyFilter(w.f, s->midiOut.ev[i], o)) continue;
          n->midiIn.push(o);
          if (w.mon && w.mon->midi.load(std::memory_order_relaxed)) w.mon->midiRing.push((uint32_t)o.st << 16 | (uint32_t)o.d1 << 8 | o.d2);
        }
      }
    }
    { uint32_t v; while (n->inject.pop(v)) n->midiIn.push({0, (uint8_t)(v >> 16), (uint8_t)(v >> 8), (uint8_t)v}); }
    if (doPanic && n->kind == NodeRT::Plug)
      for (int ch = 0; ch < 16; ch++) { n->midiIn.push({0, (uint8_t)(0xB0 | ch), 123, 0}); n->midiIn.push({0, (uint8_t)(0xB0 | ch), 120, 0}); }
    n->midiIn.sortByFrame();
    if (n->midiIn.n) n->actIn.store(n->actIn.load(std::memory_order_relaxed) + (uint32_t)n->midiIn.n, std::memory_order_relaxed);
    n->midiOut.clear();
    switch (n->kind) {
      case NodeRT::AudioIn:
        for (int c = 0; c < n->nOut; c++) if (inBuf) std::memcpy(n->out[c].data(), inBuf + (size_t)c * frames, sizeof(float) * frames);
        tapDevice(devMonIn_.load(std::memory_order_acquire), n->out, n->nOut, frames);
        break;
      case NodeRT::AudioOut:
        tapDevice(devMonOut_.load(std::memory_order_acquire), n->in, n->nIn, frames);
        for (int c = 0; c < n->nIn && c < outCh_; c++) std::memcpy(outBuf + (size_t)c * frames, n->in[c].data(), sizeof(float) * frames);
        break;
      case NodeRT::MidiIn: {
        uint32_t v;
        if (n->release.exchange(false)) n->held.release([&](uint8_t st, uint8_t d1, uint8_t d2) { n->midiOut.push({0, st, d1, d2}); });
        while (n->ring && n->ring->pop(v)) {
          MidiEv e{0, (uint8_t)(v >> 16), (uint8_t)(v >> 8), (uint8_t)v};
          n->held.track(e.st, e.d1, e.d2);
          n->midiOut.push(e);
        }
        break;
      }
      case NodeRT::MidiOut:
        for (int i = 0; i < n->midiIn.n && n->ring; i++) { const MidiEv& e = n->midiIn.ev[i]; if (e.st >= 0x80 && e.st < 0xF0) n->ring->push((uint32_t)e.st << 16 | (uint32_t)e.d1 << 8 | e.d2); }
        break;
      case NodeRT::Plug: {
        if (!n->power.load(std::memory_order_relaxed)) { for (int c = 0; c < n->nOut; c++) std::memset(n->out[c].data(), 0, sizeof(float) * frames); break; }
        if (n->bypass.load(std::memory_order_relaxed)) {
          for (int c = 0; c < n->nOut; c++) {
            if (n->nIn > 0) std::memcpy(n->out[c].data(), n->in[std::min(c, n->nIn - 1)].data(), sizeof(float) * frames);
            else std::memset(n->out[c].data(), 0, sizeof(float) * frames);
          }
          n->midiOut = n->midiIn;
          break;
        }
        uint64_t t0 = n->busyNs.load(std::memory_order_relaxed);
        { BusyTimer pt(n->busyNs); crash::Scope cs(crash::g_audioNode, n->id); n->plugin->process(n->inPtr.data(), n->outPtr.data(), (int)frames, n->midiIn, n->midiOut, t); }
        uint64_t took = n->busyNs.load(std::memory_order_relaxed) - t0;
        if (took > slowNs_) { slowNs_ = took; slowNode_ = n->id; }
        break;
      }
    }
    if ((n->kind == NodeRT::MidiIn || n->kind == NodeRT::MidiOut)) {
      Monitor* mm = n->mon.load(std::memory_order_acquire);
      if (mm && mm->midi.load(std::memory_order_relaxed)) {
        const MidiBuf& b = n->kind == NodeRT::MidiIn ? n->midiOut : n->midiIn;
        for (int i = 0; i < b.n; i++) mm->midiRing.push((uint32_t)b.ev[i].st << 16 | (uint32_t)b.ev[i].d1 << 8 | b.ev[i].d2);
      }
    }
    if (n->midiOut.n) n->actOut.store(n->actOut.load(std::memory_order_relaxed) + (uint32_t)n->midiOut.n, std::memory_order_relaxed);
  }
  samples_ += frames;
}

// ---------- monitors ----------
void Engine::monitorStart(int wireId, const std::string& kind, int lanes, const std::string& deviceRef) {
  auto& m = mons_[wireId];
  if (!m) m = std::make_unique<Monitor>();
  m->lanes = std::max(1, std::min(lanes, (int)Monitor::MAXL));
  if (kind == "midi") m->midi = true; else m->audio = true;
  m->binFrames = 0; std::fill(std::begin(m->bmn), std::end(m->bmn), 0.f); std::fill(std::begin(m->bmx), std::end(m->bmx), 0.f);
  if (!deviceRef.empty()) {
    NodeRT* n = byRef(deviceRef);
    if (n && (n->kind == NodeRT::MidiIn || n->kind == NodeRT::MidiOut)) n->mon.store(m.get(), std::memory_order_release);
    return;
  }
  if (wireId == -1) { devMonIn_.store(m.get(), std::memory_order_release); return; }
  if (wireId == -2) { devMonOut_.store(m.get(), std::memory_order_release); return; }
  rebuild();
}
void Engine::monitorStop(int wireId, const std::string& kind) {
  auto it = mons_.find(wireId);
  if (it == mons_.end()) return;
  if (kind == "midi") it->second->midi = false; else it->second->audio = false;
}

std::vector<json> Engine::drainEvents() {
  std::vector<json> out;
  watch(out);
  {
    std::lock_guard<std::mutex> l(evMx_);
    if (!midiOut_.empty()) { out.push_back({{"event", "midi.messages"}, {"params", {{"messages", midiOut_}}}}); midiOut_.clear(); }
  }
  {
    // which nodes received or sent MIDI since the last call: the app flashes their port dots
    json act = json::array();
    for (auto& kv : nodes_) {
      NodeRT& n = *kv.second;
      uint32_t ci = n.actIn.load(std::memory_order_relaxed), co = n.actOut.load(std::memory_order_relaxed);
      bool in = ci != n.seenIn, outp = co != n.seenOut;
      n.seenIn = ci; n.seenOut = co;
      if (!in && !outp) continue;
      json a = {{"in", in}, {"out", outp}};
      if (n.kind == NodeRT::Plug) a["id"] = n.id;
      else if (n.kind == NodeRT::MidiIn) a["ref"] = "midi:" + n.midiDevice;
      else if (n.kind == NodeRT::MidiOut) a["ref"] = "midiout:" + n.midiDevice;
      else continue;
      act.push_back(a);
    }
    if (!act.empty()) out.push_back({{"event", "midi.activity"}, {"params", {{"nodes", act}}}});
  }
  {
    // parameters the user changed in a plugin window (one event per plugin per tick)
    std::map<std::pair<int, std::string>, double> dirty;
    { std::lock_guard<std::mutex> l(parMx_); dirty.swap(parDirty_); }
    std::map<int, json> byNode;
    for (auto& kv : dirty) {
      int nid = kv.first.first;
      if (!byNode.count(nid)) byNode[nid] = {{"nodeId", nid}, {"all", false}, {"params", json::array()}};
      if (kv.first.second == "*") { byNode[nid]["all"] = true; continue; }
      Plugin* pl = plugin(nid);
      byNode[nid]["params"].push_back({{"id", kv.first.second}, {"value", kv.second}, {"text", pl ? pl->paramText(kv.first.second, kv.second) : std::string()}});
    }
    for (auto& kv : byNode) out.push_back({{"event", "param.changed"}, {"params", kv.second}});
  }
  for (auto& kv : mons_) {
    Monitor& m = *kv.second;
    if (m.midi) {
      json ev = json::array();
      uint32_t v;
      while (ev.size() < 500 && m.midiRing.pop(v)) ev.push_back({(v >> 16) & 0xFF, (v >> 8) & 0xFF, v & 0xFF});
      if (!ev.empty()) out.push_back({{"event", "monitor.midi"}, {"params", {{"wire", kv.first}, {"events", ev}}}});
    }
    if (m.audio) {
      json cols = json::array();
      uint32_t bin = std::max<uint32_t>(1, sr_ / 100), h = m.head.load(std::memory_order_acquire), t = m.tail.load(std::memory_order_relaxed);
      for (; t != h; t++) {
        const auto& c = m.cols[t % Monitor::N];
        for (int l = 0; l < m.lanes; l++) { m.bmn[l] = std::min(m.bmn[l], c.mn[l]); m.bmx[l] = std::max(m.bmx[l], c.mx[l]); }
        m.binFrames += c.frames;
        if (m.binFrames >= bin) {
          json col = json::array();
          for (int l = 0; l < m.lanes; l++) col.push_back({m.bmn[l], m.bmx[l]});
          cols.push_back(col);
          m.binFrames = 0; std::fill(std::begin(m.bmn), std::end(m.bmn), 0.f); std::fill(std::begin(m.bmx), std::end(m.bmx), 0.f);
        }
      }
      m.tail.store(t, std::memory_order_release);
      if (!cols.empty()) out.push_back({{"event", "monitor.audio"}, {"params", {{"wire", kv.first}, {"lanes", m.lanes}, {"cols", cols}}}});
    }
  }
  return out;
}
