// VST3 hosting: scanning, loading, processing, parameters, state and the Win32 GUI.
#include "plugin.hpp"
#include "public.sdk/source/vst/hosting/module.h"
#include "public.sdk/source/vst/hosting/hostclasses.h"
#include "public.sdk/source/vst/hosting/eventlist.h"
#include "public.sdk/source/vst/hosting/parameterchanges.h"
#include "public.sdk/source/common/memorystream.h"
#include "pluginterfaces/vst/ivstcomponent.h"
#include "pluginterfaces/vst/ivstaudioprocessor.h"
#include "pluginterfaces/vst/ivsteditcontroller.h"
#include "pluginterfaces/vst/ivstmidicontrollers.h"
#include "pluginterfaces/vst/ivstevents.h"
#include "pluginterfaces/vst/ivstprocesscontext.h"
#include "pluginterfaces/vst/ivstmessage.h"
#include "pluginterfaces/gui/iplugview.h"
#include "pluginterfaces/gui/iplugviewcontentscalesupport.h"
#include "pluginterfaces/base/ipluginbase.h"
#include <cmath>
#include <cstring>
#ifdef __linux__
#include "runloop.hpp"
#endif

using namespace Steinberg;
using namespace Steinberg::Vst;

namespace {

HostApplication& hostApp() {
  static HostApplication h;
  return h;
}
FUnknown* hostContext() { return static_cast<IHostApplication*>(&hostApp()); }

// VST3 strings are UTF-16.
std::string toUtf8(const TChar* s) {
  std::string out;
  for (size_t i = 0; s[i]; i++) {
    uint32_t c = (uint16_t)s[i];
    if (c >= 0xD800 && c < 0xDC00 && s[i + 1] >= 0xDC00 && s[i + 1] < 0xE000) { c = 0x10000 + ((c - 0xD800) << 10) + ((uint16_t)s[i + 1] - 0xDC00); i++; }
    if (c < 0x80) out += (char)c;
    else if (c < 0x800) { out += (char)(0xC0 | (c >> 6)); out += (char)(0x80 | (c & 0x3F)); }
    else if (c < 0x10000) { out += (char)(0xE0 | (c >> 12)); out += (char)(0x80 | ((c >> 6) & 0x3F)); out += (char)(0x80 | (c & 0x3F)); }
    else { out += (char)(0xF0 | (c >> 18)); out += (char)(0x80 | ((c >> 12) & 0x3F)); out += (char)(0x80 | ((c >> 6) & 0x3F)); out += (char)(0x80 | (c & 0x3F)); }
  }
  return out;
}

class Vst3Plugin;

// Receives edits made in the plugin's own window and passes them on to the audio processor.
class Handler : public IComponentHandler {
 public:
  Vst3Plugin* owner = nullptr;
  tresult PLUGIN_API beginEdit(ParamID) override { return kResultOk; }
  tresult PLUGIN_API performEdit(ParamID id, ParamValue value) override;
  tresult PLUGIN_API endEdit(ParamID) override { return kResultOk; }
  tresult PLUGIN_API restartComponent(int32 flags) override;
  tresult PLUGIN_API queryInterface(const TUID iid, void** obj) override {
    if (FUnknownPrivate::iidEqual(iid, IComponentHandler::iid) || FUnknownPrivate::iidEqual(iid, FUnknown::iid)) { *obj = this; return kResultOk; }
    *obj = nullptr;
    return kNoInterface;
  }
  uint32 PLUGIN_API addRef() override { return 1; }
  uint32 PLUGIN_API release() override { return 1; }
};

// The window's frame. On Linux it is also the run loop: a plugin window has no event loop of its own there, so the plugin asks
// the host (through the frame) to watch file descriptors and run timers for it.
class Frame : public IPlugFrame
#ifdef __linux__
    , public Linux::IRunLoop
#endif
{
 public:
  Vst3Plugin* owner = nullptr;
  tresult PLUGIN_API resizeView(IPlugView* view, ViewRect* r) override;
  tresult PLUGIN_API queryInterface(const TUID iid, void** obj) override {
    if (FUnknownPrivate::iidEqual(iid, IPlugFrame::iid) || FUnknownPrivate::iidEqual(iid, FUnknown::iid)) { *obj = static_cast<IPlugFrame*>(this); return kResultOk; }
#ifdef __linux__
    if (FUnknownPrivate::iidEqual(iid, Linux::IRunLoop::iid)) { *obj = static_cast<Linux::IRunLoop*>(this); return kResultOk; }
#endif
    *obj = nullptr;
    return kNoInterface;
  }
#ifdef __linux__
  tresult PLUGIN_API registerEventHandler(Linux::IEventHandler* h, Linux::FileDescriptor fd) override {
    if (!h) return kInvalidArgument;
    runloop::addFd(this, h, fd, POLLIN, [h](int f, int) { h->onFDIsSet(f); });
    return kResultTrue;
  }
  tresult PLUGIN_API unregisterEventHandler(Linux::IEventHandler* h) override { runloop::removeFdsOf(h); return kResultTrue; }
  tresult PLUGIN_API registerTimer(Linux::ITimerHandler* h, Linux::TimerInterval ms) override {
    if (!h) return kInvalidArgument;
    LOGF("vst3 registerTimer %d ms", (int)ms);
    runloop::addTimer(this, h, (int)ms, [h](int) { h->onTimer(); });
    return kResultTrue;
  }
  tresult PLUGIN_API unregisterTimer(Linux::ITimerHandler* h) override { runloop::removeTimersOf(h); return kResultTrue; }
  void dropAll() { runloop::removeGroup(this); }
#endif
  uint32 PLUGIN_API addRef() override { return 1; }
  uint32 PLUGIN_API release() override { return 1; }
};

class Vst3Plugin : public Plugin {
 public:
  VST3::Hosting::Module::Ptr module;
  IPtr<IComponent> comp;
  IPtr<IEditController> ctrl;
  IPtr<IAudioProcessor> proc;
  IPtr<IPlugView> view;
  FUnknownPtr<IConnectionPoint> compCP, ctrlCP;
  bool ctrlIsComp = false, active = false, processing = false;
  int inBuses = 0, outBuses = 0;
  std::vector<int> outBusCh;  // channels passed on each output bus (0 = bus left off); they follow each other in the engine's output array
  double sr = 48000; int maxBlock = 512;
  Handler handler;
  Frame frame;
  std::mutex pmx;
  std::vector<std::pair<ParamID, ParamValue>> pending, local;
  std::array<std::array<int32, 130>, 16> ccMap{};  // [channel][controller] -> parameter id, or -1
  ParameterChanges inChanges{4096}, outChanges{256};
  EventList inEvents{1024}, outEvents{256};
  std::vector<AudioBusBuffers> inBus, outBus;
  ProcessContext ctx{};

