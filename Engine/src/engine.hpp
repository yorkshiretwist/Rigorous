// The audio engine: devices, the processing graph, MIDI input, wire monitors.
#pragma once
#include "plugin.hpp"
#include "health.hpp"
#include <RtAudio.h>
#include <RtMidi.h>
#include <atomic>
#include <map>
#include <thread>

struct Filter {
  int ch = 0;  // 0 = any, else 1..16
  int lo = 0, hi = 127, tr = 0;
  bool pc = true, cc = true, pb = true, notes = true;
};

struct MidiRing {
  static constexpr uint32_t N = 4096;
  std::array<uint32_t, N> buf{};
  std::atomic<uint32_t> head{0}, tail{0};
  void push(uint32_t v) {
    uint32_t h = head.load(std::memory_order_relaxed);
    if (h - tail.load(std::memory_order_acquire) >= N) return;
    buf[h % N] = v;
    head.store(h + 1, std::memory_order_release);
  }
  bool pop(uint32_t& v) {
    uint32_t t = tail.load(std::memory_order_relaxed);
    if (t == head.load(std::memory_order_acquire)) return false;
    v = buf[t % N];
    tail.store(t + 1, std::memory_order_release);
    return true;
  }
};

// Data a wire monitor window needs; one producer (audio thread) and one consumer (main thread).
struct Monitor {
  std::atomic<bool> midi{false}, audio{false};
  MidiRing midiRing;
  static constexpr int MAXL = 16;  // a wire has one or two lanes; an audio device node has one per channel (up to 16 are shown)
  struct Col { float mn[MAXL], mx[MAXL]; uint32_t frames; };
  static constexpr uint32_t N = 4096;
  std::array<Col, N> cols{};
  std::atomic<uint32_t> head{0}, tail{0};
  int lanes = 1;
  uint32_t binFrames = 0;      // main thread: frames accumulated toward the next 10 ms column
  float bmn[MAXL] = {}, bmx[MAXL] = {};
};

struct NodeRT {
  enum Kind { AudioIn, AudioOut, MidiIn, MidiOut, Plug } kind = Plug;
  int id = 0;
  std::unique_ptr<Plugin> plugin;
  std::string midiDevice;
  MidiRing* ring = nullptr;  // MidiIn: what the device sent; MidiOut: what is waiting to be sent to the device
  std::atomic<bool> power{true}, bypass{false};
  int nIn = 0, nOut = 0;
  std::vector<std::vector<float>> in, out;
  std::vector<float*> inPtr, outPtr;
  MidiBuf midiIn, midiOut;
  HeldMidi held;                      // MidiIn: what the device has left pressed (audio thread)
  std::atomic<bool> release{false};   // MidiIn: let go of all of it in the next block
  MidiRing inject;  // MIDI sent straight to this node (tests, panic buttons)
  // Counts of MIDI messages that arrived at / left this node (audio thread adds, main thread compares) for the activity flash.
  std::atomic<uint32_t> actIn{0}, actOut{0};
  std::atomic<uint64_t> busyNs{0};  // time the audio thread has spent inside this plugin's process() (for the Performance window)
  // MIDI device nodes: a monitor window watching what the device sends in / what is sent out to it, wired or not.
  std::atomic<Monitor*> mon{nullptr};
  uint32_t seenIn = 0, seenOut = 0;  // main thread: the counts last reported
  void allocate(int ni, int no, int cap) {
    nIn = ni; nOut = no;
    in.assign(ni, std::vector<float>(cap, 0.f));
    out.assign(no, std::vector<float>(cap, 0.f));
    inPtr.resize(ni); outPtr.resize(no);
    for (int i = 0; i < ni; i++) inPtr[i] = in[i].data();
    for (int i = 0; i < no; i++) outPtr[i] = out[i].data();
  }
};

// Kept across graph rebuilds, so a wire fades from where it was when something else changes.
struct WireState { float gain = 1.f; bool en = true; std::atomic<float> tgt{1.f}; };  // tgt: the wire's gain setting (linear), 0 for -inf

struct WireRT {
  int id = 0;
  NodeRT *src = nullptr, *dst = nullptr;
  bool midi = false, en = true;
  std::vector<int> pa, pb;
  Filter f;
  Monitor* mon = nullptr;
  WireState* st = nullptr;
};

struct Graph {
  std::vector<NodeRT*> order;
  std::vector<WireRT> wires;
  std::vector<std::vector<int>> into;  // per entry of `order`: indices into `wires`
};

class Engine {
 public:
  static constexpr int CAP = 4096;
  Engine();
  ~Engine();

