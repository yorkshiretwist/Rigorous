// CLAP hosting: scanning, loading, processing, parameters, state and the Win32 GUI.
#include "plugin.hpp"
#include "platform.hpp"
#include <clap/clap.h>
#include <cmath>
#include <cstring>
#ifdef __linux__
#include "runloop.hpp"
#endif

namespace {

union EvStore {
  clap_event_header_t h;
  clap_event_note_t note;
  clap_event_midi_t midi;
  clap_event_param_value_t pv;
};

struct Module {
  void* lib = nullptr;
  const clap_plugin_entry_t* entry = nullptr;
  const clap_plugin_factory_t* factory = nullptr;
  bool inited = false;
  bool open(const std::string& path, std::string& err) {
    lib = plat::openLibrary(path, err);
    if (!lib) return false;
    entry = reinterpret_cast<const clap_plugin_entry_t*>(plat::librarySymbol(lib, "clap_entry"));
    if (!entry) { err = "not a CLAP plugin (no clap_entry)"; return false; }
    if (!entry->init(path.c_str())) { err = "clap_entry.init failed"; return false; }
    inited = true;
    factory = static_cast<const clap_plugin_factory_t*>(entry->get_factory(CLAP_PLUGIN_FACTORY_ID));
    if (!factory) { err = "no plugin factory"; return false; }
    return true;
  }
  ~Module() {
    if (inited && entry) entry->deinit();
    if (lib) plat::closeLibrary(lib);
  }
};

bool hasFeature(const clap_plugin_descriptor_t* d, const char* f) {
  if (!d->features) return false;
  for (const char* const* p = d->features; *p; ++p) if (!std::strcmp(*p, f)) return true;
  return false;
}

class ClapPlugin;
ClapPlugin* self(const clap_host_t* h);

#ifdef __linux__
short toPoll(clap_posix_fd_flags_t f) {
  short r = 0;
  if (f & CLAP_POSIX_FD_READ) r |= POLLIN;
  if (f & CLAP_POSIX_FD_WRITE) r |= POLLOUT;
  return r;
}
clap_posix_fd_flags_t toClapFlags(int rev) {
  clap_posix_fd_flags_t f = 0;
  if (rev & (POLLIN | POLLHUP)) f |= CLAP_POSIX_FD_READ;
  if (rev & POLLOUT) f |= CLAP_POSIX_FD_WRITE;
  if (rev & (POLLERR | POLLNVAL)) f |= CLAP_POSIX_FD_ERROR;
  return f;
}
#endif

class ClapPlugin : public Plugin {
 public:
  Module mod;
  const clap_plugin_t* p = nullptr;
  const clap_plugin_audio_ports_t* aports = nullptr;
  const clap_plugin_note_ports_t* nports = nullptr;
  const clap_plugin_params_t* params_ = nullptr;
  const clap_plugin_state_t* state_ = nullptr;
  const clap_plugin_gui_t* gui_ = nullptr;
  clap_host_t host{};
  int inPortCount = 0, outPortCount = 0, mainIn = -1, mainOut = -1;
  std::vector<uint32_t> inCh, outCh;
  std::vector<int> outOff;  // where each output port's channels start in the engine's output array, -1 if not exposed
  bool useClapDialect = true, midiDialect = false;
  bool active = false, started = false, guiCreated = false;
  double sr = 48000; int maxBlock = 512;
  std::vector<std::vector<float>> silence, sink;  // buffers for the ports we do not expose
  std::vector<EvStore> events = std::vector<EvStore>(2048);
  uint32_t evCount = 0;
  std::mutex pmx;
  std::vector<std::pair<uint32_t, double>> pending;  // param id, actual value
  std::vector<std::pair<uint32_t, double>> local;
  std::vector<clap_audio_buffer_t> inBufs, outBufs;
  std::vector<std::vector<float*>> inPtrs, outPtrs;
  clap_event_transport_t transport{};
  clap_input_events_t inEvents{};
  clap_output_events_t outEvents{};
#ifdef __linux__
  // Timers and descriptors the plugin asked the host to watch (the main loop calls them back through here).
  const clap_plugin_timer_support_t* timerExt = nullptr;
  const clap_plugin_posix_fd_support_t* fdExt = nullptr;
  bool extsLooked = false;
  void lookExts() {
    if (extsLooked || !p) return;
    extsLooked = true;
    timerExt = static_cast<const clap_plugin_timer_support_t*>(p->get_extension(p, CLAP_EXT_TIMER_SUPPORT));
    fdExt = static_cast<const clap_plugin_posix_fd_support_t*>(p->get_extension(p, CLAP_EXT_POSIX_FD_SUPPORT));
  }
  void onTimer(clap_id id) { lookExts(); if (timerExt && timerExt->on_timer) timerExt->on_timer(p, id); }
  void onFd(int fd, int revents) { lookExts(); if (fdExt && fdExt->on_fd) fdExt->on_fd(p, fd, toClapFlags(revents)); }
#endif

