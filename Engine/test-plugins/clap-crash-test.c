// A CLAP plugin that crashes on purpose, for the crash-resilience tests. It does nothing else.
//  - Loading a saved state that starts with "crash" crashes the plugin (on the main thread, no audio device needed).
//  - If the environment variable RIGOROUS_TEST_CRASH_INIT is set, creating the plugin crashes (a crash while a plugin loads).
#include <clap/clap.h>
#include <stdlib.h>
#include <string.h>

static const char* const features[] = {CLAP_PLUGIN_FEATURE_NOTE_EFFECT, NULL};
static const clap_plugin_descriptor_t descriptor = {
    CLAP_VERSION_INIT, "rigorous.test.crash", "Rigorous Crash Test", "Rigorous", "", "", "", "0.0.1", "Crashes on purpose", features};

static void boom(void) { *(volatile int*)0 = 1; }

static bool state_save(const clap_plugin_t* p, const clap_ostream_t* s) {
  (void)p;
  return s->write(s, "ok", 2) == 2;
}
static bool state_load(const clap_plugin_t* p, const clap_istream_t* s) {
  (void)p;
  char buf[16];
  int64_t n = s->read(s, buf, sizeof buf);
  if (n >= 5 && !memcmp(buf, "crash", 5)) boom();
  return true;
}
static const clap_plugin_state_t state_ext = {state_save, state_load};

static uint32_t note_ports_count(const clap_plugin_t* p, bool is_input) { (void)p; (void)is_input; return 1; }
static bool note_ports_get(const clap_plugin_t* p, uint32_t index, bool is_input, clap_note_port_info_t* info) {
  (void)p;
  if (index != 0) return false;
  info->id = is_input ? 1 : 2;
  info->supported_dialects = CLAP_NOTE_DIALECT_CLAP;
  info->preferred_dialect = CLAP_NOTE_DIALECT_CLAP;
  strcpy(info->name, is_input ? "Notes in" : "Notes out");
  return true;
}
static const clap_plugin_note_ports_t note_ports = {note_ports_count, note_ports_get};

static bool plugin_init(const clap_plugin_t* p) { (void)p; if (getenv("RIGOROUS_TEST_CRASH_INIT")) boom(); return true; }
static void plugin_destroy(const clap_plugin_t* p) { free((void*)p); }
static bool plugin_activate(const clap_plugin_t* p, double sr, uint32_t mn, uint32_t mx) { (void)p; (void)sr; (void)mn; (void)mx; return true; }
static void plugin_deactivate(const clap_plugin_t* p) { (void)p; }
static bool plugin_start(const clap_plugin_t* p) { (void)p; return true; }
static void plugin_stop(const clap_plugin_t* p) { (void)p; }
static void plugin_reset(const clap_plugin_t* p) { (void)p; }
static clap_process_status plugin_process(const clap_plugin_t* p, const clap_process_t* process) { (void)p; (void)process; return CLAP_PROCESS_CONTINUE; }
static const void* plugin_get_extension(const clap_plugin_t* p, const char* id) {
  (void)p;
  if (!strcmp(id, CLAP_EXT_NOTE_PORTS)) return &note_ports;
  if (!strcmp(id, CLAP_EXT_STATE)) return &state_ext;
  return NULL;
}
static void plugin_on_main_thread(const clap_plugin_t* p) { (void)p; }

static const clap_plugin_t* create_plugin(const clap_host_t* host, const char* id) {
  (void)host;
  if (strcmp(id, descriptor.id)) return NULL;
  clap_plugin_t* t = (clap_plugin_t*)calloc(1, sizeof *t);
  t->desc = &descriptor;
  t->init = plugin_init;
  t->destroy = plugin_destroy;
  t->activate = plugin_activate;
  t->deactivate = plugin_deactivate;
  t->start_processing = plugin_start;
  t->stop_processing = plugin_stop;
  t->reset = plugin_reset;
  t->process = plugin_process;
  t->get_extension = plugin_get_extension;
  t->on_main_thread = plugin_on_main_thread;
  return t;
}

static uint32_t factory_count(const clap_plugin_factory_t* f) { (void)f; return 1; }
static const clap_plugin_descriptor_t* factory_descriptor(const clap_plugin_factory_t* f, uint32_t i) { (void)f; return i == 0 ? &descriptor : NULL; }
static const clap_plugin_t* factory_create(const clap_plugin_factory_t* f, const clap_host_t* host, const char* id) { (void)f; return create_plugin(host, id); }
static const clap_plugin_factory_t factory = {factory_count, factory_descriptor, factory_create};

static bool entry_init(const char* path) { (void)path; return true; }
static void entry_deinit(void) {}
static const void* entry_get_factory(const char* id) { return strcmp(id, CLAP_PLUGIN_FACTORY_ID) ? NULL : &factory; }

CLAP_EXPORT const clap_plugin_entry_t clap_entry = {CLAP_VERSION_INIT, entry_init, entry_deinit, entry_get_factory};