  ~Vst3Plugin() override {
    if (view) guiClose();
    if (proc && processing) proc->setProcessing(false);
    if (comp && active) comp->setActive(false);
    if (compCP && ctrlCP) { compCP->disconnect(ctrlCP); ctrlCP->disconnect(compCP); }
    if (ctrl) { ctrl->setComponentHandler(nullptr); if (!ctrlIsComp) ctrl->terminate(); }
    if (comp) comp->terminate();
    ctrlCP = nullptr; compCP = nullptr; view = nullptr; proc = nullptr; ctrl = nullptr; comp = nullptr;
    module.reset();
  }

  bool init(const std::string& path, const std::string& uid, std::string& err) {
    std::string e;
    module = VST3::Hosting::Module::create(path, e);
    if (!module) { err = "cannot load module: " + e; return false; }
    auto factory = module->getFactory();
    VST3::UID cid;
    bool found = false;
    for (auto& ci : factory.classInfos())
      if (ci.category() == kVstAudioEffectClass && ci.ID().toString() == uid) { cid = ci.ID(); name = ci.name(); vendor = ci.vendor(); found = true; break; }
    if (!found) { err = "class not found in this file"; return false; }
    comp = factory.createInstance<IComponent>(cid);
    if (!comp) { err = "cannot create the component"; return false; }
    if (comp->initialize(hostContext()) != kResultOk) { err = "component initialize failed"; return false; }
    proc = FUnknownPtr<IAudioProcessor>(comp);
    if (!proc) { err = "no audio processor interface"; return false; }
    if (proc->canProcessSampleSize(kSample32) != kResultTrue) { err = "plugin cannot process 32-bit audio"; return false; }
    if (comp->queryInterface(IEditController::iid, (void**)&ctrl) == kResultOk && ctrl) {
      ctrlIsComp = true;
    } else {
      TUID cc;
      if (comp->getControllerClassId(cc) == kResultOk) {
        ctrl = factory.createInstance<IEditController>(VST3::UID::fromTUID(cc));
        if (ctrl && ctrl->initialize(hostContext()) != kResultOk) ctrl = nullptr;
      }
    }
    if (ctrl) {
      handler.owner = this;
      frame.owner = this;
      ctrl->setComponentHandler(&handler);
      compCP = FUnknownPtr<IConnectionPoint>(comp);
      ctrlCP = FUnknownPtr<IConnectionPoint>(ctrl);
      if (compCP && ctrlCP && !ctrlIsComp) { compCP->connect(ctrlCP); ctrlCP->connect(compCP); }
      // controller starts from the component's state
      MemoryStream ms;
      if (comp->getState(&ms) == kResultOk) { ms.seek(0, IBStream::kIBSeekSet, nullptr); ctrl->setComponentState(&ms); }
      for (auto& row : ccMap) row.fill(-1);
      FUnknownPtr<IMidiMapping> mm(ctrl);
      if (mm) for (int c = 0; c < 16; c++) for (int k = 0; k < 130; k++) { ParamID pid; if (mm->getMidiControllerAssignment(0, (int16)c, (int16)k, pid) == kResultOk) ccMap[c][k] = (int32)pid; }
    }
    inBuses = comp->getBusCount(kAudio, kInput);
    outBuses = comp->getBusCount(kAudio, kOutput);
    for (int i = 0; i < inBuses; i++) {
      BusInfo bi{}; comp->getBusInfo(kAudio, kInput, i, bi);
      comp->activateBus(kAudio, kInput, i, i == 0);
      if (i == 0) numIn = bi.channelCount;
    }
    // Every output bus is switched on (a router or multi-out instrument has up to 16 stereo buses), up to the engine's 64 channels.
    numOut = 0;
    for (int i = 0; i < outBuses; i++) {
      BusInfo bi{}; comp->getBusInfo(kAudio, kOutput, i, bi);
      bool use = i == 0 || numOut + bi.channelCount <= 64;
      comp->activateBus(kAudio, kOutput, i, use);
      outBusCh.push_back(use ? bi.channelCount : 0);
      if (use) { numOut += bi.channelCount; outBusEnds.push_back(numOut); if (i == 0 || (bi.flags & BusInfo::kDefaultActive)) autoOut = numOut; }
    }
    if (comp->getBusCount(kEvent, kInput) > 0) { comp->activateBus(kEvent, kInput, 0, true); acceptsMidi = true; }
    if (comp->getBusCount(kEvent, kOutput) > 0) { comp->activateBus(kEvent, kOutput, 0, true); producesMidi = true; }
    inBus.assign(std::max(inBuses, 1), AudioBusBuffers{});
    outBus.assign(std::max(outBuses, 1), AudioBusBuffers{});
    return true;
  }

