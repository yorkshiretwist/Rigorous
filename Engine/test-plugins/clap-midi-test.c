// A tiny CLAP plugin for the engine tests: it has a note input and a note output and plays every note it receives
// one octave higher (as a CLAP note, or as raw MIDI when it is sent raw MIDI), plus a control change for every note-on.
#include <clap/clap.h>
#include <stdlib.h>
#include <string.h>

typedef struct { clap_plugin_t plugin; const clap_host_t* host; } test_plugin_t;

static const char* const features[] = {CLAP_PLUGIN_FEATURE_NOTE_EFFECT, NULL};
static const clap_plugin_descriptor_t descriptor = {
    CLAP_VERSION_INIT, "rigorous.test.midi-transposer", "Rigorous MIDI Test", "Rigorous", "", "", "", "0.0.1", "Plays every note an octave higher", features};

static uint32_t note_ports_count(const clap_plugin_t* p, bool is_input) { (void)p; (void)is_input; return 1; }
static bool note_ports_get(const clap_plugin_t* p, uint32_t index, bool is_input, clap_note_port_info_t* info) {
  (void)p;
  if (index != 0) return false;
  info->id = is_input ? 1 : 2;
  info->supported_dialects = CLAP_NOTE_DIALECT_CLAP | CLAP_NOTE_DIALECT_MIDI;
  info->preferred_dialect = CLAP_NOTE_DIALECT_CLAP;
  strcpy(info->name, is_input ? "Notes in" : "Notes out");
  return true;
}
static const clap_plugin_note_ports_t note_ports = {note_ports_count, note_ports_get};

static bool plugin_init(const clap_plugin_t* p) { (void)p; return true; }
static void plugin_destroy(const clap_plugin_t* p) { free((void*)p); }
static bool plugin_activate(const clap_plugin_t* p, double sr, uint32_t mn, uint32_t mx) { (void)p; (void)sr; (void)mn; (void)mx; return true; }
static void plugin_deactivate(const clap_plugin_t* p) { (void)p; }
static bool plugin_start(const clap_plugin_t* p) { (void)p; return true; }
static void plugin_stop(const clap_plugin_t* p) { (void)p; }
static void plugin_reset(const clap_plugin_t* p) { (void)p; }

static clap_process_status plugin_process(const clap_plugin_t* p, const clap_process_t* process) {
  (void)p;
  uint32_t n = process->in_events->size(process->in_events);
  for (uint32_t i = 0; i < n; i++) {
    const clap_event_header_t* h = process->in_events->get(process->in_events, i);
    if (h->space_id != CLAP_CORE_EVENT_SPACE_ID) continue;
    if (h->type == CLAP_EVENT_NOTE_ON || h->type == CLAP_EVENT_NOTE_OFF) {
      clap_event_note_t e = *(const clap_event_note_t*)h;
      e.key += 12;
      process->out_events->try_push(process->out_events, &e.header);
      if (h->type == CLAP_EVENT_NOTE_ON) {
        clap_event_midi_t cc;
        memset(&cc, 0, sizeof cc);
        cc.header.size = sizeof cc; cc.header.time = h->time; cc.header.space_id = CLAP_CORE_EVENT_SPACE_ID; cc.header.type = CLAP_EVENT_MIDI;
        cc.data[0] = 0xB0 | (e.channel & 15); cc.data[1] = 20; cc.data[2] = (uint8_t)e.key;
        process->out_events->try_push(process->out_events, &cc.header);
      }
    } else if (h->type == CLAP_EVENT_MIDI) {
      clap_event_midi_t e = *(const clap_event_midi_t*)h;
      uint8_t type = e.data[0] & 0xF0;
      if (type == 0x90 || type == 0x80) { e.data[1] += 12; process->out_events->try_push(process->out_events, &e.header); }
    }
  }
  return CLAP_PROCESS_CONTINUE;
}
static const void* plugin_get_extension(const clap_plugin_t* p, const char* id) {
  (void)p;
  if (!strcmp(id, CLAP_EXT_NOTE_PORTS)) return &note_ports;
  return NULL;
}
static void plugin_on_main_thread(const clap_plugin_t* p) { (void)p; }

static const clap_plugin_t* create_plugin(const clap_host_t* host, const char* id) {
  if (strcmp(id, descriptor.id)) return NULL;
  test_plugin_t* t = (test_plugin_t*)calloc(1, sizeof *t);
  t->host = host;
  t->plugin.desc = &descriptor;
  t->plugin.plugin_data = t;
  t->plugin.init = plugin_init;
  t->plugin.destroy = plugin_destroy;
  t->plugin.activate = plugin_activate;
  t->plugin.deactivate = plugin_deactivate;
  t->plugin.start_processing = plugin_start;
  t->plugin.stop_processing = plugin_stop;
  t->plugin.reset = plugin_reset;
  t->plugin.process = plugin_process;
  t->plugin.get_extension = plugin_get_extension;
  t->plugin.on_main_thread = plugin_on_main_thread;
  return &t->plugin;
}

static uint32_t factory_count(const clap_plugin_factory_t* f) { (void)f; return 1; }
static const clap_plugin_descriptor_t* factory_descriptor(const clap_plugin_factory_t* f, uint32_t i) { (void)f; return i == 0 ? &descriptor : NULL; }
static const clap_plugin_t* factory_create(const clap_plugin_factory_t* f, const clap_host_t* host, const char* id) { (void)f; return create_plugin(host, id); }
static const clap_plugin_factory_t factory = {factory_count, factory_descriptor, factory_create};

static bool entry_init(const char* path) { (void)path; return true; }
static void entry_deinit(void) {}
static const void* entry_get_factory(const char* id) { return strcmp(id, CLAP_PLUGIN_FACTORY_ID) ? NULL : &factory; }

CLAP_EXPORT const clap_plugin_entry_t clap_entry = {CLAP_VERSION_INIT, entry_init, entry_deinit, entry_get_factory};