  // devices (main thread)
  json audioDevices();
  json audioStart(const json& cfg, std::string& err);
  void audioStop();  // also stops waiting for a lost device
  void setAutoReconnect(bool on) { autoReconnect_ = on; }  // open lost audio and MIDI devices again when they come back
  json audioStatus();
  json perf(bool threads = false);  // this process's CPU and memory, the audio callback's load, and each plugin's share (and, if asked, each thread's)
  json midiInputs();  // [{name: canonical name, raw: the system's name}]
  std::vector<std::string> midiResolve(const std::vector<std::string>& names, bool output);  // stored names -> the canonical name of the port each one means (same order; an unplugged device keeps its name)
  void midiSetInputs(const std::vector<std::string>& names);
  json midiOutputs();
  void midiSetOutputs(const std::vector<std::string>& names);

  // nodes and graph
  int addPlugin(const std::string& format, const std::string& path, const std::string& uid, json& info, std::string& err);
  void removeNode(int id);
  Plugin* plugin(int id);
  void setFlags(int id, const json& f);
  void setGraph(const json& g);
  void setWireGain(int id, double db);  // the gain of an audio wire in dB (at or below -100 is -inf); changes without rebuilding
  void setTempo(double bpm) { bpm_ = bpm; }
  void panic() { panic_ = true; }
  bool sendMidi(int nodeId, uint8_t st, uint8_t d1, uint8_t d2) { auto it = nodes_.find(nodeId); if (it == nodes_.end()) return false; it->second->inject.push((uint32_t)st << 16 | (uint32_t)d1 << 8 | d2); return true; }

  // MIDI learn and monitors
  void setBindings(const json& b);
  void setLearn(bool on) { learn_ = on; }
  void monitorStart(int wireId, const std::string& kind, int lanes, const std::string& deviceRef = "");
  void monitorStop(int wireId, const std::string& kind);
  std::vector<json> drainEvents();  // main thread, called by the timer

  json describeNode(int id);
  void paramEdited(int nodeId, const std::string& id, double v);  // a plugin changed a parameter itself (any thread)

 private:
  template <class M> static std::vector<std::string> midiPortNames(M& m) {
    std::vector<std::string> v;
    for (unsigned i = 0; i < m.getPortCount(); i++) v.push_back(m.getPortName(i));
    return v;
  }
  struct Binding { std::string device; int ch; std::string type; int num; };
  // `in` (or `out`) is null while the device is not there. The node, its wires and its monitor stay, so the device carries on when it is back.
  struct MidiDev { Engine* eng = nullptr; std::string name, raw; std::unique_ptr<RtMidiIn> in; std::unique_ptr<MidiRing> ring; int nodeId = 0; };
  // A MIDI output device: the audio thread only queues messages; this thread hands them to the system.
  struct MidiOutDev {
    std::string name, raw; std::unique_ptr<RtMidiOut> out; std::unique_ptr<MidiRing> ring; int nodeId = 0;
    std::mutex mx;  // guards `out`
    std::thread th; std::atomic<bool> stop{false};
  };

  void process(float* in, float* out, unsigned frames);
  static int rtCallback(void* out, void* in, unsigned frames, double, RtAudioStreamStatus, void* user);
  void audioBlock(float* in, float* out, unsigned frames, bool dropout);  // process() plus the checks on it
  void checkOutput(float* out, unsigned frames, BlockReport& r);
  json openAudio(const json& cfg, bool strict, std::string& err);  // strict: only the named device will do
  void closeAudio(bool dead = false);  // dead: the stream no longer responds, so do not wait for it
  void onRtError(RtAudioErrorType type, const std::string& msg);  // any thread
  std::string rtError();
  bool openMidi(MidiDev& d, const std::vector<std::string>& raw);
  bool openMidi(MidiOutDev& d, const std::vector<std::string>& raw);
  // watch.cpp (main thread, called often)
  void watch(std::vector<json>& ev);
  void watchAudio(uint64_t now, std::vector<json>& ev);
  void watchMidi(uint64_t now, std::vector<json>& ev);
  void reportGlitches(uint64_t now, std::vector<json>& ev);
  void audioLost(const std::string& why, std::vector<json>& ev);
  void tryReopen(uint64_t now, std::vector<json>& ev);
  static void midiCallback(double, std::vector<unsigned char>* msg, void* user);
  void onMidi(const std::string& device, MidiRing* ring, const std::vector<unsigned char>& msg);
  void publish(Graph* g);
  void waitAudio();
  json nodeJson(NodeRT& n);
  NodeRT* byRef(const json& ref);

