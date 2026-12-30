// LV2 hosting (Linux). Built on lilv, which finds and instantiates plugins and reads their descriptions.
//
// What is supported: audio ports, control ports (shown as parameters), CV ports (connected, but silent), atom ports that carry MIDI and
// time (tempo), the worker, state (saved with the project), options, buf-size and log features, and plugin windows for plugins with an
// X11UI (the window is a child of the host's X11 window, driven by the host's timers), GTK 2 and 3 windows (shown by a helper program),
// and "external" windows (the KXStudio external-ui extension, used by Yoshimi and others: the plugin makes its own top-level window, and
// the host only shows and hides it and calls its run function from a timer). Not supported: Qt and other toolkit UIs (those plugins have
// no window here, but their parameters are still listed in the side panel), patch:Property parameters,
// presets, sidechain designations (a sidechain is just another input channel) and sample-accurate parameter automation.
#include "plugin.hpp"

#ifdef RIGOROUS_HAS_LV2
#include <lilv/lilv.h>
#include <lv2/atom/atom.h>
#include <lv2/atom/forge.h>
#include <lv2/atom/util.h>
#include <lv2/buf-size/buf-size.h>
#include <lv2/core/lv2.h>
#include <lv2/instance-access/instance-access.h>
#include <lv2/log/log.h>
#include <lv2/midi/midi.h>
#include <lv2/options/options.h>
#include <lv2/parameters/parameters.h>
#include <lv2/port-props/port-props.h>
#include <lv2/state/state.h>
#include <lv2/time/time.h>
#include <lv2/ui/ui.h>
#include <lv2/units/units.h>
#include <lv2/urid/urid.h>
#include <lv2/worker/worker.h>

#include <cerrno>
#include <chrono>
#include <condition_variable>
#include <cstdarg>
#include <deque>
#include <mutex>
#include <thread>
#include <unordered_map>

#include "platform.hpp"
#ifdef __linux__
#include <X11/Xlib.h>
#include <fcntl.h>
#include <poll.h>
#include <signal.h>
#include <spawn.h>
#include <sys/wait.h>
#include <unistd.h>
#include "gui_x11.hpp"
#include "lv2_ui_bridge.h"
#include "runloop.hpp"
extern char** environ;
#endif

namespace {

// ---------------------------------------------------------------- URIDs (one table for every plugin)
struct UridTable {
  std::mutex mx;
  std::unordered_map<std::string, uint32_t> ids;
  std::vector<std::string> uris;  // uris[id - 1]
  uint32_t map(const char* uri) {
    std::lock_guard<std::mutex> l(mx);
    auto it = ids.find(uri);
    if (it != ids.end()) return it->second;
    uris.push_back(uri);
    uint32_t id = (uint32_t)uris.size();
    ids[uri] = id;
    return id;
  }
  const char* unmap(uint32_t id) {
    std::lock_guard<std::mutex> l(mx);
    return id >= 1 && id <= uris.size() ? uris[id - 1].c_str() : nullptr;
  }
};
UridTable& urids() { static UridTable t; return t; }
LV2_URID mapUri(LV2_URID_Map_Handle, const char* uri) { return urids().map(uri); }
const char* unmapUri(LV2_URID_Unmap_Handle, LV2_URID id) { return urids().unmap(id); }
LV2_URID_Map g_map{nullptr, mapUri};
LV2_URID_Unmap g_unmap{nullptr, unmapUri};
LV2_URID U(const char* uri) { return urids().map(uri); }

// ---------------------------------------------------------------- a one-way queue of messages between the audio and main threads
// One writer thread and one reader thread. A message is [port index][size][bytes, padded to 8].
class MsgRing {
 public:
  explicit MsgRing(size_t cap = 1 << 16) : buf_(cap), cap_(cap) {}
  bool push(uint32_t port, uint32_t size, const void* data) {
    size_t need = 8 + ((size + 7) & ~size_t(7));
    size_t h = head_.load(std::memory_order_relaxed), t = tail_.load(std::memory_order_acquire);
    if (cap_ - (h - t) < need) return false;
    uint32_t hdr[2] = {port, size};
    put(h, hdr, 8);
    put(h + 8, data, size);
    head_.store(h + need, std::memory_order_release);
    return true;
  }
  bool pop(uint32_t& port, std::vector<uint8_t>& out) {
    size_t t = tail_.load(std::memory_order_relaxed), h = head_.load(std::memory_order_acquire);
    if (h == t) return false;
    uint32_t hdr[2];
    get(t, hdr, 8);
    port = hdr[0];
    out.resize(hdr[1]);
    get(t + 8, out.data(), hdr[1]);
    tail_.store(t + 8 + ((hdr[1] + 7) & ~size_t(7)), std::memory_order_release);
    return true;
  }
 private:
  void put(size_t pos, const void* d, size_t n) {
    const uint8_t* s = (const uint8_t*)d;
    for (size_t i = 0; i < n; i++) buf_[(pos + i) % cap_] = s[i];
  }
  void get(size_t pos, void* d, size_t n) {
    uint8_t* o = (uint8_t*)d;
    for (size_t i = 0; i < n; i++) o[i] = buf_[(pos + i) % cap_];
  }
  std::vector<uint8_t> buf_;
  size_t cap_;
  std::atomic<size_t> head_{0}, tail_{0};
};

// ---------------------------------------------------------------- lilv helpers
struct Node {  // owns a LilvNode
  LilvNode* n = nullptr;
  Node() = default;
  Node(LilvNode* x) : n(x) {}
  Node(const Node&) = delete;
  Node& operator=(const Node&) = delete;
  Node(Node&& o) noexcept : n(o.n) { o.n = nullptr; }
  Node& operator=(Node&& o) noexcept { if (this != &o) { if (n) lilv_node_free(n); n = o.n; o.n = nullptr; } return *this; }
  ~Node() { if (n) lilv_node_free(n); }
  operator const LilvNode*() const { return n; }
};
Node uriNode(LilvWorld* w, const char* uri) { return Node(lilv_new_uri(w, uri)); }

std::string bundleDirUri(LilvWorld* w, const std::string& path, Node& out) {
  std::string p = path;
  if (p.empty() || p.back() != '/') p += '/';
  out = Node(lilv_new_file_uri(w, nullptr, p.c_str()));
  return p;
}

const char* const kSupportedFeatures[] = {
    LV2_URID__map, LV2_URID__unmap, LV2_OPTIONS__options, LV2_BUF_SIZE__boundedBlockLength, LV2_BUF_SIZE__powerOf2BlockLength,
    LV2_WORKER__schedule, LV2_LOG__log, LV2_STATE__makePath, LV2_STATE__mapPath, LV2_STATE__loadDefaultState,
    LV2_CORE__hardRTCapable, LV2_CORE__inPlaceBroken, LV2_CORE__isLive, nullptr};

bool featureSupported(const char* uri) {
  for (int i = 0; kSupportedFeatures[i]; i++) if (!std::strcmp(uri, kSupportedFeatures[i])) return true;
  return false;
}

#ifdef __linux__
// ---------------------------------------------------------------- a helper program that shows a GTK plugin window
// (see lv2_ui_bridge.h). The engine talks to it over a pair of pipes; everything here runs on the main thread.
class UiBridge {
 public:
  std::function<void(uint32_t index, uint32_t size, uint32_t protocol, const void* data)> onWrite;
  std::function<void(int w, int h)> onResizeRequest;
  std::function<void()> onGone;  // the helper ended (its window was closed, or it crashed)

  ~UiBridge() { close(); }

  bool start(const std::string& exe, std::string& err) {
    ::signal(SIGPIPE, SIG_IGN);  // a helper that has gone must give a write error, not end the engine
    int in[2], out[2];
    if (pipe2(in, O_CLOEXEC) < 0 || pipe2(out, O_CLOEXEC) < 0) { err = "could not make a pipe"; return false; }
    posix_spawn_file_actions_t fa;
    posix_spawn_file_actions_init(&fa);
    posix_spawn_file_actions_adddup2(&fa, in[0], 0);
    posix_spawn_file_actions_adddup2(&fa, out[1], 1);
    char* argv[] = {const_cast<char*>(exe.c_str()), nullptr};
    int rc = posix_spawn(&pid_, exe.c_str(), &fa, nullptr, argv, environ);
    posix_spawn_file_actions_destroy(&fa);
    ::close(in[0]); ::close(out[1]);
    if (rc != 0) { ::close(in[1]); ::close(out[0]); pid_ = -1; err = "could not start " + exe; return false; }
    to_ = in[1]; from_ = out[0];
    fcntl(from_, F_SETFL, fcntl(from_, F_GETFL, 0) | O_NONBLOCK);
    return true;
  }

