// A tiny VST3 plugin for the engine tests: it has an event input and an event output and plays every note it receives
// one octave higher, plus a control change for every note-on, a polyphonic pressure and a pitch bend (so every kind of
// event the host converts to MIDI is produced).
// On Linux it also has a small X11 window, to test that the host embeds plugin windows and provides the run loop: while the window
// is open the plugin counts its timer ticks and the readable events on a pipe it registered, and writes both to the file named by
// the environment variable RIGOROUS_TEST_TICKS (plus ".vst3").
#include "public.sdk/source/common/pluginview.h"
#include "public.sdk/source/main/pluginfactory.h"
#include "public.sdk/source/vst/vstsinglecomponenteffect.h"
#include "pluginterfaces/vst/ivstevents.h"
#include "pluginterfaces/vst/ivstmidicontrollers.h"
#include "pluginterfaces/vst/ivstprocesscontext.h"
#include "pluginterfaces/vst/vsttypes.h"

using namespace Steinberg;
using namespace Steinberg::Vst;

static const FUID kTestUid(0x5F2A9C11, 0x7E8B4D33, 0xA1B2C3D4, 0xE5F60718);

#ifdef __linux__
#include <X11/Xlib.h>
#include <fcntl.h>
#include <unistd.h>
#include <cstdio>
#include <cstdlib>
#include <cstring>

class TestView;

struct TickHandler : Linux::ITimerHandler {
  TestView* view = nullptr;
  void PLUGIN_API onTimer() override;
  tresult PLUGIN_API queryInterface(const TUID iid, void** obj) override {
    if (FUnknownPrivate::iidEqual(iid, Linux::ITimerHandler::iid) || FUnknownPrivate::iidEqual(iid, FUnknown::iid)) { *obj = this; return kResultOk; }
    *obj = nullptr;
    return kNoInterface;
  }
  uint32 PLUGIN_API addRef() override { return 1; }
  uint32 PLUGIN_API release() override { return 1; }
};
struct FdHandler : Linux::IEventHandler {
  TestView* view = nullptr;
  void PLUGIN_API onFDIsSet(Linux::FileDescriptor fd) override;
  tresult PLUGIN_API queryInterface(const TUID iid, void** obj) override {
    if (FUnknownPrivate::iidEqual(iid, Linux::IEventHandler::iid) || FUnknownPrivate::iidEqual(iid, FUnknown::iid)) { *obj = this; return kResultOk; }
    *obj = nullptr;
    return kNoInterface;
  }
  uint32 PLUGIN_API addRef() override { return 1; }
  uint32 PLUGIN_API release() override { return 1; }
};

class TestView : public CPluginView {
 public:
  TestView() : CPluginView(nullptr) { rect = ViewRect(0, 0, 300, 180); tick.view = this; fdh.view = this; }

  tresult PLUGIN_API isPlatformTypeSupported(FIDString type) SMTG_OVERRIDE {
    return type && !strcmp(type, kPlatformTypeX11EmbedWindowID) ? kResultTrue : kResultFalse;
  }
  void attachedToParent() SMTG_OVERRIDE {
    dpy = XOpenDisplay(nullptr);
    if (!dpy) return;
    child = XCreateSimpleWindow(dpy, (Window)(uintptr_t)systemWindow, 0, 0, 300, 180, 0, 0, 0x993366);
    XStoreName(dpy, child, "rigorous-test-vst3-view");
    XMapWindow(dpy, child);
    XSync(dpy, False);
    timerTicks = fdTicks = 0;
    if (pipe(pipeFd) == 0) {
      fcntl(pipeFd[0], F_SETFL, fcntl(pipeFd[0], F_GETFL, 0) | O_NONBLOCK);
      fcntl(pipeFd[1], F_SETFL, fcntl(pipeFd[1], F_GETFL, 0) | O_NONBLOCK);
    }
    // the host's run loop comes with the frame it gave the view
    if (plugFrame && plugFrame->queryInterface(Linux::IRunLoop::iid, (void**)&runLoop) == kResultOk && runLoop) {
      runLoop->registerTimer(&tick, 50);
      runLoop->registerEventHandler(&fdh, pipeFd[0]);
    }
  }
  void removedFromParent() SMTG_OVERRIDE {
    if (runLoop) { runLoop->unregisterTimer(&tick); runLoop->unregisterEventHandler(&fdh); runLoop = nullptr; }
    if (dpy) {
      if (child) XDestroyWindow(dpy, child);
      XCloseDisplay(dpy);
    }
    dpy = nullptr; child = 0;
    if (pipeFd[0] >= 0) { close(pipeFd[0]); close(pipeFd[1]); pipeFd[0] = pipeFd[1] = -1; }
  }
  void onTick() {
    timerTicks++;
    if (pipeFd[1] >= 0) { char c = 1; if (write(pipeFd[1], &c, 1) < 0) {} }
    writeTicks();
  }
  void onFd(int fd) {
    char buf[64];
    if (read(fd, buf, sizeof buf) > 0) fdTicks++;
    writeTicks();
  }

