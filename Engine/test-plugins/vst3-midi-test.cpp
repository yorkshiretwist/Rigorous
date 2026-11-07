// A tiny VST3 plugin for the engine tests: it has an event input and an event output and plays every note it receives
// one octave higher, plus a control change for every note-on, a polyphonic pressure and a pitch bend (so every kind of
// event the host converts to MIDI is produced).
#include "public.sdk/source/main/pluginfactory.h"
#include "public.sdk/source/vst/vstsinglecomponenteffect.h"
#include "pluginterfaces/vst/ivstevents.h"
#include "pluginterfaces/vst/ivstmidicontrollers.h"
#include "pluginterfaces/vst/ivstprocesscontext.h"
#include "pluginterfaces/vst/vsttypes.h"

using namespace Steinberg;
using namespace Steinberg::Vst;

static const FUID kTestUid(0x5F2A9C11, 0x7E8B4D33, 0xA1B2C3D4, 0xE5F60718);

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
