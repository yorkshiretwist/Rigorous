// A tiny LV2 plugin for the engine tests: a gain control on one audio channel, and a MIDI input whose notes come out of the MIDI
// output an octave higher (plus a controller for every note-on), like the CLAP and VST3 test plugins.
#include <lv2/atom/atom.h>
#include <lv2/atom/util.h>
#include <lv2/core/lv2.h>
#include <lv2/midi/midi.h>
#include <lv2/urid/urid.h>
#include <stdlib.h>
#include <string.h>

enum { P_IN = 0, P_OUT = 1, P_GAIN = 2, P_MIDI_IN = 3, P_MIDI_OUT = 4 };

typedef struct {
  const float* in;
  float* out;
  const float* gain;
  const LV2_Atom_Sequence* midi_in;
  LV2_Atom_Sequence* midi_out;
  LV2_URID midi_event, atom_sequence;
} Test;

static LV2_Handle instantiate(const LV2_Descriptor* d, double rate, const char* bundle, const LV2_Feature* const* features) {
  (void)d; (void)rate; (void)bundle;
  LV2_URID_Map* map = NULL;
  for (int i = 0; features[i]; i++) if (!strcmp(features[i]->URI, LV2_URID__map)) map = (LV2_URID_Map*)features[i]->data;
  if (!map) return NULL;
  Test* t = (Test*)calloc(1, sizeof *t);
  t->midi_event = map->map(map->handle, LV2_MIDI__MidiEvent);
  t->atom_sequence = map->map(map->handle, LV2_ATOM__Sequence);
  return t;
}
static void connect_port(LV2_Handle h, uint32_t port, void* data) {
  Test* t = (Test*)h;
  switch (port) {
    case P_IN: t->in = (const float*)data; break;
    case P_OUT: t->out = (float*)data; break;
    case P_GAIN: t->gain = (const float*)data; break;
    case P_MIDI_IN: t->midi_in = (const LV2_Atom_Sequence*)data; break;
    case P_MIDI_OUT: t->midi_out = (LV2_Atom_Sequence*)data; break;
  }
}
static void activate(LV2_Handle h) { (void)h; }
static void run(LV2_Handle h, uint32_t n) {
  Test* t = (Test*)h;
  float g = *t->gain;
  for (uint32_t i = 0; i < n; i++) t->out[i] = t->in[i] * g;
  uint32_t capacity = t->midi_out->atom.size;  // the host sets the size of an output buffer to its capacity
  lv2_atom_sequence_clear(t->midi_out);
  t->midi_out->atom.type = t->atom_sequence;
  LV2_ATOM_SEQUENCE_FOREACH(t->midi_in, ev) {
    if (ev->body.type != t->midi_event || ev->body.size < 3) continue;
    const uint8_t* m = (const uint8_t*)(ev + 1);
    uint8_t type = m[0] & 0xF0;
    if (type != 0x90 && type != 0x80) continue;
    struct { LV2_Atom_Event e; uint8_t d[3]; } out;
    out.e.time.frames = ev->time.frames;
    out.e.body.type = t->midi_event;
    out.e.body.size = 3;
    out.d[0] = m[0]; out.d[1] = (uint8_t)(m[1] + 12); out.d[2] = m[2];
    lv2_atom_sequence_append_event(t->midi_out, capacity, &out.e);
    if (type == 0x90) {
      out.d[0] = (uint8_t)(0xB0 | (m[0] & 15)); out.d[1] = 20; out.d[2] = (uint8_t)(m[1] + 12);
      lv2_atom_sequence_append_event(t->midi_out, capacity, &out.e);
    }
  }
}
static void deactivate(LV2_Handle h) { (void)h; }
static void cleanup(LV2_Handle h) { free(h); }
static const void* extension_data(const char* uri) { (void)uri; return NULL; }

// four plugins with the same DSP, which differ in the kind of window they offer: X11, GTK 3, GTK 2 and external
static const LV2_Descriptor descriptors[4] = {
    {"urn:rigorous:test:lv2", instantiate, connect_port, activate, run, deactivate, cleanup, extension_data},
    {"urn:rigorous:test:lv2:gtk3", instantiate, connect_port, activate, run, deactivate, cleanup, extension_data},
    {"urn:rigorous:test:lv2:gtk2", instantiate, connect_port, activate, run, deactivate, cleanup, extension_data},
    {"urn:rigorous:test:lv2:ext", instantiate, connect_port, activate, run, deactivate, cleanup, extension_data}};
LV2_SYMBOL_EXPORT const LV2_Descriptor* lv2_descriptor(uint32_t index) { return index < 4 ? &descriptors[index] : NULL; }