 private:
  void writeTicks() {
    const char* base = getenv("RIGOROUS_TEST_TICKS");
    if (!base) return;
    char path[1024], tmp[1100];
    snprintf(path, sizeof path, "%s.vst3", base);
    snprintf(tmp, sizeof tmp, "%s.tmp", path);
    // written aside and renamed, so a reader never sees a half-written (empty) file
    if (FILE* f = fopen(tmp, "w")) { fprintf(f, "%d %d%c", timerTicks, fdTicks, 10); fclose(f); rename(tmp, path); }
  }
  Display* dpy = nullptr;
  Window child = 0;
  Linux::IRunLoop* runLoop = nullptr;
  int pipeFd[2] = {-1, -1};
  int timerTicks = 0, fdTicks = 0;
  TickHandler tick;
  FdHandler fdh;
};
void TickHandler::onTimer() { view->onTick(); }
void FdHandler::onFDIsSet(Linux::FileDescriptor fd) { view->onFd(fd); }
#endif

class MidiTest : public SingleComponentEffect {
 public:
  static FUnknown* createInstance(void*) { return static_cast<IAudioProcessor*>(new MidiTest()); }

  tresult PLUGIN_API initialize(FUnknown* context) SMTG_OVERRIDE {
    tresult r = SingleComponentEffect::initialize(context);
    if (r != kResultOk) return r;
    addEventInput(STR16("Events in"), 1);
    addEventOutput(STR16("Events out"), 1);
    return kResultOk;
  }
  IPlugView* PLUGIN_API createView(FIDString name) SMTG_OVERRIDE {
#ifdef __linux__
    if (name && !strcmp(name, ViewType::kEditor)) return new TestView();
#else
    (void)name;
#endif
    return nullptr;
  }
  tresult PLUGIN_API setBusArrangements(SpeakerArrangement*, int32, SpeakerArrangement*, int32) SMTG_OVERRIDE { return kResultTrue; }
  tresult PLUGIN_API canProcessSampleSize(int32 s) SMTG_OVERRIDE { return s == kSample32 ? kResultTrue : kResultFalse; }

  tresult PLUGIN_API process(ProcessData& d) SMTG_OVERRIDE {
    if (!d.inputEvents || !d.outputEvents) return kResultOk;
    int32 n = d.inputEvents->getEventCount();
    for (int32 i = 0; i < n; i++) {
      Event e{};
      if (d.inputEvents->getEvent(i, e) != kResultOk) continue;
      if (e.type == Event::kNoteOnEvent) {
        Event o = e;
        o.noteOn.pitch = (int16)(o.noteOn.pitch + 12);
        d.outputEvents->addEvent(o);
        Event cc{};
        cc.busIndex = 0; cc.sampleOffset = e.sampleOffset; cc.type = Event::kLegacyMIDICCOutEvent;
        cc.midiCCOut.controlNumber = 20; cc.midiCCOut.channel = (int8)e.noteOn.channel; cc.midiCCOut.value = (int8)(o.noteOn.pitch & 127);
        d.outputEvents->addEvent(cc);
        Event pp{};
        pp.busIndex = 0; pp.sampleOffset = e.sampleOffset; pp.type = Event::kPolyPressureEvent;
        pp.polyPressure.channel = e.noteOn.channel; pp.polyPressure.pitch = o.noteOn.pitch; pp.polyPressure.pressure = 0.5f; pp.polyPressure.noteId = -1;
        d.outputEvents->addEvent(pp);
        Event pb{};
        pb.busIndex = 0; pb.sampleOffset = e.sampleOffset; pb.type = Event::kLegacyMIDICCOutEvent;
        pb.midiCCOut.controlNumber = kPitchBend; pb.midiCCOut.channel = (int8)e.noteOn.channel; pb.midiCCOut.value = 0; pb.midiCCOut.value2 = 96;  // 12288
        d.outputEvents->addEvent(pb);
      } else if (e.type == Event::kNoteOffEvent) {
        Event o = e;
        o.noteOff.pitch = (int16)(o.noteOff.pitch + 12);
        d.outputEvents->addEvent(o);
      }
    }
    return kResultOk;
  }
};

bool InitModule() { return true; }
bool DeinitModule() { return true; }

BEGIN_FACTORY_DEF("Rigorous", "https://github.com/yorkshiretwist/Rigorous", "mailto:nobody@example.com")
DEF_CLASS2(INLINE_UID_FROM_FUID(kTestUid), PClassInfo::kManyInstances, kVstAudioEffectClass, "Rigorous MIDI Test", 0, "Instrument", "0.0.1", kVstVersionString, MidiTest::createInstance)
END_FACTORY
