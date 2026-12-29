// Watches the audio and MIDI chain while Rigorous runs: writes glitches to the log, and opens a device again when it drops out and
// comes back. A USB interface can vanish for less than a second (a knocked cable) and return under the same name; the system then
// says nothing to a program that had it open, so looking at the list of device names now and then is not enough.
//
// Everything here runs on the main thread, called from Engine::drainEvents() about 30 times a second.
#include "engine.hpp"
#include "crash.hpp"
#include "devname.hpp"
#ifdef RIGOROUS_HAS_JACK
#include "jack_watch.hpp"
#endif
#ifdef __linux__
#include <alsa/asoundlib.h>
#endif

namespace {
constexpr uint64_t MS = 1000000ull;

#ifdef __linux__
// Hears about every MIDI port that appears or goes, from the ALSA sequencer's own announcements.
class SeqWatch {
 public:
  ~SeqWatch() { if (h_) snd_seq_close(h_); }
  bool open() {
    if (snd_seq_open(&h_, "default", SND_SEQ_OPEN_INPUT, SND_SEQ_NONBLOCK) < 0) { h_ = nullptr; return false; }
    snd_seq_set_client_name(h_, "Rigorous device watch");
    // of no particular type and not for export, so it is not offered as a MIDI device
    int port = snd_seq_create_simple_port(h_, "watch", SND_SEQ_PORT_CAP_WRITE | SND_SEQ_PORT_CAP_SUBS_WRITE | SND_SEQ_PORT_CAP_NO_EXPORT, SND_SEQ_PORT_TYPE_SPECIFIC);
    if (port < 0 || snd_seq_connect_from(h_, port, SND_SEQ_CLIENT_SYSTEM, SND_SEQ_PORT_SYSTEM_ANNOUNCE) < 0) { snd_seq_close(h_); h_ = nullptr; return false; }
    return true;
  }
  // Adds the addresses of ports that went away (as " 24:0", the way they end a port's name). True when anything changed.
  bool poll(std::vector<std::string>& gone) {
    bool changed = false;
    snd_seq_event_t* e = nullptr;
    while (h_) {
      int r = snd_seq_event_input(h_, &e);
      if (r == -ENOSPC) { changed = true; continue; }  // some announcements were lost: look at the lists
      if (r < 0 || !e) break;
      if (e->type == SND_SEQ_EVENT_PORT_EXIT) gone.push_back(" " + std::to_string(e->data.addr.client) + ":" + std::to_string(e->data.addr.port));
      if (e->type == SND_SEQ_EVENT_PORT_EXIT || e->type == SND_SEQ_EVENT_PORT_START || e->type == SND_SEQ_EVENT_CLIENT_EXIT) changed = true;
    }
    return changed;
  }
 private:
  snd_seq_t* h_ = nullptr;
};
SeqWatch g_seq;
#endif

bool endsWith(const std::string& s, const std::string& end) { return s.size() >= end.size() && s.compare(s.size() - end.size(), end.size(), end) == 0; }

std::string fixed(double v, int decimals = 1) { char b[48]; std::snprintf(b, sizeof b, "%.*f", decimals, v); return b; }
std::string blocks(uint32_t n) { return std::to_string(n) + (n == 1 ? " block" : " blocks"); }

// Is the device there now, and with how many channels?
bool audioPresent(const std::string& api, const std::string& name, int& outs, int& ins) {
  RtAudio r(RtAudio::getCompiledApiByName(api), [](RtAudioErrorType, const std::string&) {});  // "no server" is expected here
  std::vector<unsigned> ids = r.getDeviceIds();
  std::vector<std::string> names;
  for (unsigned id : ids) names.push_back(r.getDeviceInfo(id).name);
  int k = devnames::audioResolve(name, names);
  if (k < 0) return false;
  RtAudio::DeviceInfo di = r.getDeviceInfo(ids[(size_t)k]);
  outs = (int)std::min(di.outputChannels, 32u); ins = (int)std::min(di.inputChannels, 32u);
  return outs > 0;
}
}  // namespace