  // Asks the helper to open the window and waits for its answer (the host window has to exist already).
  bool open(unsigned long parent, float sampleRate, const std::string& binary, const std::string& uiUri, const std::string& pluginUri,
            const std::string& bundle, const std::vector<std::string>& portSymbols, int& w, int& h, unsigned long& xid, std::string& err) {
    std::vector<uint8_t> p;
    uint64_t par = parent;
    put(p, &par, 8); put(p, &sampleRate, 4);
    putStr(p, binary); putStr(p, uiUri); putStr(p, pluginUri); putStr(p, bundle);
    putU32(p, (uint32_t)portSymbols.size());
    for (auto& s : portSymbols) putStr(p, s);
    if (!send(BR_OPEN, p)) { err = "the window helper is not running"; return false; }
    auto t0 = std::chrono::steady_clock::now();
    while (!opened_ && !failed_) {
      auto left = 10000 - (int)std::chrono::duration_cast<std::chrono::milliseconds>(std::chrono::steady_clock::now() - t0).count();
      if (left <= 0) { err = "the plugin's window did not start in time"; return false; }
      pollfd pf{from_, POLLIN, 0};
      int n = poll(&pf, 1, std::min(left, 200));
      if (n > 0 && !drain()) break;
      int status;
      if (pid_ > 0 && waitpid(pid_, &status, WNOHANG) == pid_) { pid_ = -1; if (!opened_ && !failed_) { err = "the window helper stopped"; return false; } }
    }
    if (failed_) { err = failMsg_; return false; }
    if (!opened_) { err = "the window helper stopped"; return false; }
    w = openW_; h = openH_; xid = openXid_;
    return true;
  }

  int fd() const { return from_; }
  bool alive() const { return from_ >= 0; }

  // Called when the pipe is readable.
  void pump() {
    if (!drain() && !gone_) { gone_ = true; if (onGone) onGone(); }
  }

  void portEvent(uint32_t index, uint32_t size, uint32_t protocol, const void* data) {
    std::vector<uint8_t> p;
    putU32(p, index); putU32(p, size); putU32(p, protocol);
    put(p, data, size);
    send(BR_PORT_EVENT, p);
  }
  void resize(int w, int h) {
    std::vector<uint8_t> p;
    putU32(p, (uint32_t)w); putU32(p, (uint32_t)h);
    send(BR_RESIZE, p);
  }

  void close() {
    if (to_ >= 0) { std::vector<uint8_t> p; send(BR_CLOSE, p); ::close(to_); to_ = -1; }
    if (from_ >= 0) { ::close(from_); from_ = -1; }
    if (pid_ > 0) {
      int status = 0;
      for (int i = 0; i < 50; i++) { if (waitpid(pid_, &status, WNOHANG) == pid_) { pid_ = -1; return; } usleep(10000); }
      kill(pid_, SIGKILL);
      waitpid(pid_, &status, 0);
      pid_ = -1;
    }
  }

 private:
  static void put(std::vector<uint8_t>& p, const void* d, size_t n) { const uint8_t* b = (const uint8_t*)d; p.insert(p.end(), b, b + n); }
  static void putU32(std::vector<uint8_t>& p, uint32_t v) { put(p, &v, 4); }
  static void putStr(std::vector<uint8_t>& p, const std::string& s) { putU32(p, (uint32_t)s.size()); put(p, s.data(), s.size()); }
  static uint32_t getU32(const uint8_t*& d, size_t& left) { uint32_t v = 0; if (left >= 4) { std::memcpy(&v, d, 4); d += 4; left -= 4; } else left = 0; return v; }

  bool send(uint32_t type, const std::vector<uint8_t>& payload) {
    if (to_ < 0) return false;
    std::vector<uint8_t> f;
    putU32(f, (uint32_t)payload.size()); putU32(f, type);
    f.insert(f.end(), payload.begin(), payload.end());
    size_t off = 0;
    while (off < f.size()) {
      ssize_t k = write(to_, f.data() + off, f.size() - off);
      if (k < 0) { if (errno == EINTR) continue; return false; }
      off += (size_t)k;
    }
    return true;
  }

  // Reads what is there and handles every complete message. False when the helper has closed its end.
  bool drain() {
    uint8_t buf[65536];
    bool open = true;
    for (;;) {
      ssize_t k = read(from_, buf, sizeof buf);
      if (k > 0) { rbuf_.insert(rbuf_.end(), buf, buf + k); continue; }
      if (k == 0) open = false;
      break;
    }
    while (rbuf_.size() >= 8) {
      uint32_t len, type;
      std::memcpy(&len, rbuf_.data(), 4); std::memcpy(&type, rbuf_.data() + 4, 4);
      if (rbuf_.size() < 8 + (size_t)len) break;
      std::vector<uint8_t> payload(rbuf_.begin() + 8, rbuf_.begin() + 8 + len);
      rbuf_.erase(rbuf_.begin(), rbuf_.begin() + 8 + len);
      handle(type, payload);
    }
    return open;
  }

  void handle(uint32_t type, const std::vector<uint8_t>& payload) {
    const uint8_t* d = payload.data();
    size_t left = payload.size();
    switch (type) {
      case BR_OPENED: {
        openW_ = (int)getU32(d, left); openH_ = (int)getU32(d, left);
        uint64_t x = 0;
        if (left >= 8) std::memcpy(&x, d, 8);
        openXid_ = (unsigned long)x;
        opened_ = true;
        break;
      }
      case BR_FAILED: {
        uint32_t n = getU32(d, left);
        failMsg_ = std::string((const char*)d, std::min<size_t>(n, left));
        failed_ = true;
        break;
      }
      case BR_WRITE: {
        uint32_t index = getU32(d, left), size = getU32(d, left), protocol = getU32(d, left);
        if (size <= left && onWrite) onWrite(index, size, protocol, d);
        break;
      }
      case BR_RESIZE_REQ: {
        int w = (int)getU32(d, left), h = (int)getU32(d, left);
        if (onResizeRequest) onResizeRequest(w, h);
        break;
      }
      case BR_MAP: {
        uint32_t n = getU32(d, left);
        std::string uri((const char*)d, std::min<size_t>(n, left));
        std::vector<uint8_t> p;
        putU32(p, urids().map(uri.c_str()));
        send(BR_MAP_REPLY, p);
        break;
      }
      case BR_UNMAP: {
        uint32_t id = getU32(d, left);
        const char* u = urids().unmap(id);
        std::vector<uint8_t> p;
        putStr(p, u ? u : "");
        send(BR_UNMAP_REPLY, p);
        break;
      }
      default: break;
    }
  }

  pid_t pid_ = -1;
  int to_ = -1, from_ = -1;
  std::vector<uint8_t> rbuf_;
  bool opened_ = false, failed_ = false, gone_ = false;
  int openW_ = 0, openH_ = 0;
  unsigned long openXid_ = 0;
  std::string failMsg_;
};
#endif

// ---------------------------------------------------------------- the plugin
struct Port {
  uint32_t index = 0;
  std::string symbol, name, units;
  enum Kind { Audio, Control, CV, Atom, Other } kind = Other;
  bool input = false;
  float min = 0, max = 1, def = 0;
  bool toggled = false, integer = false, enumeration = false, logarithmic = false;
  bool midi = false, time = false;  // atom ports: carries MIDI / accepts the time position
  std::vector<std::pair<float, std::string>> scale;
  float value = 0;       // control ports: read and written through std::atomic_ref
  int channel = -1;      // audio ports: index among the audio inputs or outputs
  std::vector<uint64_t> abuf;  // atom ports: the sequence buffer
  float uiSent = 1e30f;  // last value sent to the plugin's window
};

class Lv2Plugin : public Plugin {
 public:
  ~Lv2Plugin() override {
    guiClose();
    stopWorker();
    if (inst_) { lilv_instance_deactivate(inst_); lilv_instance_free(inst_); }
#ifdef __linux__
    if (uis_) lilv_uis_free(uis_);
#endif
    if (world_) lilv_world_free(world_);
  }