  static uint32_t evSize(const clap_input_events_t* l) { return static_cast<ClapPlugin*>(l->ctx)->evCount; }
  static const clap_event_header_t* evGet(const clap_input_events_t* l, uint32_t i) {
    auto* s = static_cast<ClapPlugin*>(l->ctx);
    return i < s->evCount ? &s->events[i].h : nullptr;
  }
  // What the plugin plays comes back as events (notes in CLAP's own dialect or raw MIDI); everything else it sends is dropped.
  MidiBuf* midiOutCur = nullptr;
  static bool evPush(const clap_output_events_t* l, const clap_event_header_t* h) {
    auto* s = static_cast<ClapPlugin*>(l->ctx);
    if (!s->midiOutCur || h->space_id != CLAP_CORE_EVENT_SPACE_ID) return true;
    auto vel = [](double v) { return (uint8_t)std::clamp((int)std::lround(v * 127.0), 0, 127); };
    switch (h->type) {
      case CLAP_EVENT_NOTE_ON: case CLAP_EVENT_NOTE_OFF: case CLAP_EVENT_NOTE_CHOKE: {
        auto* n = reinterpret_cast<const clap_event_note_t*>(h);
        if (n->key < 0 || n->key > 127) break;  // a wildcard note has no MIDI equivalent
        uint8_t ch = (uint8_t)(std::max<int16_t>(n->channel, 0) & 15);
        if (h->type == CLAP_EVENT_NOTE_ON) s->midiOutCur->push({h->time, (uint8_t)(0x90 | ch), (uint8_t)n->key, std::max<uint8_t>(vel(n->velocity), 1)});
        else s->midiOutCur->push({h->time, (uint8_t)(0x80 | ch), (uint8_t)n->key, vel(n->velocity)});
        break;
      }
      case CLAP_EVENT_MIDI: {
        auto* m = reinterpret_cast<const clap_event_midi_t*>(h);
        if (m->data[0] >= 0x80 && m->data[0] < 0xF0) s->midiOutCur->push({h->time, m->data[0], m->data[1], m->data[2]});
        break;
      }
    }
    return true;
  }

  ~ClapPlugin() override {
#ifdef __linux__
    runloop::removeGroup(this);
#endif
    if (p) {
      if (guiCreated) guiClose();
      if (started && p->stop_processing) p->stop_processing(p);
      if (active) p->deactivate(p);
      p->destroy(p);
    }
  }

