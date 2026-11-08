// A tiny CLAP plugin for the engine tests: it has a note input and a note output and plays every note it receives
// one octave higher (as a CLAP note, or as raw MIDI when it is sent raw MIDI), plus a control change for every note-on.
// On Linux it also has a small X11 window, to test that the host embeds plugin windows and drives their timers and file descriptors:
// while the window is open the plugin counts its timer ticks and the readable events on a pipe it registered, and writes both
// to the file named by the environment variable RIGOROUS_TEST_TICKS (plus ".clap").
#include <clap/clap.h>
#include <stdio.h>
#include <stdlib.h>
#include <string.h>
#ifdef __linux__
#include <X11/Xlib.h>
#include <fcntl.h>
#include <unistd.h>
#endif

typedef struct {
  clap_plugin_t plugin;
  const clap_host_t* host;
#ifdef __linux__
  const clap_host_timer_support_t* host_timer;
  const clap_host_posix_fd_support_t* host_fd;
  Display* dpy;
  Window child;
  clap_id timer;
  int pipe_fd[2];
  int timer_ticks, fd_ticks;
#endif
} test_plugin_t;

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

#ifdef __linux__
static void write_ticks(test_plugin_t* t) {
  const char* base = getenv("RIGOROUS_TEST_TICKS");
  if (!base) return;
  char path[1024];
  snprintf(path, sizeof path, "%s.clap", base);
  FILE* f = fopen(path, "w");
  if (!f) return;
  fprintf(f, "%d %d%c", t->timer_ticks, t->fd_ticks, 10);
  fclose(f);
}
static void on_timer(const clap_plugin_t* p, clap_id id) {
  test_plugin_t* t = (test_plugin_t*)p->plugin_data;
  (void)id;
  t->timer_ticks++;
  if (t->pipe_fd[1] >= 0) { char c = 1; if (write(t->pipe_fd[1], &c, 1) < 0) {} }
  write_ticks(t);
}
static void on_fd(const clap_plugin_t* p, int fd, clap_posix_fd_flags_t flags) {
  test_plugin_t* t = (test_plugin_t*)p->plugin_data;
  (void)flags;
  char buf[64];
  if (read(fd, buf, sizeof buf) > 0) t->fd_ticks++;
  write_ticks(t);
}
static const clap_plugin_timer_support_t timer_ext = {on_timer};
static const clap_plugin_posix_fd_support_t fd_ext = {on_fd};

static bool gui_is_api_supported(const clap_plugin_t* p, const char* api, bool floating) { (void)p; return !floating && !strcmp(api, CLAP_WINDOW_API_X11); }
static bool gui_get_preferred_api(const clap_plugin_t* p, const char** api, bool* floating) { (void)p; *api = CLAP_WINDOW_API_X11; *floating = false; return true; }
static bool gui_create(const clap_plugin_t* p, const char* api, bool floating) {
  test_plugin_t* t = (test_plugin_t*)p->plugin_data;
  (void)floating;
  if (strcmp(api, CLAP_WINDOW_API_X11)) return false;
  t->dpy = XOpenDisplay(NULL);
  if (!t->dpy) return false;
  t->timer_ticks = t->fd_ticks = 0;
  if (pipe(t->pipe_fd) == 0) {
    fcntl(t->pipe_fd[0], F_SETFL, fcntl(t->pipe_fd[0], F_GETFL, 0) | O_NONBLOCK);
    fcntl(t->pipe_fd[1], F_SETFL, fcntl(t->pipe_fd[1], F_GETFL, 0) | O_NONBLOCK);
  }
  if (t->host_timer) t->host_timer->register_timer(t->host, 50, &t->timer);
  if (t->host_fd) t->host_fd->register_fd(t->host, t->pipe_fd[0], CLAP_POSIX_FD_READ);
  return true;
}
static void gui_destroy(const clap_plugin_t* p) {
  test_plugin_t* t = (test_plugin_t*)p->plugin_data;
  if (t->host_timer && t->timer) t->host_timer->unregister_timer(t->host, t->timer);
  if (t->host_fd) t->host_fd->unregister_fd(t->host, t->pipe_fd[0]);
  t->timer = 0;
  if (t->dpy) {
    if (t->child) XDestroyWindow(t->dpy, t->child);
    XCloseDisplay(t->dpy);
  }
  t->dpy = NULL; t->child = 0;
  close(t->pipe_fd[0]); close(t->pipe_fd[1]);
  t->pipe_fd[0] = t->pipe_fd[1] = -1;
}
static bool gui_set_scale(const clap_plugin_t* p, double s) { (void)p; (void)s; return true; }
static bool gui_get_size(const clap_plugin_t* p, uint32_t* w, uint32_t* h) { (void)p; *w = 320; *h = 200; return true; }
static bool gui_can_resize(const clap_plugin_t* p) { (void)p; return false; }
static bool gui_get_resize_hints(const clap_plugin_t* p, clap_gui_resize_hints_t* hints) { (void)p; (void)hints; return false; }
static bool gui_adjust_size(const clap_plugin_t* p, uint32_t* w, uint32_t* h) { (void)p; (void)w; (void)h; return true; }
static bool gui_set_size(const clap_plugin_t* p, uint32_t w, uint32_t h) { (void)p; (void)w; (void)h; return true; }
static bool gui_set_parent(const clap_plugin_t* p, const clap_window_t* window) {
  test_plugin_t* t = (test_plugin_t*)p->plugin_data;
  if (!t->dpy || strcmp(window->api, CLAP_WINDOW_API_X11)) return false;
  t->child = XCreateSimpleWindow(t->dpy, (Window)window->x11, 0, 0, 320, 200, 0, 0, 0x336699);
  XStoreName(t->dpy, t->child, "rigorous-test-clap-view");
  XMapWindow(t->dpy, t->child);
  XSync(t->dpy, False);
  return true;
}
static bool gui_set_transient(const clap_plugin_t* p, const clap_window_t* window) { (void)p; (void)window; return false; }
static void gui_suggest_title(const clap_plugin_t* p, const char* title) { (void)p; (void)title; }
static bool gui_show(const clap_plugin_t* p) { (void)p; return true; }
static bool gui_hide(const clap_plugin_t* p) { (void)p; return true; }
static const clap_plugin_gui_t gui_ext = {gui_is_api_supported, gui_get_preferred_api, gui_create, gui_destroy, gui_set_scale, gui_get_size,
                                          gui_can_resize, gui_get_resize_hints, gui_adjust_size, gui_set_size, gui_set_parent, gui_set_transient,
                                          gui_suggest_title, gui_show, gui_hide};
#endif

static bool plugin_init(const clap_plugin_t* p) {
#ifdef __linux__
  test_plugin_t* t = (test_plugin_t*)p->plugin_data;
  t->host_timer = (const clap_host_timer_support_t*)t->host->get_extension(t->host, CLAP_EXT_TIMER_SUPPORT);
  t->host_fd = (const clap_host_posix_fd_support_t*)t->host->get_extension(t->host, CLAP_EXT_POSIX_FD_SUPPORT);
  t->pipe_fd[0] = t->pipe_fd[1] = -1;
#endif
  (void)p;
  return true;
}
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
#ifdef __linux__
  if (!strcmp(id, CLAP_EXT_GUI)) return &gui_ext;
  if (!strcmp(id, CLAP_EXT_TIMER_SUPPORT)) return &timer_ext;
  if (!strcmp(id, CLAP_EXT_POSIX_FD_SUPPORT)) return &fd_ext;
#endif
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