  bool prepare(double sampleRate, int block) override {
    if (processing) { proc->setProcessing(false); processing = false; }
    if (active) { comp->setActive(false); active = false; }
    sr = sampleRate; maxBlock = block;
    ProcessSetup ps{kRealtime, kSample32, block, sampleRate};
    if (proc->setupProcessing(ps) != kResultOk) return false;
    if (comp->setActive(true) != kResultOk) return false;
    active = true;
    proc->setProcessing(true);
    processing = true;
    return true;
  }

  void queueParam(ParamID id, ParamValue v) {
    std::lock_guard<std::mutex> l(pmx);
    pending.push_back({id, v});
  }

  std::vector<ParamInfo> params() override {
    std::vector<ParamInfo> out;
    if (!ctrl) return out;
    int32 n = ctrl->getParameterCount();
    for (int32 i = 0; i < n; i++) {
      Vst::ParameterInfo pi{};
      if (ctrl->getParameterInfo(i, pi) != kResultOk) continue;
      if (!(pi.flags & Vst::ParameterInfo::kCanAutomate) || (pi.flags & (Vst::ParameterInfo::kIsReadOnly | Vst::ParameterInfo::kIsHidden))) continue;
      ParamInfo r;
      r.id = std::to_string(pi.id);
      r.name = toUtf8(pi.title);
      r.units = toUtf8(pi.units);
      r.normalized = ctrl->getParamNormalized(pi.id);
      String128 s{};
      if (ctrl->getParamStringByValue(pi.id, r.normalized, s) == kResultOk) r.text = toUtf8(s);
      r.stepped = pi.stepCount > 0;
      r.steps = pi.stepCount;
      r.program = (pi.flags & Vst::ParameterInfo::kIsProgramChange) != 0;
      out.push_back(r);
    }
    return out;
  }