  bool init(const std::string& path, const std::string& uid, std::string& err) {
    if (!mod.open(path, err)) return false;
    host.clap_version = CLAP_VERSION;
    host.host_data = this;
    host.name = "Rigorous";
    host.vendor = "Rigorous";
    host.url = "";
    host.version = "0.3.0";
    host.get_extension = [](const clap_host_t*, const char* id) -> const void* {
      static const clap_host_thread_check_t tc = {
          [](const clap_host_t*) { return currentThreadId() == g_mainThreadId.load(); },
          [](const clap_host_t*) { return currentThreadId() == g_audioThreadId.load(); }};
      static const clap_host_gui_t gui = {
          [](const clap_host_t*) {},
          [](const clap_host_t* h, uint32_t w, uint32_t hh) {
            auto* s = self(h);
            if (s && s->requestResize) { s->requestResize((int)w, (int)hh); return true; }
            return false;
          },
          [](const clap_host_t*) { return true; }, [](const clap_host_t*) { return true; }, [](const clap_host_t*, bool) {}};
      static const clap_host_params_t prm = {[](const clap_host_t*, clap_param_rescan_flags) {}, [](const clap_host_t*, clap_id, clap_param_clear_flags) {}, [](const clap_host_t*) {}};
      static const clap_host_state_t st = {[](const clap_host_t*) {}};
      static const clap_host_latency_t lat = {[](const clap_host_t*) {}};
#ifdef __linux__
      static const clap_host_timer_support_t tim = {
          [](const clap_host_t* h, uint32_t ms, clap_id* tid) -> bool {
            auto* s = self(h);
            if (!s || !tid) return false;
            *tid = (clap_id)runloop::addTimer(s, nullptr, (int)ms, [s](int i) { s->onTimer((clap_id)i); });
            return true;
          },
          [](const clap_host_t*, clap_id tid) -> bool { runloop::removeTimer((int)tid); return true; }};
      static const clap_host_posix_fd_support_t fdx = {
          [](const clap_host_t* h, int fd, clap_posix_fd_flags_t flags) -> bool {
            auto* s = self(h);
            if (!s) return false;
            runloop::addFd(s, nullptr, fd, toPoll(flags), [s](int f, int rev) { s->onFd(f, rev); });
            return true;
          },
          [](const clap_host_t* h, int fd, clap_posix_fd_flags_t flags) -> bool {
            auto* s = self(h);
            if (!s) return false;
            runloop::modifyFd(s, fd, toPoll(flags));
            return true;
          },
          [](const clap_host_t* h, int fd) -> bool {
            auto* s = self(h);
            if (!s) return false;
            runloop::removeFd(s, fd);
            return true;
          }};
      if (!std::strcmp(id, CLAP_EXT_TIMER_SUPPORT)) return &tim;
      if (!std::strcmp(id, CLAP_EXT_POSIX_FD_SUPPORT)) return &fdx;
#endif
      if (!std::strcmp(id, CLAP_EXT_THREAD_CHECK)) return &tc;
      if (!std::strcmp(id, CLAP_EXT_GUI)) return &gui;
      if (!std::strcmp(id, CLAP_EXT_PARAMS)) return &prm;
      if (!std::strcmp(id, CLAP_EXT_STATE)) return &st;
      if (!std::strcmp(id, CLAP_EXT_LATENCY)) return &lat;
      return nullptr;
    };
    host.request_restart = [](const clap_host_t*) {};
    host.request_process = [](const clap_host_t*) {};
    host.request_callback = [](const clap_host_t*) {};

    const clap_plugin_descriptor_t* d = nullptr;
    uint32_t n = mod.factory->get_plugin_count(mod.factory);
    for (uint32_t i = 0; i < n; i++) {
      auto* c = mod.factory->get_plugin_descriptor(mod.factory, i);
      if (c && uid == c->id) { d = c; break; }
    }
    if (!d) { err = "plugin id not found in this file"; return false; }
    name = d->name ? d->name : uid;
    vendor = d->vendor ? d->vendor : "";
    p = mod.factory->create_plugin(mod.factory, &host, d->id);
    if (!p) { err = "create_plugin failed"; return false; }
    if (!p->init(p)) { err = "plugin init failed"; p->destroy(p); p = nullptr; return false; }
    aports = static_cast<const clap_plugin_audio_ports_t*>(p->get_extension(p, CLAP_EXT_AUDIO_PORTS));
    nports = static_cast<const clap_plugin_note_ports_t*>(p->get_extension(p, CLAP_EXT_NOTE_PORTS));
    params_ = static_cast<const clap_plugin_params_t*>(p->get_extension(p, CLAP_EXT_PARAMS));
    state_ = static_cast<const clap_plugin_state_t*>(p->get_extension(p, CLAP_EXT_STATE));
    gui_ = static_cast<const clap_plugin_gui_t*>(p->get_extension(p, CLAP_EXT_GUI));
    if (aports) {
      inPortCount = (int)aports->count(p, true);
      outPortCount = (int)aports->count(p, false);
      for (int i = 0; i < inPortCount; i++) { clap_audio_port_info_t info{}; aports->get(p, i, true, &info); inCh.push_back(info.channel_count); if (mainIn < 0 && (info.flags & CLAP_AUDIO_PORT_IS_MAIN)) mainIn = i; }
      for (int i = 0; i < outPortCount; i++) { clap_audio_port_info_t info{}; aports->get(p, i, false, &info); outCh.push_back(info.channel_count); if (mainOut < 0 && (info.flags & CLAP_AUDIO_PORT_IS_MAIN)) mainOut = i; }
      if (mainIn < 0 && inPortCount > 0) mainIn = 0;
      if (mainOut < 0 && outPortCount > 0) mainOut = 0;
    }
    numIn = mainIn >= 0 ? (int)inCh[mainIn] : 0;
    // Every output port is exposed (main port first), one after another, up to the engine's 64 channels.
    numOut = 0;
    outOff.assign(outPortCount, -1);
    std::vector<int> order;
    if (mainOut >= 0) order.push_back(mainOut);
    for (int i = 0; i < outPortCount; i++) if (i != mainOut) order.push_back(i);
    for (int i : order) if (numOut + (int)outCh[i] <= 64) { outOff[i] = numOut; numOut += (int)outCh[i]; outBusEnds.push_back(numOut); }
    autoOut = outBusEnds.empty() ? 0 : outBusEnds[0];  // CLAP has no default-on flag: only the main port is shown until the user asks for more
    if (nports && nports->count(p, false) > 0) producesMidi = true;
    if (nports && nports->count(p, true) > 0) {
      acceptsMidi = true;
      clap_note_port_info_t ni{};
      if (nports->get(p, 0, true, &ni)) {
        useClapDialect = (ni.supported_dialects & CLAP_NOTE_DIALECT_CLAP) != 0;
        midiDialect = (ni.supported_dialects & CLAP_NOTE_DIALECT_MIDI) != 0;
      }
    }
    inEvents = {this, &ClapPlugin::evSize, &ClapPlugin::evGet};
    outEvents = {this, &ClapPlugin::evPush};
    inBufs.resize(inPortCount); outBufs.resize(outPortCount);
    inPtrs.resize(inPortCount); outPtrs.resize(outPortCount);
    return true;
  }