void Engine::watch(std::vector<json>& ev) {
  if (busy_) return;
  uint64_t now = wallNs();
  watchMidi(now, ev);
  reportGlitches(now, ev);
  watchAudio(now, ev);
}

// ---------- audio ----------
void Engine::watchAudio(uint64_t now, std::vector<json>& ev) {
  if (waiting_) { if (now >= nextTry_) tryReopen(now, ev); return; }
  if (!running_ || !rt_) return;
  uint64_t since = now - watchAt_;
  watchAt_ = now;
  if (deviceGone_) return audioLost("the driver reported that the device was disconnected", ev);
  if (!rt_->isStreamRunning()) return audioLost("the driver stopped the stream", ev);

  // no more blocks are being asked for (the time is added up in small steps, so a busy main thread or a sleeping computer does not count)
  uint32_t b = blocks_.load();
  if (b != seenBlocks_) { seenBlocks_ = b; stallNs_ = 0; stuckLogged_ = false; }
  else stallNs_ += std::min<uint64_t>(since, 100 * MS);
  uint64_t limit = std::max<uint64_t>(1500 * MS, (uint64_t)(20e9 * block_ / std::max(1u, sr_)));
  if (stallNs_ > limit) {
    if (!inBlock_) return audioLost("the driver stopped asking for audio", ev);
    if (!stuckLogged_) {  // a plugin is holding the audio thread: opening the device again would only wait for it too
      stuckLogged_ = true;
      Plugin* p = plugin(crash::g_audioNode.load());
      LOGF("warning: audio is held up inside %s", p ? p->name.c_str() : "a plugin");
    }
  }
  // some drivers fail without waiting when their device goes, and then ask for audio far faster than it can be played
  if (now - paceAt_ >= 500 * MS) {
    uint64_t f = frames_.load();
    double made = (double)(f - paceFrames_), due = (now - paceAt_) / 1e9 * sr_;
    paceAt_ = now; paceFrames_ = f;
    if (made > 4 * due && made - due > sr_) return audioLost("the driver is asking for audio without playing it", ev);
  }
#ifdef RIGOROUS_HAS_JACK
  if (apiName_ == "jack" && now - portsAt_ >= 100 * MS) {
    portsAt_ = now;
    std::string port;
    if (jackwatch::portLost(port)) return audioLost("the JACK port \"" + port + "\" went away", ev);
  }
#endif
}

void Engine::audioLost(const std::string& why, std::vector<json>& ev) {
  bool again = autoReconnect_;
  wantOut_ = outCh_; wantIn_ = inCh_;
  audioCfg_["device"] = deviceName_;
  audioCfg_["api"] = apiName_;
  LOGF("warning: audio lost on %s: %s%s", deviceName_.c_str(), why.c_str(), again ? "; waiting for it to come back" : "");
  closeAudio(true);
  waiting_ = again;
  lostAt_ = wallNs(); nextTry_ = lostAt_ + 250 * MS; seenAt_ = 0; lastTryErr_.clear();
  ev.push_back({{"event", "audio.lost"}, {"params", {{"device", deviceName_}, {"reason", why}, {"reconnecting", again}}}});
}