  bool init(const std::string& path, const std::string& uri, std::string& err) {
    path_ = path;
    world_ = lilv_world_new();
    Node bundle;
    bundleDirUri(world_, path, bundle);
    lilv_world_load_bundle(world_, bundle);
    Node puri = uriNode(world_, uri.c_str());
    const LilvPlugins* all = lilv_world_get_all_plugins(world_);
    plug_ = lilv_plugins_get_by_uri(all, puri);
    if (!plug_) { err = "the LV2 plugin " + uri + " was not found in " + path; return false; }
    uri_ = uri;
    {
      Node nm(lilv_plugin_get_name(plug_));
      name = nm.n ? lilv_node_as_string(nm.n) : uri;
      Node au(lilv_plugin_get_author_name(plug_));
      vendor = au.n ? lilv_node_as_string(au.n) : "";
    }
    // every feature the plugin requires must be one this host provides
    LilvNodes* req = lilv_plugin_get_required_features(plug_);
    LILV_FOREACH(nodes, i, req) {
      const char* f = lilv_node_as_uri(lilv_nodes_get(req, i));
      if (!featureSupported(f)) { err = std::string("the plugin needs a host feature Rigorous does not have: ") + f; lilv_nodes_free(req); return false; }
    }
    lilv_nodes_free(req);
    if (!readPorts(err)) return false;
    id_ = U((std::string("urn:rigorous:") + uri).c_str());
    return true;
  }

  bool prepare(double sampleRate, int maxBlock) override {
    sr_ = sampleRate;
    maxBlock_ = maxBlock;
    buildFeatures();
    inst_ = lilv_plugin_instantiate(plug_, sampleRate, features_.data());
    if (!inst_) return false;
    LV2_Descriptor const* d = lilv_instance_get_descriptor(inst_);
    if (d && d->extension_data) workerIface_ = (const LV2_Worker_Interface*)d->extension_data(LV2_WORKER__interface);
    if (workerIface_) startWorker();
    zero_.assign((size_t)maxBlock + 64, 0.f);
    scratch_.assign((size_t)maxBlock + 64, 0.f);
    for (auto& up : ports_) {
      Port& p = *up;
      switch (p.kind) {
        case Port::Control: lilv_instance_connect_port(inst_, p.index, &p.value); break;
        case Port::CV: lilv_instance_connect_port(inst_, p.index, p.input ? zero_.data() : scratch_.data()); break;
        case Port::Atom: p.abuf.assign(kAtomBytes / 8, 0); lilv_instance_connect_port(inst_, p.index, p.abuf.data()); break;
        default: break;
      }
    }
    lv2_atom_forge_init(&forge_, &g_map);
    lilv_instance_activate(inst_);
    return true;
  }

  std::vector<ParamInfo> params() override {
    std::vector<ParamInfo> v;
    for (auto& up : ports_) {
      Port& p = *up;
      if (p.kind != Port::Control || !p.input) continue;
      ParamInfo i;
      i.id = p.symbol; i.name = p.name; i.units = p.units;
      i.normalized = toNorm(p, get(p));
      i.text = textFor(p, get(p));
      i.stepped = p.toggled || p.integer || p.enumeration;
      i.steps = p.toggled ? 2 : p.enumeration ? (int)p.scale.size() : p.integer ? std::min(128, (int)(p.max - p.min) + 1) : 0;
      std::string lower = p.name;
      for (auto& c : lower) c = (char)std::tolower((unsigned char)c);
      i.program = p.enumeration && (lower.find("program") != std::string::npos || lower.find("preset") != std::string::npos);
      v.push_back(i);
    }
    return v;
  }

  std::string setParam(const std::string& id, double normalized) override {
    Port* p = bySymbol(id);
    if (!p || p->kind != Port::Control || !p->input) return {};
    float v = fromNorm(*p, normalized);
    set(*p, v);
    return textFor(*p, v);
  }
  std::string paramText(const std::string& id, double normalized) override {
    Port* p = bySymbol(id);
    return p ? textFor(*p, fromNorm(*p, normalized)) : std::string();
  }

  // ---- state
  std::string saveState() override {
    if (!inst_) return {};
    LilvState* st = lilv_state_new_from_instance(plug_, inst_, &g_map, nullptr, nullptr, nullptr, nullptr, getPortValue, this,
                                                 LV2_STATE_IS_POD | LV2_STATE_IS_PORTABLE, stateFeatures_.data());
    if (!st) return {};
    char* s = lilv_state_to_string(world_, &g_map, &g_unmap, st, "urn:rigorous:state", nullptr);
    std::string out;
    if (s) { out = b64encode((const uint8_t*)s, std::strlen(s)); std::free(s); }
    lilv_state_free(st);
    return out;
  }
  bool loadState(const std::string& state) override {
    if (!inst_ || state.empty()) return false;
    std::vector<uint8_t> raw = b64decode(state);
    std::string text(raw.begin(), raw.end());
    LilvState* st = lilv_state_new_from_string(world_, &g_map, text.c_str());
    if (!st) return false;
    {
      std::lock_guard<std::mutex> l(runMx_);
      lilv_state_restore(st, inst_, setPortValue, this, 0, stateFeatures_.data());
    }
    lilv_state_free(st);
    if (onEdit) onEdit("*", 0);  // many parameters may have changed
    return true;
  }

  // ---- window (Linux, X11UI only)
#ifdef __linux__
  bool hasGui() override { return x11Ui() != nullptr || bridgeUi() != nullptr || externalUi() != nullptr; }
  // The window is the plugin's own (nothing of the host's to put it in) when there is no X11 or GTK window to show instead.
  bool guiExternal() override { return x11Ui() == nullptr && bridgeUi() == nullptr && externalUi() != nullptr; }
  void guiRaise() override { if (extWidget_ && extWidget_->show) extWidget_->show(extWidget_); }