  bool prepare(double sampleRate, int block) override {
    if (active) {
      if (started && p->stop_processing) p->stop_processing(p);
      started = false;
      p->deactivate(p);
      active = false;
    }
    sr = sampleRate; maxBlock = block;
    silence.assign(8, std::vector<float>(block, 0.f));
    int extra = 0;
    for (int i = 0; i < inPortCount; i++) if (i != mainIn) extra += (int)inCh[i];
    silence.assign(std::max(extra, 1), std::vector<float>(block, 0.f));
    int ex2 = 0;
    for (int i = 0; i < outPortCount; i++) if (i != mainOut) ex2 += (int)outCh[i];
    sink.assign(std::max(ex2, 1), std::vector<float>(block, 0.f));
    if (!p->activate(p, sr, 1, (uint32_t)block)) return false;
    active = true;
    return true;
  }

  std::vector<ParamInfo> params() override {
    std::vector<ParamInfo> out;
    if (!params_) return out;
    uint32_t n = params_->count(p);
    for (uint32_t i = 0; i < n; i++) {
      clap_param_info_t pi{};
      if (!params_->get_info(p, i, &pi)) continue;
      if (pi.flags & (CLAP_PARAM_IS_HIDDEN | CLAP_PARAM_IS_READONLY)) continue;
      ParamInfo r;
      r.id = std::to_string(pi.id);
      r.name = pi.name;
      if (pi.module[0]) r.name = std::string(pi.module) + " / " + pi.name;
      double v = pi.default_value;
      params_->get_value(p, pi.id, &v);
      double span = pi.max_value - pi.min_value;
      r.normalized = span > 0 ? (v - pi.min_value) / span : 0;
      char buf[256] = {0};
      if (params_->value_to_text(p, pi.id, v, buf, sizeof buf)) r.text = buf;
      r.stepped = (pi.flags & CLAP_PARAM_IS_STEPPED) != 0;
      out.push_back(r);
    }
    return out;
  }