void Engine::tryReopen(uint64_t now, std::vector<json>& ev) {
  if (!autoReconnect_) { waiting_ = false; ev.push_back({{"event", "audio.lost"}, {"params", {{"device", deviceName_}, {"reason", ""}, {"reconnecting", false}}}}); return; }
  // looking for the device costs a little (more with ASIO, which loads each driver), so look less often once it has been away a while
  uint64_t step = apiName_ == "asio" ? 3000 * MS : now - lostAt_ > 30000 * MS ? 2000 * MS : 500 * MS;
  int outs = 0, ins = 0;
  busy_ = true;
  bool there = audioPresent(apiName_, deviceName_, outs, ins);
  busy_ = false;
  now = wallNs();
  nextTry_ = now + step;
  if (!there) { seenAt_ = 0; return; }
  // give the system a moment to finish setting the device up; its inputs can appear after its outputs
  if (!seenAt_) { seenAt_ = now; nextTry_ = now + 500 * MS; return; }
  if ((outs < wantOut_ || ins < wantIn_) && now - seenAt_ < 4000 * MS) return;
  std::string err;
  json cfg = audioCfg_;
  openAudio(cfg, true, err);
  if (!err.empty()) {
    if (err != lastTryErr_) LOGF("warning: could not reopen %s yet: %s", deviceName_.c_str(), err.c_str());
    lastTryErr_ = err; seenAt_ = 0; nextTry_ = wallNs() + 2000 * MS;
    return;
  }
  waiting_ = false;
  double sec = (wallNs() - lostAt_) / 1e9;
  LOGF("audio is back on %s after %.1f s", deviceName_.c_str(), sec);
  ev.push_back({{"event", "audio.back"}, {"params", {{"status", audioStatus()}, {"seconds", sec}}}});
}

// ---------- glitches ----------
void Engine::reportGlitches(uint64_t now, std::vector<json>& ev) {
  if (!prioLogged_ && running_ && rtPriority_ >= 0) {
    prioLogged_ = true;
    if (rtPriority_ > 0) LOGF("the audio thread has realtime priority %d", rtPriority_.load());
    else LOGF("warning: the audio thread does not have realtime priority, so other programs can interrupt it");
  }
  BlockReport r;
  bool any = false;
  while (reports_.pop(r)) {
    any = true;
    using B = BlockReport;
    if (r.what & B::Slow) sum_.slow++;
    if (r.what & B::Late) { sum_.late++; sum_.gapMs = std::max(sum_.gapMs, r.gapMs); }
    if (r.what & B::Driver) sum_.driver++;
    if (r.what & B::Clip) { sum_.clip++; sum_.peak = std::max(sum_.peak, r.peak); }
    if (r.what & B::Invalid) { sum_.invalid++; if (!sum_.badNode) sum_.badNode = r.badNode; }
    if (r.what & (B::Slow | B::Late | B::Driver)) { glitches_++; sum_.faults += r.faults; if (r.blockMs > sum_.worst.blockMs) sum_.worst = r; }
  }
  if (any && !sumAt_) sumAt_ = now;
  if (!sumAt_) return;
  // one line a second at first; one every ten seconds while it goes on, so the log stays readable
  uint64_t wait = sumLast_ && sumAt_ - sumLast_ < 2000 * MS ? 10000 * MS : 1000 * MS;
  if (now - sumAt_ < wait) return;
  auto name = [this](int id) { Plugin* p = plugin(id); return p ? p->name : std::string(); };
  double blockMs = 1000.0 * block_ / std::max(1u, sr_);
  std::string slowest = name(sum_.worst.slowNode), bad = name(sum_.badNode);
  if (sum_.slow || sum_.late || sum_.driver) {
    std::string s;
    auto add = [&](const std::string& t) { s += (s.empty() ? "" : "; ") + t; };
    if (sum_.slow) add(blocks(sum_.slow) + " took too long (worst " + fixed(sum_.worst.blockMs) + " ms of " + fixed(blockMs) + " ms" + (slowest.empty() ? "" : ", slowest plugin " + slowest + " " + fixed(sum_.worst.slowMs) + " ms") + ")");
    if (sum_.late) add(blocks(sum_.late) + " asked for late (longest gap " + fixed(sum_.gapMs) + " ms)");
    if (sum_.driver) add(std::to_string(sum_.driver) + (sum_.driver == 1 ? " dropout" : " dropouts") + " reported by the audio driver");
    if (sum_.faults) add("waited for memory to be read from disk " + std::to_string(sum_.faults) + (sum_.faults == 1 ? " time" : " times"));
    LOGF("warning: audio glitch: %s", s.c_str());
  }
  double db = sum_.peak > 0 ? 20 * std::log10(sum_.peak) : 0;
  if (sum_.clip) LOGF("warning: clipping: the output was over full scale in %s, by up to %.1f dB", blocks(sum_.clip).c_str(), db);
  if (sum_.invalid) LOGF("warning: invalid audio (not a number) in %s%s%s; it was muted", blocks(sum_.invalid).c_str(), bad.empty() ? "" : " from ", bad.c_str());
  ev.push_back({{"event", "audio.glitch"}, {"params", {{"slow", sum_.slow}, {"late", sum_.late}, {"driver", sum_.driver}, {"clip", sum_.clip}, {"invalid", sum_.invalid},
    {"faults", sum_.faults}, {"worstMs", sum_.worst.blockMs}, {"blockMs", blockMs}, {"gapMs", sum_.gapMs}, {"clipDb", db}, {"slowest", slowest}, {"bad", bad}, {"total", glitches_}}}});
  sum_ = {}; sumAt_ = 0; sumLast_ = now;
}