  bool guiOpen(HWND parent, int& w, int& h, bool& resizable) override {
    if (uiHandle_ || bridge_) return true;
    const LilvUI* ui = x11Ui();
    const bool external = ui == nullptr && bridgeUi() == nullptr;
    if (!ui && !external) return bridgeOpen(parent, w, h, resizable);
    if (external) ui = externalUi();
    if (!ui) return false;
    Display* dpy = x11gui::display();
    if (!dpy && !external) return false;
    const LilvNode* bin = lilv_ui_get_binary_uri(ui);
    const LilvNode* bun = lilv_ui_get_bundle_uri(ui);
    if (!bin || !bun) return false;
    char* binPath = lilv_file_uri_parse(lilv_node_as_uri(bin), nullptr);
    char* bunPath = lilv_file_uri_parse(lilv_node_as_uri(bun), nullptr);
    std::string err;
    uiLib_ = binPath ? plat::openLibrary(binPath, err) : nullptr;
    std::string bundlePath = bunPath ? bunPath : "";
    lilv_free(binPath); lilv_free(bunPath);
    if (!uiLib_) { LOGF("LV2: could not open the UI of %s: %s", name.c_str(), err.c_str()); return false; }
    auto fn = (LV2UI_DescriptorFunction)plat::librarySymbol(uiLib_, "lv2ui_descriptor");
    const LV2UI_Descriptor* desc = nullptr;
    const char* uiUri = lilv_node_as_uri(lilv_ui_get_uri(ui));
    for (uint32_t i = 0; fn && (desc = fn(i)); i++) if (!std::strcmp(desc->URI, uiUri)) break;
    if (!desc) { closeUiLib(); return false; }
    uiDesc_ = desc;

    uiParent_ = (void*)parent;
    uiResize_.handle = this;
    uiResize_.ui_resize = [](LV2UI_Feature_Handle h, int ww, int hh) -> int {
      Lv2Plugin* self = (Lv2Plugin*)h;
      self->wantW_ = ww; self->wantH_ = hh;
      if (self->requestResize && self->guiShown_) self->requestResize(ww, hh);
      return 0;
    };
    uiPortMap_.handle = this;
    uiPortMap_.port_index = [](LV2UI_Feature_Handle h, const char* sym) -> uint32_t {
      Port* p = ((Lv2Plugin*)h)->bySymbol(sym);
      return p ? p->index : LV2UI_INVALID_PORT_INDEX;
    };
    static float updateRate = 30.f, scale = 1.f;
    float srf = (float)sr_;
    uiOptions_ = {
        {LV2_OPTIONS_INSTANCE, 0, U(LV2_UI__updateRate), sizeof(float), U(LV2_ATOM__Float), &updateRate},
        {LV2_OPTIONS_INSTANCE, 0, U(LV2_UI__scaleFactor), sizeof(float), U(LV2_ATOM__Float), &scale},
        {LV2_OPTIONS_INSTANCE, 0, U(LV2_PARAMETERS__sampleRate), sizeof(float), U(LV2_ATOM__Float), &uiSampleRate_},
        {LV2_OPTIONS_INSTANCE, 0, 0, 0, 0, nullptr}};
    uiSampleRate_ = srf;
    LV2_Feature fParent{LV2_UI__parent, uiParent_}, fResize{LV2_UI__resize, &uiResize_}, fIdle{LV2_UI__idleInterface, nullptr},
        fMap{LV2_URID__map, &g_map}, fUnmap{LV2_URID__unmap, &g_unmap}, fPort{LV2_UI__portMap, &uiPortMap_},
        fOpt{LV2_OPTIONS__options, uiOptions_.data()}, fInst{LV2_INSTANCE_ACCESS_URI, lilv_instance_get_handle(inst_)};
    // an external window tells the host through this when the user closes it (the current and the original names of the feature)
    extHost_.ui_closed = [](void* c) { ((Lv2Plugin*)c)->externalClosed(); };
    extHost_.plugin_human_id = name.c_str();
    LV2_Feature fExt1{"http://kxstudio.sf.net/ns/lv2ext/external-ui#Host", &extHost_}, fExt2{"http://kxstudio.sf.net/ns/lv2ext/external-ui", &extHost_},
        fExt3{"http://lv2plug.in/ns/extensions/ui#external", &extHost_};
    std::vector<const LV2_Feature*> feats;
    if (!external) { feats.push_back(&fParent); feats.push_back(&fResize); }
    else { feats.push_back(&fExt1); feats.push_back(&fExt2); feats.push_back(&fExt3); }
    for (const LV2_Feature* f : {&fIdle, &fMap, &fUnmap, &fPort, &fOpt, &fInst}) feats.push_back(f);
    feats.push_back(nullptr);

    wantW_ = wantH_ = 0;
    LV2UI_Widget widget = nullptr;
    uiHandle_ = desc->instantiate(desc, uri_.c_str(), bundlePath.c_str(), uiWrite, this, &widget, feats.data());
    if (!uiHandle_ || !widget) { LOGF("LV2: the UI of %s did not start", name.c_str()); uiHandle_ = nullptr; closeUiLib(); return false; }
    uiWidget_ = (unsigned long)(uintptr_t)widget;
    if (desc->extension_data) {
      uiIdle_ = (const LV2UI_Idle_Interface*)desc->extension_data(LV2_UI__idleInterface);
      uiResizeExt_ = (const LV2UI_Resize*)desc->extension_data(LV2_UI__resize);
    }
    if (external) {
      // the widget is a table of functions, not a window: show it, then call its run function from a timer
      extWidget_ = (ExtWidget*)widget;
      w = h = 0; resizable = false;
      guiShown_ = true;
      for (auto& up : ports_) up->uiSent = 1e30f;
      pushUiValues();
      if (extWidget_->show) extWidget_->show(extWidget_);
      uiTimer_ = runloop::addTimer(this, this, 33, [this](int) { uiTick(); });
      return true;
    }
    // the size the window asked for: its own window's size, else what it passed to the resize callback
    Window root; int x, y; unsigned bw, bh, bd;
    unsigned gw = 0, gh = 0;
    if (XGetGeometry(dpy, (Window)uiWidget_, &root, &x, &y, &gw, &gh, &bw, &bd) && gw > 1 && gh > 1) { w = (int)gw; h = (int)gh; }
    else if (wantW_ > 0) { w = wantW_; h = wantH_; }
    else { w = 640; h = 400; }
    Node noResize = uriNode(world_, LV2_UI__noUserResize);
    Node uiNode = uriNode(world_, uiUri);
    Node optF = uriNode(world_, LV2_CORE__optionalFeature), reqF = uriNode(world_, LV2_CORE__requiredFeature);
    resizable = !(lilv_world_ask(world_, uiNode, optF, noResize) || lilv_world_ask(world_, uiNode, reqF, noResize));
    guiShown_ = true;
    // show every control's current value, then keep the window in step with timers on the main loop
    for (auto& up : ports_) up->uiSent = 1e30f;
    pushUiValues();
    uiTimer_ = runloop::addTimer(this, this, 33, [this](int) { uiTick(); });
    return true;
  }
  void guiSize(int w, int h) override {
    if (bridge_) {
      if (Display* d = x11gui::display()) { XResizeWindow(d, (Window)bridgeXid_, (unsigned)w, (unsigned)h); XFlush(d); }
      bridge_->resize(w, h);
      return;
    }
    if (!uiHandle_) return;
    if (uiResizeExt_ && uiResizeExt_->ui_resize) uiResizeExt_->ui_resize(uiHandle_, w, h);
    else if (Display* d = x11gui::display()) XResizeWindow(d, (Window)uiWidget_, (unsigned)w, (unsigned)h);
  }
  bool guiDpi(UINT, int&, int&) override { return false; }
  void guiClose() override {
    if (bridge_) {
      guiShown_ = false;
      runloop::removeGroup(this);
      bridge_.reset();  // asks the helper to close its window and exit
      return;
    }
    if (!uiHandle_) { closeUiLib(); return; }
    guiShown_ = false;
    runloop::removeGroup(this);
    if (extWidget_) { if (extWidget_->hide) extWidget_->hide(extWidget_); extWidget_ = nullptr; }
    if (uiDesc_ && uiDesc_->cleanup) uiDesc_->cleanup(uiHandle_);
    uiHandle_ = nullptr;
    uiIdle_ = nullptr; uiResizeExt_ = nullptr;
    closeUiLib();
  }
#else
  bool hasGui() override { return false; }
  bool guiOpen(HWND, int&, int&, bool&) override { return false; }
  void guiSize(int, int) override {}
  bool guiDpi(UINT, int&, int&) override { return false; }
  void guiClose() override {}
#endif