  std::string setParam(const std::string& id, double norm) override {
    if (!ctrl) return {};
    ParamID pid = (ParamID)std::stoul(id);
    norm = std::clamp(norm, 0.0, 1.0);
    ctrl->setParamNormalized(pid, norm);
    queueParam(pid, norm);
    String128 s{};
    if (ctrl->getParamStringByValue(pid, norm, s) == kResultOk) return toUtf8(s);
    return {};
  }

  std::string paramText(const std::string& id, double norm) override {
    if (!ctrl) return {};
    String128 s{};
    if (ctrl->getParamStringByValue((ParamID)std::stoul(id), norm, s) == kResultOk) return toUtf8(s);
    return {};
  }

  std::string saveState() override {
    json j;
    MemoryStream c;
    if (comp->getState(&c) == kResultOk) j["c"] = b64encode((const uint8_t*)c.getData(), (size_t)c.getSize());
    if (ctrl && !ctrlIsComp) {
      MemoryStream e;
      if (ctrl->getState(&e) == kResultOk && e.getSize() > 0) j["e"] = b64encode((const uint8_t*)e.getData(), (size_t)e.getSize());
    }
    return j.dump();
  }

  bool loadState(const std::string& s) override {
    json j = json::parse(s, nullptr, false);
    if (!j.is_object() || !j.contains("c")) return false;
    auto c = b64decode(j["c"].get<std::string>());
    MemoryStream cs(c.data(), (TSize)c.size());
    bool ok = comp->setState(&cs) == kResultOk;
    if (ctrl) { cs.seek(0, IBStream::kIBSeekSet, nullptr); ctrl->setComponentState(&cs); }
    if (ctrl && !ctrlIsComp && j.contains("e")) {
      auto e = b64decode(j["e"].get<std::string>());
      MemoryStream es(e.data(), (TSize)e.size());
      ctrl->setState(&es);
    }
    return ok;
  }

#ifdef _WIN32
  bool hasGui() override {
    if (!ctrl) return false;
    if (view) return true;
    IPtr<IPlugView> v = owned(ctrl->createView(ViewType::kEditor));
    return v && v->isPlatformTypeSupported(kPlatformTypeHWND) == kResultTrue;
  }