  std::string setParam(const std::string& id, double norm) override {
    if (!params_) return {};
    uint32_t pid = (uint32_t)std::stoul(id);
    uint32_t n = params_->count(p);
    for (uint32_t i = 0; i < n; i++) {
      clap_param_info_t pi{};
      if (!params_->get_info(p, i, &pi) || pi.id != pid) continue;
      double v = pi.min_value + std::clamp(norm, 0.0, 1.0) * (pi.max_value - pi.min_value);
      { std::lock_guard<std::mutex> l(pmx); pending.push_back({pid, v}); }
      char buf[256] = {0};
      if (params_->value_to_text(p, pid, v, buf, sizeof buf)) return buf;
      return {};
    }
    return {};
  }

  std::string saveState() override {
    if (!state_) return {};
    std::vector<uint8_t> data;
    clap_ostream_t os{&data, [](const clap_ostream_t* s, const void* b, uint64_t sz) -> int64_t {
                        auto* v = static_cast<std::vector<uint8_t>*>(s->ctx);
                        v->insert(v->end(), (const uint8_t*)b, (const uint8_t*)b + sz);
                        return (int64_t)sz;
                      }};
    if (!state_->save(p, &os)) return {};
    return b64encode(data.data(), data.size());
  }

  bool loadState(const std::string& s) override {
    if (!state_ || s.empty()) return false;
    struct Src { std::vector<uint8_t> d; size_t pos = 0; } src{b64decode(s), 0};
    clap_istream_t is{&src, [](const clap_istream_t* st, void* b, uint64_t sz) -> int64_t {
                        auto* x = static_cast<Src*>(st->ctx);
                        size_t n = std::min<size_t>(sz, x->d.size() - x->pos);
                        std::memcpy(b, x->d.data() + x->pos, n);
                        x->pos += n;
                        return (int64_t)n;
                      }};
    return state_->load(p, &is);
  }

#ifdef _WIN32
  bool hasGui() override { return gui_ && gui_->is_api_supported(p, CLAP_WINDOW_API_WIN32, false); }

  bool guiOpen(HWND parent, int& w, int& h, bool& resizable) override {
    if (!hasGui()) return false;
    if (!guiCreated) {
      if (!gui_->create(p, CLAP_WINDOW_API_WIN32, false)) return false;
      guiCreated = true;
    }
    UINT dpi = GetDpiForWindow(parent);
    if (gui_->set_scale) { float f = scaleFor(dpi); if (!selfScale || std::fabs(f - 1.f) > 0.001f) gui_->set_scale(p, f); }
    uint32_t gw = 0, gh = 0;
    if (!gui_->get_size(p, &gw, &gh)) { gw = 640; gh = 480; }
    w = (int)gw; h = (int)gh;
    resizable = gui_->can_resize && gui_->can_resize(p);
    clap_window_t win{};
    win.api = CLAP_WINDOW_API_WIN32;
    win.win32 = parent;
    if (!gui_->set_parent(p, &win)) return false;
    gui_->show(p);
    return true;
  }
  void guiSize(int w, int h) override {
    if (guiCreated && gui_->set_size) gui_->set_size(p, (uint32_t)w, (uint32_t)h);
  }
  bool guiDpi(UINT dpi, int& w, int& h) override {
    if (!guiCreated) return false;
    if (gui_->set_scale) gui_->set_scale(p, scaleFor(dpi));
    uint32_t gw = 0, gh = 0;
    if (!gui_->get_size(p, &gw, &gh)) return false;
    w = (int)gw; h = (int)gh;
    return true;
  }
  void guiClose() override {
    if (!guiCreated) return;
    gui_->hide(p);
    gui_->destroy(p);
    guiCreated = false;
  }

#elif defined(__linux__)
  // The window is an X11 window made by the host; the plugin attaches to it by its window id.
  bool hasGui() override { return gui_ && gui_->is_api_supported(p, CLAP_WINDOW_API_X11, false); }