  // ---- audio thread
  void process(float** in, float** out, int frames, const MidiBuf& midi, MidiBuf& midiOut, const Transport& t) override {
    if (!inst_ || frames > maxBlock_ || !runMx_.try_lock()) {
      for (int c = 0; c < numOut; c++) std::memset(out[c], 0, sizeof(float) * (size_t)frames);
      return;
    }
    std::lock_guard<std::mutex> l(runMx_, std::adopt_lock);
    // answers from the worker thread
    if (workerIface_) {
      std::deque<std::vector<uint8_t>> done;
      { std::unique_lock<std::mutex> wl(workMx_, std::try_to_lock); if (wl.owns_lock()) done.swap(responses_); }
      for (auto& r : done) workerIface_->work_response(lilv_instance_get_handle(inst_), (uint32_t)r.size(), r.data());
    }
    bool timeDone = false;
    std::vector<uint8_t> msg;
    for (auto& up : ports_) {
      Port& p = *up;
      switch (p.kind) {
        case Port::Audio: {
          float* b = p.input ? (p.channel < numIn ? in[p.channel] : zero_.data()) : (p.channel < numOut ? out[p.channel] : scratch_.data());
          lilv_instance_connect_port(inst_, p.index, b);
          break;
        }
        case Port::Atom:
          if (p.input) {
            lv2_atom_forge_set_buffer(&forge_, (uint8_t*)p.abuf.data(), kAtomBytes);
            LV2_Atom_Forge_Frame seq;
            lv2_atom_forge_sequence_head(&forge_, &seq, 0);
            if (p.time && !timeDone) {
              timeDone = true;
              LV2_Atom_Forge_Frame obj;
              lv2_atom_forge_frame_time(&forge_, 0);
              lv2_atom_forge_object(&forge_, &obj, 0, uTimePosition_);
              lv2_atom_forge_key(&forge_, uTimeFrame_); lv2_atom_forge_long(&forge_, t.samples);
              lv2_atom_forge_key(&forge_, uTimeSpeed_); lv2_atom_forge_float(&forge_, 1.0f);
              lv2_atom_forge_key(&forge_, uTimeBpm_); lv2_atom_forge_float(&forge_, (float)t.bpm);
              lv2_atom_forge_pop(&forge_, &obj);
            }
            uint32_t port;
            while (uiToDsp_.pop(port, msg)) {
              if (port == p.index && msg.size() >= sizeof(LV2_Atom)) { lv2_atom_forge_frame_time(&forge_, 0); lv2_atom_forge_write(&forge_, msg.data(), (uint32_t)msg.size()); }
            }
            if (p.midi) {
              for (int i = 0; i < midi.n; i++) {
                const MidiEv& e = midi.ev[i];
                uint8_t d[3] = {e.st, e.d1, e.d2};
                uint32_t n = (e.st & 0xF0) == 0xC0 || (e.st & 0xF0) == 0xD0 ? 2 : 3;
                lv2_atom_forge_frame_time(&forge_, std::min<int64_t>(e.frame, frames - 1));
                lv2_atom_forge_atom(&forge_, n, uMidi_);
                lv2_atom_forge_write(&forge_, d, n);
              }
            }
            lv2_atom_forge_pop(&forge_, &seq);
          } else {
            LV2_Atom_Sequence* s = (LV2_Atom_Sequence*)p.abuf.data();
            s->atom.type = uChunk_;
            s->atom.size = kAtomBytes - (uint32_t)sizeof(LV2_Atom);
          }
          break;
        default: break;
      }
    }
    lilv_instance_run(inst_, (uint32_t)frames);
    if (workerIface_ && workerIface_->end_run) workerIface_->end_run(lilv_instance_get_handle(inst_));
    for (auto& up : ports_) {
      Port& p = *up;
      if (p.kind != Port::Atom || p.input) continue;
      LV2_Atom_Sequence* s = (LV2_Atom_Sequence*)p.abuf.data();
      if (s->atom.type != uSequence_) continue;
      LV2_ATOM_SEQUENCE_FOREACH(s, ev) {
        if (ev->body.type == uMidi_ && p.midi) {
          const uint8_t* d = (const uint8_t*)LV2_ATOM_BODY_CONST(&ev->body);
          if (ev->body.size >= 1 && (d[0] & 0x80) && d[0] < 0xF0) midiOut.push({(uint32_t)std::max<int64_t>(0, ev->time.frames), d[0], ev->body.size > 1 ? d[1] : (uint8_t)0, ev->body.size > 2 ? d[2] : (uint8_t)0});
        } else if (guiShown_) {
          // anything else (messages for the plugin's window) goes to the window when it is open
          uiFromDsp_.push(p.index, (uint32_t)(sizeof(LV2_Atom) + ev->body.size), &ev->body);
        }
      }
    }
  }

 private:
  static constexpr uint32_t kAtomBytes = 1 << 16;

  // ---- ports
  bool readPorts(std::string& err) {
    uint32_t n = lilv_plugin_get_num_ports(plug_);
    std::vector<float> mins(n), maxs(n), defs(n);
    lilv_plugin_get_port_ranges_float(plug_, mins.data(), maxs.data(), defs.data());
    Node cAudio = uriNode(world_, LV2_CORE__AudioPort), cControl = uriNode(world_, LV2_CORE__ControlPort), cCV = uriNode(world_, LV2_CORE__CVPort),
         cAtom = uriNode(world_, LV2_ATOM__AtomPort), cIn = uriNode(world_, LV2_CORE__InputPort), cOut = uriNode(world_, LV2_CORE__OutputPort),
         pToggled = uriNode(world_, LV2_CORE__toggled), pInteger = uriNode(world_, LV2_CORE__integer), pEnum = uriNode(world_, LV2_CORE__enumeration),
         pLog = uriNode(world_, LV2_PORT_PROPS__logarithmic), sMidi = uriNode(world_, LV2_MIDI__MidiEvent), sTime = uriNode(world_, LV2_TIME__Position),
         pUnit = uriNode(world_, LV2_UNITS__unit), rdfsLabel = uriNode(world_, "http://www.w3.org/2000/01/rdf-schema#label"),
         uSymbol = uriNode(world_, LV2_UNITS__symbol), supports = uriNode(world_, LV2_ATOM__supports), optConn = uriNode(world_, LV2_CORE__connectionOptional);
    int nIn = 0, nOut = 0;
    for (uint32_t i = 0; i < n; i++) {
      const LilvPort* lp = lilv_plugin_get_port_by_index(plug_, i);
      auto p = std::make_unique<Port>();
      p->index = i;
      p->symbol = lilv_node_as_string(lilv_port_get_symbol(plug_, lp));
      { Node nm(lilv_port_get_name(plug_, lp)); p->name = nm.n ? lilv_node_as_string(nm.n) : p->symbol; }
      p->input = lilv_port_is_a(plug_, lp, cIn);
      if (!p->input && !lilv_port_is_a(plug_, lp, cOut)) { err = "port " + p->symbol + " is neither an input nor an output"; return false; }
      if (lilv_port_is_a(plug_, lp, cAudio)) {
        p->kind = Port::Audio;
        p->channel = p->input ? nIn++ : nOut++;
      } else if (lilv_port_is_a(plug_, lp, cControl)) {
        p->kind = Port::Control;
        p->min = std::isnan(mins[i]) ? 0.f : mins[i];
        p->max = std::isnan(maxs[i]) ? 1.f : maxs[i];
        p->def = std::isnan(defs[i]) ? p->min : defs[i];
        if (p->max <= p->min) p->max = p->min + 1.f;
        p->toggled = lilv_port_has_property(plug_, lp, pToggled);
        p->integer = lilv_port_has_property(plug_, lp, pInteger);
        p->enumeration = lilv_port_has_property(plug_, lp, pEnum);
        p->logarithmic = lilv_port_has_property(plug_, lp, pLog) && p->min > 0.f;
        p->value = p->def;
        if (LilvScalePoints* sp = lilv_port_get_scale_points(plug_, lp)) {
          LILV_FOREACH(scale_points, k, sp) {
            const LilvScalePoint* pt = lilv_scale_points_get(sp, k);
            const LilvNode* val = lilv_scale_point_get_value(pt);
            const LilvNode* lab = lilv_scale_point_get_label(pt);
            if (val && lab && (lilv_node_is_float(val) || lilv_node_is_int(val))) p->scale.push_back({lilv_node_as_float(val), lilv_node_as_string(lab)});
          }
          lilv_scale_points_free(sp);
          std::sort(p->scale.begin(), p->scale.end(), [](auto& a, auto& b) { return a.first < b.first; });
        }
        if (LilvNodes* un = lilv_port_get_value(plug_, lp, pUnit)) {
          const LilvNode* u = lilv_nodes_get_first(un);
          if (u) { Node sym(lilv_world_get(world_, u, uSymbol, nullptr)); Node lab(lilv_world_get(world_, u, rdfsLabel, nullptr)); p->units = sym.n ? lilv_node_as_string(sym.n) : lab.n ? lilv_node_as_string(lab.n) : ""; }
          lilv_nodes_free(un);
        }
      } else if (lilv_port_is_a(plug_, lp, cCV)) {
        p->kind = Port::CV;
      } else if (lilv_port_is_a(plug_, lp, cAtom)) {
        p->kind = Port::Atom;
        if (LilvNodes* sup = lilv_port_get_value(plug_, lp, supports)) {
          LILV_FOREACH(nodes, k, sup) {
            const LilvNode* s = lilv_nodes_get(sup, k);
            if (lilv_node_equals(s, sMidi)) p->midi = true;
            if (lilv_node_equals(s, sTime)) p->time = true;
          }
          lilv_nodes_free(sup);
        }
        if (p->midi) { if (p->input) acceptsMidi = true; else producesMidi = true; }
      } else if (!lilv_port_has_property(plug_, lp, optConn)) {
        err = "port " + p->symbol + " has a type this host does not know";
        return false;
      }
      ports_.push_back(std::move(p));
    }
    numIn = nIn; numOut = nOut;
    autoOut = nOut;
    if (nOut > 0) outBusEnds = {nOut};
    for (auto& p : ports_) symbols_[p->symbol] = p.get();
    uTimePosition_ = U(LV2_TIME__Position); uTimeFrame_ = U(LV2_TIME__frame); uTimeSpeed_ = U(LV2_TIME__speed); uTimeBpm_ = U(LV2_TIME__beatsPerMinute);
    uMidi_ = U(LV2_MIDI__MidiEvent); uSequence_ = U(LV2_ATOM__Sequence); uChunk_ = U(LV2_ATOM__Chunk); uFloat_ = U(LV2_ATOM__Float);
    uInt_ = U(LV2_ATOM__Int); uLong_ = U(LV2_ATOM__Long); uDouble_ = U(LV2_ATOM__Double); uEventTransfer_ = U(LV2_ATOM__eventTransfer);
    return true;
  }

