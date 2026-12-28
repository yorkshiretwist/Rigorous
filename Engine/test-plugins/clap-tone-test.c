// A CLAP plugin for the engine tests that makes a steady 440 Hz sine wave (amplitude 0.5) on a stereo output, with no input and no
// parameters. It needs no MIDI and no other plugin, so a test can have a known signal to send down a wire.
// For the glitch test it can misbehave, as told by environment variables: TONE_SLEEP_MS=<n> holds up every 20th block for that long,
// TONE_LEVEL=<x> sets the amplitude, TONE_NAN=1 makes every 20th block "not a number".
#include <clap/clap.h>
#include <math.h>
#include <stdio.h>
#include <stdlib.h>
#include <string.h>
#ifdef _WIN32
#include <windows.h>
#else
#include <unistd.h>
#endif

typedef struct {
  clap_plugin_t plugin;
  double rate, phase, level;
  int sleep_ms, nan, block;
} tone_t;

static const char* const features[] = {CLAP_PLUGIN_FEATURE_INSTRUMENT, NULL};
static const clap_plugin_descriptor_t descriptor = {
    CLAP_VERSION_INIT, "rigorous.test.tone", "Rigorous Tone Test", "Rigorous", "", "", "", "0.0.1", "A 440 Hz sine wave", features};

static uint32_t audio_ports_count(const clap_plugin_t* p, bool is_input) { (void)p; return is_input ? 0 : 1; }
static bool audio_ports_get(const clap_plugin_t* p, uint32_t index, bool is_input, clap_audio_port_info_t* info) {
  (void)p;
  if (is_input || index != 0) return false;
  info->id = 1;
  strcpy(info->name, "Out");
  info->channel_count = 2;
  info->flags = CLAP_AUDIO_PORT_IS_MAIN;
  info->port_type = CLAP_PORT_STEREO;
  info->in_place_pair = CLAP_INVALID_ID;
  return true;
}
static const clap_plugin_audio_ports_t audio_ports = {audio_ports_count, audio_ports_get};

static bool plugin_init(const clap_plugin_t* p) { (void)p; return true; }
static void plugin_destroy(const clap_plugin_t* p) { free((void*)p); }
static bool plugin_activate(const clap_plugin_t* p, double sr, uint32_t mn, uint32_t mx) {
  tone_t* t = (tone_t*)p->plugin_data;
  (void)mn; (void)mx;
  t->rate = sr;
  return true;
}
static void plugin_deactivate(const clap_plugin_t* p) { (void)p; }
static bool plugin_start(const clap_plugin_t* p) { (void)p; return true; }
static void plugin_stop(const clap_plugin_t* p) { (void)p; }
static void plugin_reset(const clap_plugin_t* p) { ((tone_t*)p->plugin_data)->phase = 0; }
static clap_process_status plugin_process(const clap_plugin_t* p, const clap_process_t* process) {
  tone_t* t = (tone_t*)p->plugin_data;
  if (process->audio_outputs_count < 1) return CLAP_PROCESS_CONTINUE;
  const clap_audio_buffer_t* out = &process->audio_outputs[0];
  int odd = ++t->block % 20 == 0;
  if (odd && t->sleep_ms > 0) {
#ifdef _WIN32
    Sleep((DWORD)t->sleep_ms);
#else
    usleep((useconds_t)t->sleep_ms * 1000);
#endif
  }
  double step = 2.0 * 3.14159265358979323846 * 440.0 / t->rate;
  for (uint32_t i = 0; i < process->frames_count; i++) {
    float v = odd && t->nan ? NAN : (float)(t->level * sin(t->phase));
    t->phase += step;
    if (t->phase > 2.0 * 3.14159265358979323846) t->phase -= 2.0 * 3.14159265358979323846;
    for (uint32_t c = 0; c < out->channel_count; c++) out->data32[c][i] = v;
  }
  return CLAP_PROCESS_CONTINUE;
}
static const void* plugin_get_extension(const clap_plugin_t* p, const char* id) {
  (void)p;
  if (!strcmp(id, CLAP_EXT_AUDIO_PORTS)) return &audio_ports;
  return NULL;
}
static void plugin_on_main_thread(const clap_plugin_t* p) { (void)p; }

static const clap_plugin_t* create_plugin(const clap_host_t* host, const char* id) {
  (void)host;
  if (strcmp(id, descriptor.id)) return NULL;
  tone_t* t = (tone_t*)calloc(1, sizeof *t);
  t->rate = 48000;
  const char* e = getenv("TONE_LEVEL"); t->level = e ? atof(e) : 0.5;
  e = getenv("TONE_SLEEP_MS"); t->sleep_ms = e ? atoi(e) : 0;
  t->nan = getenv("TONE_NAN") != NULL;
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