  bool guiOpen(HWND parent, int& w, int& h, bool& resizable) override {
    if (!hasGui()) return false;
    if (!guiCreated) {
      if (!gui_->create(p, CLAP_WINDOW_API_X11, false)) return false;
      guiCreated = true;
    }
    uint32_t gw = 0, gh = 0;
    if (!gui_->get_size(p, &gw, &gh)) { gw = 640; gh = 480; }
    w = (int)gw; h = (int)gh;
    resizable = gui_->can_resize && gui_->can_resize(p);
    clap_window_t win{};
    win.api = CLAP_WINDOW_API_X11;
    win.x11 = (clap_xwnd)(uintptr_t)parent;
    if (!gui_->set_parent(p, &win)) return false;
    gui_->show(p);
    return true;
  }
  void guiSize(int w, int h) override {
    if (guiCreated && gui_->set_size) gui_->set_size(p, (uint32_t)w, (uint32_t)h);
  }
  bool guiDpi(UINT, int&, int&) override { return false; }
  void guiClose() override {
    if (!guiCreated) return;
    gui_->hide(p);
    gui_->destroy(p);
    guiCreated = false;
  }
#else
  // Plugin windows are not available on this platform yet.
  bool hasGui() override { return false; }
  bool guiOpen(HWND, int&, int&, bool&) override { return false; }
  void guiSize(int, int) override {}
  bool guiDpi(UINT, int&, int&) override { return false; }
  void guiClose() override {}
#endif