  Port* bySymbol(const std::string& s) { auto it = symbols_.find(s); return it == symbols_.end() ? nullptr : it->second; }
  static float get(Port& p) { return std::atomic_ref<float>(p.value).load(std::memory_order_relaxed); }
  static void set(Port& p, float v) { std::atomic_ref<float>(p.value).store(v, std::memory_order_relaxed); }

  static double toNorm(const Port& p, float v) {
    double n = p.logarithmic ? std::log((double)v / p.min) / std::log((double)p.max / p.min) : (double)(v - p.min) / (double)(p.max - p.min);
    return std::min(1.0, std::max(0.0, n));
  }
  static float fromNorm(const Port& p, double n) {
    n = std::min(1.0, std::max(0.0, n));
    if (p.toggled) return n >= 0.5 ? p.max : p.min;
    double v = p.logarithmic ? p.min * std::pow((double)p.max / p.min, n) : p.min + n * (p.max - p.min);
    if (p.integer || p.enumeration) v = std::round(v);
    if (p.enumeration && !p.scale.empty()) {  // snap to the nearest listed value
      double best = p.scale[0].first;
      for (auto& s : p.scale) if (std::fabs(s.first - v) < std::fabs(best - v)) best = s.first;
      v = best;
    }
    return (float)v;
  }
  static std::string textFor(const Port& p, float v) {
    for (auto& s : p.scale) if (std::fabs(s.first - v) < 1e-4f) return s.second;
    if (p.toggled) return v > (p.min + p.max) / 2 ? "On" : "Off";
    char b[64];
    if (p.integer) std::snprintf(b, sizeof b, "%d", (int)std::lround(v)); else std::snprintf(b, sizeof b, "%.4g", (double)v);
    return p.units.empty() ? std::string(b) : std::string(b) + " " + p.units;
  }

  // ---- features handed to the plugin
  static int logPrintf(LV2_Log_Handle, LV2_URID, const char* fmt, ...) {
    char b[512];
    va_list a;
    va_start(a, fmt);
    int n = std::vsnprintf(b, sizeof b, fmt, a);
    va_end(a);
    LOGF("LV2 plugin: %s", b);
    return n;
  }
  static int logVprintf(LV2_Log_Handle, LV2_URID, const char* fmt, va_list a) {
    char b[512];
    int n = std::vsnprintf(b, sizeof b, fmt, a);
    LOGF("LV2 plugin: %s", b);
    return n;
  }
  void buildFeatures() {
    uint32_t bmin = 1, bmax = (uint32_t)maxBlock_, seq = kAtomBytes;
    float srf = (float)sr_;
    options_ = {{LV2_OPTIONS_INSTANCE, 0, U(LV2_PARAMETERS__sampleRate), sizeof(float), U(LV2_ATOM__Float), nullptr},
                {LV2_OPTIONS_INSTANCE, 0, U(LV2_BUF_SIZE__minBlockLength), sizeof(uint32_t), U(LV2_ATOM__Int), nullptr},
                {LV2_OPTIONS_INSTANCE, 0, U(LV2_BUF_SIZE__maxBlockLength), sizeof(uint32_t), U(LV2_ATOM__Int), nullptr},
                {LV2_OPTIONS_INSTANCE, 0, U(LV2_BUF_SIZE__nominalBlockLength), sizeof(uint32_t), U(LV2_ATOM__Int), nullptr},
                {LV2_OPTIONS_INSTANCE, 0, U(LV2_BUF_SIZE__sequenceSize), sizeof(uint32_t), U(LV2_ATOM__Int), nullptr},
                {LV2_OPTIONS_INSTANCE, 0, 0, 0, 0, nullptr}};
    optSr_ = srf; optMin_ = bmin; optMax_ = bmax; optNom_ = bmax; optSeq_ = seq;
    options_[0].value = &optSr_; options_[1].value = &optMin_; options_[2].value = &optMax_; options_[3].value = &optNom_; options_[4].value = &optSeq_;
    worker_.handle = this;
    worker_.schedule_work = [](LV2_Worker_Schedule_Handle h, uint32_t size, const void* data) -> LV2_Worker_Status {
      Lv2Plugin* self = (Lv2Plugin*)h;
      { std::lock_guard<std::mutex> l(self->workMx_); self->requests_.emplace_back((const uint8_t*)data, (const uint8_t*)data + size); }
      self->workCv_.notify_one();
      return LV2_WORKER_SUCCESS;
    };
    log_.handle = this;
    log_.printf = &Lv2Plugin::logPrintf;
    log_.vprintf = &Lv2Plugin::logVprintf;
    stateDir_ = plat::dataDir() + "/lv2-state/" + std::to_string((uintptr_t)this);
    makePath_.handle = this;
    makePath_.path = [](LV2_State_Make_Path_Handle h, const char* p) -> char* {
      Lv2Plugin* self = (Lv2Plugin*)h;
      std::string full = self->stateDir_ + "/" + p;
      return strdup(full.c_str());
    };
    mapPath_.handle = this;
    mapPath_.abstract_path = [](LV2_State_Map_Path_Handle, const char* abs) -> char* { return strdup(abs); };
    mapPath_.absolute_path = [](LV2_State_Map_Path_Handle, const char* abs) -> char* { return strdup(abs); };
    fMap_ = {LV2_URID__map, &g_map}; fUnmap_ = {LV2_URID__unmap, &g_unmap}; fOpt_ = {LV2_OPTIONS__options, options_.data()};
    fBounded_ = {LV2_BUF_SIZE__boundedBlockLength, nullptr}; fWorker_ = {LV2_WORKER__schedule, &worker_}; fLog_ = {LV2_LOG__log, &log_};
    fMake_ = {LV2_STATE__makePath, &makePath_}; fMapPath_ = {LV2_STATE__mapPath, &mapPath_};
    features_ = {&fMap_, &fUnmap_, &fOpt_, &fBounded_, &fWorker_, &fLog_, &fMake_, &fMapPath_, nullptr};
    stateFeatures_ = {&fMap_, &fUnmap_, &fMake_, &fMapPath_, nullptr};
  }

  static const void* getPortValue(const char* symbol, void* user, uint32_t* size, uint32_t* type) {
    Lv2Plugin* self = (Lv2Plugin*)user;
    Port* p = self->bySymbol(symbol);
    if (!p || p->kind != Port::Control) { *size = 0; *type = 0; return nullptr; }
    *size = sizeof(float); *type = self->uFloat_;
    return &p->value;
  }
  static void setPortValue(const char* symbol, void* user, const void* value, uint32_t size, uint32_t type) {
    Lv2Plugin* self = (Lv2Plugin*)user;
    Port* p = self->bySymbol(symbol);
    if (!p || p->kind != Port::Control || !p->input) return;
    if (type == self->uFloat_ && size == sizeof(float)) set(*p, *(const float*)value);
    else if (type == self->uInt_ && size == sizeof(int32_t)) set(*p, (float)*(const int32_t*)value);
    else if (type == self->uLong_ && size == sizeof(int64_t)) set(*p, (float)*(const int64_t*)value);
    else if (type == self->uDouble_ && size == sizeof(double)) set(*p, (float)*(const double*)value);
  }