  std::mutex parMx_;
  std::atomic<uint64_t> audioNs_{0};  // time the audio thread has spent in process() in all
  uint64_t perfWall_ = 0, perfProc_ = 0, perfAudio_ = 0;
  std::map<int, uint64_t> perfBusy_;
  std::map<uint64_t, uint64_t> perfThreads_;  // thread id -> CPU time (ns) at the last reading
  std::map<std::pair<int, std::string>, double> parDirty_;
  std::unique_ptr<RtAudio> rt_;
  bool running_ = false;
  unsigned sr_ = 48000, block_ = 512;
  int inCh_ = 0, outCh_ = 0;
  std::string deviceName_, apiName_;
  std::string lastRtError_;
  std::map<std::string, json> apiCache_;  // ASIO cannot be probed while a stream is open, so the list is kept
  std::atomic<double> bpm_{120.0};
  int64_t samples_ = 0;
  std::atomic<uint32_t> blocks_{0};
  std::atomic<Graph*> graph_{nullptr};
  std::vector<Graph*> retired_;
  std::map<int, std::shared_ptr<NodeRT>> nodes_;
  int nextId_ = 1;
  std::vector<std::unique_ptr<MidiDev>> midiDevs_;
  std::vector<std::unique_ptr<MidiOutDev>> midiOutDevs_;
  json graphJson_ = json::object();
  std::vector<std::shared_ptr<NodeRT>> zombies_;
  void rebuild();
  std::map<int, std::unique_ptr<Monitor>> mons_;
  // Monitors on the audio device nodes (what comes in from the input device / goes out to the output device), whether or not anything is wired to them.
  // Monitor ids -1 and -2 are those two nodes (the same as their node ids). Monitors are never freed, so these pointers stay valid.
  std::atomic<Monitor*> devMonIn_{nullptr}, devMonOut_{nullptr};
  std::map<int, WireState> wireState_;
  std::array<float, 4096> ramp_{};
  std::map<int, int> monLanes_;
  std::mutex bindMx_;
  std::shared_ptr<std::vector<Binding>> bindings_ = std::make_shared<std::vector<Binding>>();
  std::atomic<bool> learn_{false};
  std::atomic<bool> panic_{false};
  std::mutex evMx_;
  std::vector<json> midiOut_;

  // ---------- noticing trouble and recovering (watch.cpp) ----------
  std::atomic<bool> autoReconnect_{true};
  bool busy_ = false;           // audio is being opened or closed: a timer that fires meanwhile must not look at it
  // written by the audio thread
  ReportRing reports_;
  uint64_t lastBlock_ = 0;      // when the last block started
  uint32_t warmUp_ = 0;         // blocks still to ignore after a start
  long lastFaults_ = 0;
  int slowNode_ = 0; uint64_t slowNs_ = 0;
  std::atomic<bool> inBlock_{false};
  std::atomic<uint64_t> frames_{0};
  std::atomic<int> rtPriority_{-1};  // the audio thread's realtime priority; 0: not realtime; -1: not known
  // errors from RtAudio (any thread)
  std::mutex rtErrMx_;
  std::string rtErrLast_;
  uint64_t rtErrAt_ = 0; uint32_t rtErrRepeats_ = 0;
  std::atomic<bool> deviceGone_{false};
  // main thread
  json audioCfg_;               // what the running stream was started with
  uint32_t seenBlocks_ = 0; uint64_t watchAt_ = 0, stallNs_ = 0, paceAt_ = 0, paceFrames_ = 0, portsAt_ = 0;
  bool stuckLogged_ = false, prioLogged_ = false;
  bool waiting_ = false;        // the device was lost and is being waited for
  uint64_t lostAt_ = 0, nextTry_ = 0, seenAt_ = 0; int wantOut_ = 0, wantIn_ = 0; std::string lastTryErr_;
  struct GlitchSum { uint32_t slow = 0, late = 0, driver = 0, clip = 0, invalid = 0, faults = 0; BlockReport worst; float gapMs = 0, peak = 0; int badNode = 0; } sum_;
  uint64_t sumAt_ = 0, sumLast_ = 0;
  uint32_t glitches_ = 0;       // blocks that dropped out since audio was started
  std::unique_ptr<RtMidiIn> listIn_; std::unique_ptr<RtMidiOut> listOut_;
  std::vector<std::string> listedIn_, listedOut_;
  bool midiListed_ = false, midiOff_ = false; uint64_t midiAt_ = 0;
};