  bool guiOpen(HWND parent, int& w, int& h, bool& resizable) override {
    if (!ctrl) return false;
    if (!view) view = owned(ctrl->createView(ViewType::kEditor));
    if (!view || view->isPlatformTypeSupported(kPlatformTypeHWND) != kResultTrue) return false;
    view->setFrame(&frame);
    // VST3 order: tell the plugin the display scale, then ask how big it wants to be, then attach.
    // A few plugins (Soundtoys) already scale themselves to the screen and would scale twice, so the caller can skip the scale call.
    FUnknownPtr<IPlugViewContentScaleSupport> sc(view);
    UINT dpi = GetDpiForWindow(parent);
    if (sc) { float f = scaleFor(dpi); if (!selfScale || std::fabs(f - 1.f) > 0.001f) sc->setContentScaleFactor(f); }
    ViewRect r{};
    if (view->getSize(&r) != kResultOk) { r.right = 640; r.bottom = 480; }
    w = r.getWidth(); h = r.getHeight();
    resizable = view->canResize() == kResultTrue;
    LOGF("gui %s: size %dx%d resizable=%d scaleSupport=%d selfScale=%d dpi=%u", name.c_str(), w, h, (int)resizable, sc ? 1 : 0, (int)selfScale, dpi);
    return view->attached(parent, kPlatformTypeHWND) == kResultOk;
  }
  void guiSize(int w, int h) override {
    if (!view) return;
    ViewRect r{0, 0, w, h};
    view->checkSizeConstraint(&r);
    view->onSize(&r);
  }
  bool guiDpi(UINT dpi, int& w, int& h) override {
    if (!view) return false;
    FUnknownPtr<IPlugViewContentScaleSupport> sc(view);
    if (sc) sc->setContentScaleFactor(scaleFor(dpi));
    ViewRect r{};
    if (view->getSize(&r) != kResultOk) return false;
    w = r.getWidth(); h = r.getHeight();
    return true;
  }
  void guiClose() override {
    if (!view) return;
    view->removed();
    view->setFrame(nullptr);
    view = nullptr;
  }

#elif defined(__linux__)
  // The window is an X11 window made by the host; the plugin attaches to it by its window id.
  bool hasGui() override {
    if (!ctrl) return false;
    if (view) return true;
    IPtr<IPlugView> v = owned(ctrl->createView(ViewType::kEditor));
    return v && v->isPlatformTypeSupported(kPlatformTypeX11EmbedWindowID) == kResultTrue;
  }
  bool guiOpen(HWND parent, int& w, int& h, bool& resizable) override {
    if (!ctrl) return false;
    if (!view) view = owned(ctrl->createView(ViewType::kEditor));
    if (!view || view->isPlatformTypeSupported(kPlatformTypeX11EmbedWindowID) != kResultTrue) return false;
    view->setFrame(&frame);  // before attached(): the plugin gets its run loop from the frame
    ViewRect r{};
    if (view->getSize(&r) != kResultOk) { r.right = 640; r.bottom = 480; }
    w = r.getWidth(); h = r.getHeight();
    resizable = view->canResize() == kResultTrue;
    LOGF("gui %s: size %dx%d resizable=%d", name.c_str(), w, h, (int)resizable);
    return view->attached(parent, kPlatformTypeX11EmbedWindowID) == kResultOk;
  }
  void guiSize(int w, int h) override {
    if (!view) return;
    ViewRect r{0, 0, w, h};
    view->checkSizeConstraint(&r);
    view->onSize(&r);
  }
  bool guiDpi(UINT, int&, int&) override { return false; }
  void guiClose() override {
    if (!view) return;
    view->removed();
    view->setFrame(nullptr);
    view = nullptr;
    frame.dropAll();
  }
#else
  // Plugin windows are not available on this platform yet.
  bool hasGui() override { return false; }
  bool guiOpen(HWND, int&, int&, bool&) override { return false; }
  void guiSize(int, int) override {}
  bool guiDpi(UINT, int&, int&) override { return false; }
  void guiClose() override { view = nullptr; }
#endif