  void process(float** in, float** out, int frames, const MidiBuf& midi, MidiBuf& midiOut, const Transport& t) override {
    if (!active) { for (int c = 0; c < numOut; c++) std::memset(out[c], 0, sizeof(float) * frames); return; }
    if (!started) { if (p->start_processing) p->start_processing(p); started = true; }
    evCount = 0;
    auto add = [&](const EvStore& e) { if (evCount < events.size()) events[evCount++] = e; };
    {
      std::unique_lock<std::mutex> l(pmx, std::try_to_lock);
      if (l.owns_lock()) { local.swap(pending); pending.clear(); }
    }
    for (auto& pr : local) {
      EvStore e{};
      e.pv.header = {sizeof(clap_event_param_value_t), 0, CLAP_CORE_EVENT_SPACE_ID, CLAP_EVENT_PARAM_VALUE, 0};
      e.pv.param_id = pr.first; e.pv.cookie = nullptr; e.pv.note_id = -1; e.pv.port_index = -1; e.pv.channel = -1; e.pv.key = -1; e.pv.value = pr.second;
      add(e);
    }
    local.clear();
    for (int i = 0; i < midi.n; i++) {
      const MidiEv& m = midi.ev[i];
      uint8_t type = m.st & 0xF0, ch = m.st & 0x0F;
      EvStore e{};
      if (useClapDialect && (type == 0x90 || type == 0x80)) {
        bool on = type == 0x90 && m.d2 > 0;
        e.note.header = {sizeof(clap_event_note_t), m.frame, CLAP_CORE_EVENT_SPACE_ID, (uint16_t)(on ? CLAP_EVENT_NOTE_ON : CLAP_EVENT_NOTE_OFF), 0};
        e.note.note_id = -1; e.note.port_index = 0; e.note.channel = ch; e.note.key = m.d1; e.note.velocity = on ? m.d2 / 127.0 : 0.0;
        add(e);
      } else if (midiDialect || !useClapDialect) {
        e.midi.header = {sizeof(clap_event_midi_t), m.frame, CLAP_CORE_EVENT_SPACE_ID, CLAP_EVENT_MIDI, 0};
        e.midi.port_index = 0; e.midi.data[0] = m.st; e.midi.data[1] = m.d1; e.midi.data[2] = m.d2;
        add(e);
      }
    }
    // events must be in time order
    std::stable_sort(events.begin(), events.begin() + evCount, [](const EvStore& a, const EvStore& b) { return a.h.time < b.h.time; });

    transport = {};
    transport.header = {sizeof(clap_event_transport_t), 0, CLAP_CORE_EVENT_SPACE_ID, CLAP_EVENT_TRANSPORT, 0};
    transport.flags = CLAP_TRANSPORT_HAS_TEMPO | CLAP_TRANSPORT_HAS_BEATS_TIMELINE | CLAP_TRANSPORT_HAS_SECONDS_TIMELINE | CLAP_TRANSPORT_HAS_TIME_SIGNATURE | CLAP_TRANSPORT_IS_PLAYING;
    double secs = t.samples / t.sampleRate;
    transport.tempo = t.bpm;
    transport.song_pos_seconds = (clap_sectime)(secs * CLAP_SECTIME_FACTOR);
    transport.song_pos_beats = (clap_beattime)(secs * t.bpm / 60.0 * CLAP_BEATTIME_FACTOR);
    transport.tsig_num = 4; transport.tsig_denom = 4;

    size_t si = 0, ki = 0;
    for (int i = 0; i < inPortCount; i++) {
      inPtrs[i].assign(inCh[i], nullptr);
      for (uint32_t c = 0; c < inCh[i]; c++) inPtrs[i][c] = i == mainIn ? in[c] : silence[si++ % silence.size()].data();
      inBufs[i] = {inPtrs[i].data(), nullptr, inCh[i], 0, 0};
    }
    for (int i = 0; i < outPortCount; i++) {
      outPtrs[i].assign(outCh[i], nullptr);
      for (uint32_t c = 0; c < outCh[i]; c++) outPtrs[i][c] = outOff[i] >= 0 ? out[outOff[i] + c] : sink[ki++ % sink.size()].data();
      outBufs[i] = {outPtrs[i].data(), nullptr, outCh[i], 0, 0};
    }
    clap_process_t pr{};
    pr.steady_time = t.samples;
    pr.frames_count = (uint32_t)frames;
    pr.transport = &transport;
    pr.audio_inputs = inBufs.data();
    pr.audio_outputs = outBufs.data();
    pr.audio_inputs_count = (uint32_t)inPortCount;
    pr.audio_outputs_count = (uint32_t)outPortCount;
    pr.in_events = &inEvents;
    pr.out_events = &outEvents;
    midiOutCur = producesMidi ? &midiOut : nullptr;
    clap_process_status st = p->process(p, &pr);
    midiOutCur = nullptr;
    if (st == CLAP_PROCESS_ERROR) for (int c = 0; c < numOut; c++) std::memset(out[c], 0, sizeof(float) * frames);
  }
};

ClapPlugin* self(const clap_host_t* h) { return static_cast<ClapPlugin*>(h->host_data); }

}  // namespace

std::unique_ptr<Plugin> loadClap(const std::string& path, const std::string& uid, std::string& err) {
  auto pl = std::make_unique<ClapPlugin>();
  if (!pl->init(path, uid, err)) return nullptr;
  return pl;
}

std::vector<PluginDesc> scanClapFile(const std::string& path, std::string& err) {
  std::vector<PluginDesc> out;
  Module m;
  if (!m.open(path, err)) return out;
  uint32_t n = m.factory->get_plugin_count(m.factory);
  for (uint32_t i = 0; i < n; i++) {
    auto* d = m.factory->get_plugin_descriptor(m.factory, i);
    if (!d || !d->id) continue;
    PluginDesc pd;
    pd.format = "clap"; pd.path = path; pd.uid = d->id; pd.name = d->name ? d->name : d->id; pd.vendor = d->vendor ? d->vendor : "";
    pd.kind = hasFeature(d, CLAP_PLUGIN_FEATURE_INSTRUMENT) ? "Instrument" : "Effect";
    if (d->features) for (const char* const* f = d->features; *f; ++f) pd.addCat(*f);
    out.push_back(pd);
  }
  return out;
}