  // ---- the worker thread
  void startWorker() {
    stopWorkerFlag_ = false;
    workThread_ = std::thread([this] {
      std::unique_lock<std::mutex> l(workMx_);
      while (!stopWorkerFlag_) {
        workCv_.wait(l, [this] { return stopWorkerFlag_ || !requests_.empty(); });
        while (!requests_.empty() && !stopWorkerFlag_) {
          std::vector<uint8_t> req = std::move(requests_.front());
          requests_.pop_front();
          l.unlock();
          workerIface_->work(lilv_instance_get_handle(inst_), [](LV2_Worker_Respond_Handle h, uint32_t size, const void* data) -> LV2_Worker_Status {
            Lv2Plugin* self = (Lv2Plugin*)h;
            std::lock_guard<std::mutex> g(self->workMx_);
            self->responses_.emplace_back((const uint8_t*)data, (const uint8_t*)data + size);
            return LV2_WORKER_SUCCESS;
          }, this, (uint32_t)req.size(), req.data());
          l.lock();
        }
      }
    });
  }
  void stopWorker() {
    if (!workThread_.joinable()) return;
    { std::lock_guard<std::mutex> l(workMx_); stopWorkerFlag_ = true; }
    workCv_.notify_all();
    workThread_.join();
  }

#ifdef __linux__
  // ---- the window
  const LilvUI* x11Ui() {
    if (!uisChecked_) {
      uisChecked_ = true;
      uis_ = lilv_plugin_get_uis(plug_);
      Node x11 = uriNode(world_, LV2_UI__X11UI);
      Node ext1 = uriNode(world_, "http://kxstudio.sf.net/ns/lv2ext/external-ui#Widget"), ext2 = uriNode(world_, "http://lv2plug.in/ns/extensions/ui#external");
      if (uis_) LILV_FOREACH(uis, i, uis_) {
        const LilvUI* u = lilv_uis_get(uis_, i);
        if (!x11Ui_ && lilv_ui_is_a(u, x11)) x11Ui_ = u;
        if (!extUi_ && (lilv_ui_is_a(u, ext1) || lilv_ui_is_a(u, ext2))) extUi_ = u;
      }
    }
    return x11Ui_;
  }
  // A window the plugin makes for itself (see the top of the file).
  const LilvUI* externalUi() { x11Ui(); return extUi_; }
  // Called by the plugin when its window was closed. The window is closed here a moment later, not inside the plugin's own call.
  void externalClosed() {
    if (!guiShown_) return;
    guiShown_ = false;
    runloop::addTimer(this, this, 1, [this](int id) { runloop::removeTimer(id); if (requestClose) requestClose(); });
  }
  void closeUiLib() { if (uiLib_) { plat::closeLibrary(uiLib_); uiLib_ = nullptr; } uiDesc_ = nullptr; }

  // Whether the plugin's window can be shown by one of the GTK helpers next to the engine program: its window is a GTK 3 (or 2)
  // window, the helper for that toolkit was built, and it does not need the plugin's own instance (which cannot cross processes).
  const LilvUI* bridgeUi() {
    if (!bridgeChecked_) {
      bridgeChecked_ = true;
      x11Ui();  // loads the list of windows
      std::string dir = plat::exePath();
      size_t slash = dir.rfind('/');
      dir = slash == std::string::npos ? "." : dir.substr(0, slash);
      struct Kind { const char* uiClass; const char* helper; };
      for (Kind k : {Kind{LV2_UI__Gtk3UI, "rigorous-lv2-ui-gtk3"}, Kind{LV2_UI__GtkUI, "rigorous-lv2-ui-gtk2"}}) {
        std::string exe = dir + "/" + k.helper;
        if (!plat::fileExists(exe) || !uis_) continue;
        Node cls = uriNode(world_, k.uiClass), inst = uriNode(world_, LV2_INSTANCE_ACCESS_URI), reqF = uriNode(world_, LV2_CORE__requiredFeature);
        LILV_FOREACH(uis, i, uis_) {
          const LilvUI* u = lilv_uis_get(uis_, i);
          if (!lilv_ui_is_a(u, cls)) continue;
          Node uiNode = uriNode(world_, lilv_node_as_uri(lilv_ui_get_uri(u)));
          if (lilv_world_ask(world_, uiNode, reqF, inst)) continue;
          bridgeUi_ = u; bridgeExe_ = exe;
          return bridgeUi_;
        }
      }
    }
    return bridgeUi_;
  }
  bool uiResizable(const char* uiUri) {
    Node noResize = uriNode(world_, LV2_UI__noUserResize), uiNode = uriNode(world_, uiUri);
    Node optF = uriNode(world_, LV2_CORE__optionalFeature), reqF = uriNode(world_, LV2_CORE__requiredFeature);
    return !(lilv_world_ask(world_, uiNode, optF, noResize) || lilv_world_ask(world_, uiNode, reqF, noResize));
  }
  bool bridgeOpen(HWND parent, int& w, int& h, bool& resizable) {
    const LilvUI* ui = bridgeUi();
    if (!ui) return false;
    char* binPath = lilv_file_uri_parse(lilv_node_as_uri(lilv_ui_get_binary_uri(ui)), nullptr);
    char* bunPath = lilv_file_uri_parse(lilv_node_as_uri(lilv_ui_get_bundle_uri(ui)), nullptr);
    std::string binary = binPath ? binPath : "", bundle = bunPath ? bunPath : "";
    lilv_free(binPath); lilv_free(bunPath);
    const char* uiUri = lilv_node_as_uri(lilv_ui_get_uri(ui));
    auto br = std::make_unique<UiBridge>();
    br->onWrite = [this](uint32_t i, uint32_t n, uint32_t proto, const void* d) { handleUiWrite(i, n, proto, d); };
    br->onResizeRequest = [this](int ww, int hh) { if (requestResize && guiShown_) requestResize(ww, hh); };
    br->onGone = [this]() {
      // the helper ended: close the window, after the current callback has finished
      guiShown_ = false;
      runloop::addTimer(this, this, 1, [this](int id) { runloop::removeTimer(id); if (requestClose) requestClose(); });
    };
    std::string err;
    if (!br->start(bridgeExe_, err)) { LOGF("LV2: %s", err.c_str()); return false; }
    std::vector<std::string> symbols;
    for (auto& p : ports_) symbols.push_back(p->symbol);
    unsigned long xid = 0;
    if (!br->open((unsigned long)(uintptr_t)parent, (float)sr_, binary, uiUri, uri_, bundle, symbols, w, h, xid, err)) {
      LOGF("LV2: the window of %s could not be shown: %s", name.c_str(), err.c_str());
      return false;
    }
    bridgeXid_ = xid;
    resizable = uiResizable(uiUri);
    bridge_ = std::move(br);
    guiShown_ = true;
    for (auto& up : ports_) up->uiSent = 1e30f;
    pushUiValues();
    runloop::addFd(this, this, bridge_->fd(), POLLIN, [this](int, int) { if (bridge_) bridge_->pump(); });
    uiTimer_ = runloop::addTimer(this, this, 33, [this](int) { uiTick(); });
    return true;
  }

  // Called by the window when the user changes something in it.
  static void uiWrite(LV2UI_Controller c, uint32_t index, uint32_t size, uint32_t protocol, const void* buf) {
    ((Lv2Plugin*)c)->handleUiWrite(index, size, protocol, buf);
  }
  void handleUiWrite(uint32_t index, uint32_t size, uint32_t protocol, const void* buf) {
    if (index >= ports_.size()) return;
    Port& p = *ports_[index];
    if (protocol == 0 && size == sizeof(float) && p.kind == Port::Control && p.input) {
      float v = *(const float*)buf;
      set(p, v);
      p.uiSent = v;  // it came from the window: do not echo it back
      if (onEdit) onEdit(p.symbol, toNorm(p, v));
    } else if (protocol == uEventTransfer_ && p.kind == Port::Atom && p.input) {
      uiToDsp_.push(index, size, buf);
    }
  }
  // Delivers a value or message to the window, whichever way it is shown.
  void sendPortEvent(uint32_t index, uint32_t size, uint32_t protocol, const void* data) {
    if (bridge_) bridge_->portEvent(index, size, protocol, data);
    else if (uiHandle_ && uiDesc_ && uiDesc_->port_event) uiDesc_->port_event(uiHandle_, index, size, protocol, data);
  }
  bool windowOpen() const { return uiHandle_ != nullptr || bridge_ != nullptr; }
  // Tell the window about control values that changed (from the side panel, a trigger, or a meter in the plugin).
  void pushUiValues() {
    if (!windowOpen()) return;
    for (auto& up : ports_) {
      Port& p = *up;
      if (p.kind != Port::Control) continue;
      float v = get(p);
      if (v == p.uiSent) continue;
      p.uiSent = v;
      sendPortEvent(p.index, sizeof(float), 0, &v);
    }
  }
  void uiTick() {
    if (!windowOpen()) return;
    pushUiValues();
    uint32_t port;
    std::vector<uint8_t> msg;
    int budget = 64;
    while (budget-- > 0 && uiFromDsp_.pop(port, msg)) {
      if (msg.size() >= sizeof(LV2_Atom)) sendPortEvent(port, (uint32_t)msg.size(), uEventTransfer_, msg.data());
    }
    if (extWidget_ && extWidget_->run) extWidget_->run(extWidget_);
    if (uiHandle_ && uiIdle_ && uiIdle_->idle) uiIdle_->idle(uiHandle_);  // (a window that asks to be closed is closed with the window manager's button)
  }
#endif