  // What the plugin played during the block, as MIDI messages (notes, polyphonic pressure, and the legacy controller events).
  void collectMidiOut(MidiBuf& dst, int frames) {
    if (!producesMidi) return;
    int32 n = outEvents.getEventCount();
    for (int32 i = 0; i < n; i++) {
      Event e{};
      if (outEvents.getEvent(i, e) != kResultOk) continue;
      uint32_t frame = (uint32_t)std::clamp<int32>(e.sampleOffset, 0, std::max(frames - 1, 0));
      auto vel = [](float v) { return (uint8_t)std::clamp((int)std::lround(v * 127.f), 0, 127); };
      switch (e.type) {
        case Event::kNoteOnEvent: {
          // a note-on with velocity 0 would read as a note-off in MIDI, so keep it at 1
          uint8_t v = std::max<uint8_t>(vel(e.noteOn.velocity), 1);
          dst.push({frame, (uint8_t)(0x90 | (e.noteOn.channel & 15)), (uint8_t)(e.noteOn.pitch & 127), v});
          break;
        }
        case Event::kNoteOffEvent:
          dst.push({frame, (uint8_t)(0x80 | (e.noteOff.channel & 15)), (uint8_t)(e.noteOff.pitch & 127), vel(e.noteOff.velocity)});
          break;
        case Event::kPolyPressureEvent:
          dst.push({frame, (uint8_t)(0xA0 | (e.polyPressure.channel & 15)), (uint8_t)(e.polyPressure.pitch & 127), vel(e.polyPressure.pressure)});
          break;
        case Event::kLegacyMIDICCOutEvent: {
          const auto& c = e.midiCCOut;
          uint8_t ch = (uint8_t)(c.channel & 15), v1 = (uint8_t)(c.value & 127), v2 = (uint8_t)(c.value2 & 127);
          if (c.controlNumber < 128) dst.push({frame, (uint8_t)(0xB0 | ch), c.controlNumber, v1});
          else if (c.controlNumber == kAfterTouch) dst.push({frame, (uint8_t)(0xD0 | ch), v1, 0});
          else if (c.controlNumber == kPitchBend) dst.push({frame, (uint8_t)(0xE0 | ch), v1, v2});  // value = low 7 bits, value2 = high 7 bits
          else if (c.controlNumber == kCtrlProgramChange) dst.push({frame, (uint8_t)(0xC0 | ch), v1, 0});
          else if (c.controlNumber == kCtrlPolyPressure) dst.push({frame, (uint8_t)(0xA0 | ch), v1, v2});  // value = key, value2 = pressure
          break;
        }
        default: break;
      }
    }
  }