// ---------- MIDI ----------
void Engine::watchMidi(uint64_t now, std::vector<json>& ev) {
  if (midiOff_) return;
  bool look = !midiListed_;
  std::vector<std::string> gone;
  try {
    if (!listIn_) {
      listIn_ = std::make_unique<RtMidiIn>(RtMidi::UNSPECIFIED, "Rigorous");
      listOut_ = std::make_unique<RtMidiOut>(RtMidi::UNSPECIFIED, "Rigorous");
#ifdef __linux__
      g_seq.open();
#endif
    }
#ifdef __linux__
    look |= g_seq.poll(gone);
    look |= now - midiAt_ >= 5000 * MS;  // the announcements say when to look; this is only a safety net
#else
    look |= now - midiAt_ >= 500 * MS;
#endif
    if (!look) return;
    midiAt_ = now;
    std::vector<std::string> rawIn = midiPortNames(*listIn_), rawOut = midiPortNames(*listOut_);
    std::vector<std::string> canIn = devnames::midiCanonicalList(rawIn), canOut = devnames::midiCanonicalList(rawOut);
    auto isGone = [&](const std::string& name, const std::string& raw, const std::vector<std::string>& raws, const std::vector<std::string>& canon) {
#ifdef __linux__
      (void)name; (void)canon;
      for (auto& g : gone) if (endsWith(raw, g)) return true;
      return std::find(raws.begin(), raws.end(), raw) == raws.end();
#else
      (void)raw;  // Windows numbers its ports by position, so the raw name changes when another device comes or goes
      return devnames::midiResolve(name, raws, canon) < 0;
#endif
    };
    json lost = json::array(), back = json::array();
    auto check = [&](auto& devs, auto port, const std::vector<std::string>& raws, const std::vector<std::string>& canon, auto drop) {
      for (auto& d : devs) if ((*d).*port && isGone(d->name, d->raw, raws, canon)) {
        LOGF("warning: MIDI device lost: %s", d->name.c_str());
        drop(*d);
        lost.push_back(d->name);
      }
      if (!autoReconnect_) return;
      for (auto& d : devs) if (!((*d).*port) && openMidi(*d, raws)) back.push_back(d->name);
    };
    check(midiDevs_, &MidiDev::in, rawIn, canIn, [&](MidiDev& d) {
      d.in.reset();
      auto n = nodes_.find(d.nodeId);
      if (n != nodes_.end()) n->second->release = true;  // its keys are not held any more
    });
    check(midiOutDevs_, &MidiOutDev::out, rawOut, canOut, [&](MidiOutDev& d) { std::lock_guard<std::mutex> l(d.mx); d.out.reset(); });
    bool changed = midiListed_ && (canIn != listedIn_ || canOut != listedOut_);
    midiListed_ = true; listedIn_ = canIn; listedOut_ = canOut;
    if (changed || !lost.empty() || !back.empty()) ev.push_back({{"event", "midi.devices"}, {"params", {{"inputs", canIn}, {"outputs", canOut}, {"lost", lost}, {"back", back}}}});
  } catch (std::exception& e) {
    LOGF("MIDI devices cannot be watched on this system: %s", e.what());
    midiOff_ = true;
  }
}