  std::string path_, uri_;
  LilvWorld* world_ = nullptr;
  const LilvPlugin* plug_ = nullptr;
  LilvInstance* inst_ = nullptr;
  double sr_ = 48000;
  int maxBlock_ = 512;
  LV2_URID id_ = 0;
  std::vector<std::unique_ptr<Port>> ports_;
  std::unordered_map<std::string, Port*> symbols_;
  std::vector<float> zero_, scratch_;
  std::mutex runMx_;
  LV2_Atom_Forge forge_{};
  LV2_URID uTimePosition_ = 0, uTimeFrame_ = 0, uTimeSpeed_ = 0, uTimeBpm_ = 0, uMidi_ = 0, uSequence_ = 0, uChunk_ = 0, uFloat_ = 0, uInt_ = 0, uLong_ = 0,
           uDouble_ = 0, uEventTransfer_ = 0;
  // features
  std::vector<LV2_Options_Option> options_;
  float optSr_ = 48000; uint32_t optMin_ = 1, optMax_ = 512, optNom_ = 512, optSeq_ = kAtomBytes;
  LV2_Worker_Schedule worker_{};
  LV2_Log_Log log_{};
  LV2_State_Make_Path makePath_{};
  LV2_State_Map_Path mapPath_{};
  std::string stateDir_;
  LV2_Feature fMap_{}, fUnmap_{}, fOpt_{}, fBounded_{}, fWorker_{}, fLog_{}, fMake_{}, fMapPath_{};
  std::vector<const LV2_Feature*> features_, stateFeatures_;
  // worker
  const LV2_Worker_Interface* workerIface_ = nullptr;
  std::thread workThread_;
  std::mutex workMx_;
  std::condition_variable workCv_;
  std::deque<std::vector<uint8_t>> requests_, responses_;
  bool stopWorkerFlag_ = false;
  // window
  MsgRing uiToDsp_, uiFromDsp_;
#ifdef __linux__
  bool uisChecked_ = false, bridgeChecked_ = false;
  const LilvUI* bridgeUi_ = nullptr;
  std::string bridgeExe_;
  std::unique_ptr<UiBridge> bridge_;
  unsigned long bridgeXid_ = 0;
  LilvUIs* uis_ = nullptr;
  const LilvUI* x11Ui_ = nullptr;
  const LilvUI* extUi_ = nullptr;
  struct ExtWidget { void (*run)(ExtWidget*); void (*show)(ExtWidget*); void (*hide)(ExtWidget*); };  // LV2_External_UI_Widget
  struct ExtHost { void (*ui_closed)(void* controller); const char* plugin_human_id; };                // LV2_External_UI_Host
  ExtHost extHost_{};
  ExtWidget* extWidget_ = nullptr;
  void* uiLib_ = nullptr;
  const LV2UI_Descriptor* uiDesc_ = nullptr;
  LV2UI_Handle uiHandle_ = nullptr;
  unsigned long uiWidget_ = 0;
  void* uiParent_ = nullptr;
  LV2UI_Resize uiResize_{};
  LV2UI_Port_Map uiPortMap_{};
  std::vector<LV2_Options_Option> uiOptions_;
  float uiSampleRate_ = 48000;
  const LV2UI_Idle_Interface* uiIdle_ = nullptr;
  const LV2UI_Resize* uiResizeExt_ = nullptr;
  int wantW_ = 0, wantH_ = 0;
  int uiTimer_ = 0;
#endif
  std::atomic<bool> guiShown_{false};
};

}  // namespace

std::unique_ptr<Plugin> loadLv2(const std::string& path, const std::string& uid, std::string& err) {
  auto p = std::make_unique<Lv2Plugin>();
  if (!p->init(path, uid, err)) return nullptr;
  return p;
}

// The plugins in one LV2 bundle (a folder ending in .lv2).
std::vector<PluginDesc> scanLv2File(const std::string& path, std::string& err) {
  std::vector<PluginDesc> out;
  LilvWorld* world = lilv_world_new();
  {  // the nodes must be freed before the world they belong to
  Node bundle;
  bundleDirUri(world, path, bundle);
  lilv_world_load_bundle(world, bundle);
  Node instrument = uriNode(world, LV2_CORE__InstrumentPlugin), rdfType = uriNode(world, "http://www.w3.org/1999/02/22-rdf-syntax-ns#type");
  Node cAudio = uriNode(world, LV2_CORE__AudioPort), cIn = uriNode(world, LV2_CORE__InputPort), cAtom = uriNode(world, LV2_ATOM__AtomPort),
       sMidi = uriNode(world, LV2_MIDI__MidiEvent), supports = uriNode(world, LV2_ATOM__supports);
  const LilvPlugins* all = lilv_world_get_all_plugins(world);
  LILV_FOREACH(plugins, i, all) {
    const LilvPlugin* pl = lilv_plugins_get(all, i);
    PluginDesc d;
    d.format = "lv2";
    d.path = path;
    d.uid = lilv_node_as_uri(lilv_plugin_get_uri(pl));
    Node nm(lilv_plugin_get_name(pl));
    d.name = nm.n ? lilv_node_as_string(nm.n) : d.uid;
    Node au(lilv_plugin_get_author_name(pl));
    d.vendor = au.n ? lilv_node_as_string(au.n) : "";
    bool inst = lilv_world_ask(world, lilv_plugin_get_uri(pl), rdfType, instrument);
    if (!inst) {  // an instrument by its ports: it takes MIDI and has no audio input
      bool midiIn = false, audioIn = false;
      uint32_t n = lilv_plugin_get_num_ports(pl);
      for (uint32_t k = 0; k < n; k++) {
        const LilvPort* lp = lilv_plugin_get_port_by_index(pl, k);
        if (!lilv_port_is_a(pl, lp, cIn)) continue;
        if (lilv_port_is_a(pl, lp, cAudio)) audioIn = true;
        if (lilv_port_is_a(pl, lp, cAtom)) if (LilvNodes* s = lilv_port_get_value(pl, lp, supports)) { LILV_FOREACH(nodes, j, s) if (lilv_node_equals(lilv_nodes_get(s, j), sMidi)) midiIn = true; lilv_nodes_free(s); }
      }
      inst = midiIn && !audioIn;
    }
    d.kind = inst ? "Instrument" : "Effect";
    // its classes, without the LV2 core prefix; every plugin is also a plain "Plugin", which says nothing
    if (LilvNodes* types = lilv_plugin_get_value(pl, rdfType)) {
      const std::string core = LV2_CORE_PREFIX;
      LILV_FOREACH(nodes, k, types) {
        const LilvNode* t = lilv_nodes_get(types, k);
        std::string uri = lilv_node_is_uri(t) ? lilv_node_as_uri(t) : "";
        if (uri.compare(0, core.size(), core) == 0 && uri != LV2_CORE__Plugin) d.addCat(uri.substr(core.size()));
      }
      lilv_nodes_free(types);
    }
    out.push_back(d);
  }
  }
  lilv_world_free(world);
  if (out.empty()) err = "no LV2 plugins found in " + path;
  return out;
}
#endif  // RIGOROUS_HAS_LV2