  void process(float** in, float** out, int frames, const MidiBuf& midi, MidiBuf& midiOut, const Transport& t) override {
    if (!processing) { for (int c = 0; c < numOut; c++) std::memset(out[c], 0, sizeof(float) * frames); return; }
    inEvents.clear(); outEvents.clear(); inChanges.clearQueue(); outChanges.clearQueue();
    {
      std::unique_lock<std::mutex> l(pmx, std::try_to_lock);
      if (l.owns_lock()) { local.swap(pending); pending.clear(); }
    }
    auto addParam = [&](ParamID id, ParamValue v, int32 off) {
      int32 idx = 0;
      if (auto* q = inChanges.addParameterData(id, idx)) { int32 pi; q->addPoint(off, v, pi); }
    };
    for (auto& pr : local) addParam(pr.first, pr.second, 0);
    local.clear();
    for (int i = 0; i < midi.n; i++) {
      const MidiEv& m = midi.ev[i];
      uint8_t type = m.st & 0xF0, ch = m.st & 0x0F;
      if (type == 0x90 && m.d2 > 0) {
        Event e{}; e.busIndex = 0; e.sampleOffset = (int32)m.frame; e.type = Event::kNoteOnEvent;
        e.noteOn.channel = ch; e.noteOn.pitch = m.d1; e.noteOn.velocity = m.d2 / 127.f; e.noteOn.noteId = -1; e.noteOn.length = 0; e.noteOn.tuning = 0;
        inEvents.addEvent(e);
      } else if (type == 0x80 || type == 0x90) {
        Event e{}; e.busIndex = 0; e.sampleOffset = (int32)m.frame; e.type = Event::kNoteOffEvent;
        e.noteOff.channel = ch; e.noteOff.pitch = m.d1; e.noteOff.velocity = m.d2 / 127.f; e.noteOff.noteId = -1; e.noteOff.tuning = 0;
        inEvents.addEvent(e);
      } else if (type == 0xB0) {
        int32 pid = ccMap[ch][m.d1 & 127];
        if (pid >= 0) addParam((ParamID)pid, m.d2 / 127.0, (int32)m.frame);
      } else if (type == 0xE0) {
        int32 pid = ccMap[ch][129];
        if (pid >= 0) addParam((ParamID)pid, ((m.d2 << 7) | m.d1) / 16383.0, (int32)m.frame);
      } else if (type == 0xD0) {
        int32 pid = ccMap[ch][128];
        if (pid >= 0) addParam((ParamID)pid, m.d1 / 127.0, (int32)m.frame);
      }
    }
    ctx = {};
    ctx.state = ProcessContext::kPlaying | ProcessContext::kTempoValid | ProcessContext::kTimeSigValid | ProcessContext::kProjectTimeMusicValid;
    ctx.sampleRate = t.sampleRate;
    ctx.projectTimeSamples = t.samples;
    ctx.tempo = t.bpm;
    ctx.timeSigNumerator = 4; ctx.timeSigDenominator = 4;
    ctx.projectTimeMusic = t.samples / t.sampleRate * t.bpm / 60.0;
    for (int i = 0; i < inBuses; i++) { inBus[i].numChannels = i == 0 ? numIn : 0; inBus[i].silenceFlags = 0; inBus[i].channelBuffers32 = i == 0 ? in : nullptr; }
    for (int i = 0, off = 0; i < outBuses; i++) { int n = outBusCh[i]; outBus[i].numChannels = n; outBus[i].silenceFlags = 0; outBus[i].channelBuffers32 = n ? out + off : nullptr; off += n; }
    ProcessData d{};
    d.processMode = kRealtime;
    d.symbolicSampleSize = kSample32;
    d.numSamples = frames;
    d.numInputs = inBuses; d.inputs = inBuses ? inBus.data() : nullptr;
    d.numOutputs = outBuses; d.outputs = outBuses ? outBus.data() : nullptr;
    d.inputParameterChanges = &inChanges; d.outputParameterChanges = &outChanges;
    d.inputEvents = &inEvents; d.outputEvents = &outEvents;
    d.processContext = &ctx;
    proc->process(d);
    collectMidiOut(midiOut, frames);
  }

 private:
  static IPtr<IPlugView> owned(IPlugView* v) { return IPtr<IPlugView>(v, false); }
};

tresult PLUGIN_API Handler::performEdit(ParamID id, ParamValue value) {
  if (owner) { owner->queueParam(id, value); if (owner->onEdit) owner->onEdit(std::to_string(id), value); }
  return kResultOk;
}
tresult PLUGIN_API Handler::restartComponent(int32 flags) {
  if (owner && (flags & Vst::kParamValuesChanged) && owner->onEdit) owner->onEdit("*", 0);
  return kResultOk;
}
tresult PLUGIN_API Frame::resizeView(IPlugView* view, ViewRect* r) {
  if (r) LOGF("resizeView %dx%d", r->getWidth(), r->getHeight());
  if (owner && owner->requestResize && r) owner->requestResize(r->getWidth(), r->getHeight());
  if (view && r) view->onSize(r);
  return kResultOk;
}

}  // namespace

std::unique_ptr<Plugin> loadVst3(const std::string& path, const std::string& uid, std::string& err) {
  auto p = std::make_unique<Vst3Plugin>();
  if (!p->init(path, uid, err)) return nullptr;
  return p;
}

std::vector<PluginDesc> scanVst3File(const std::string& path, std::string& err) {
  std::vector<PluginDesc> out;
  std::string e;
  auto module = VST3::Hosting::Module::create(path, e);
  if (!module) { err = e; return out; }
  for (auto& ci : module->getFactory().classInfos()) {
    if (ci.category() != kVstAudioEffectClass) continue;
    PluginDesc d;
    d.format = "vst3"; d.path = path; d.uid = ci.ID().toString(); d.name = ci.name(); d.vendor = ci.vendor();
    d.kind = "Effect";
    for (auto& s : ci.subCategories()) {
      if (s == "Instrument") d.kind = "Instrument";
      d.addCat(s);
    }
    out.push_back(d);
  }
  return out;
}
