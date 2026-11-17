// A plugin-window helper for LV2 plugins whose window uses GTK (built twice: rigorous-lv2-ui-gtk2 and rigorous-lv2-ui-gtk3).
// The engine starts it, tells it which window library to load (BR_OPEN) and which X11 window to put the plugin's window into, then
// passes values and messages back and forth. See lv2_ui_bridge.h for the messages. It is not meant to be started by hand.
#include <dlfcn.h>
#include <errno.h>
#include <poll.h>
#include <signal.h>
#include <stdint.h>
#include <stdio.h>
#include <stdlib.h>
#include <string.h>
#include <sys/prctl.h>
#include <unistd.h>

#include <gtk/gtk.h>
#if GTK_MAJOR_VERSION >= 3
#include <gtk/gtkx.h>
#endif
#include <lv2/core/lv2.h>
#include <lv2/options/options.h>
#include <lv2/parameters/parameters.h>
#include <lv2/ui/ui.h>
#include <lv2/urid/urid.h>

#include "lv2_ui_bridge.h"

#if GTK_MAJOR_VERSION >= 3
#define LV2_GTK_UI_TYPE LV2_UI__Gtk3UI
#else
#define LV2_GTK_UI_TYPE LV2_UI__GtkUI
#endif

// ---------------------------------------------------------------- messages
typedef struct Msg { uint32_t type, len; uint8_t* data; struct Msg* next; } Msg;

static uint8_t* g_in;
static size_t g_inLen, g_inCap;
static Msg *g_qHead, *g_qTail;  // frames that arrived while a reply was awaited
static GMainLoop* g_loop;

static void die(const char* why) { fprintf(stderr, "[lv2-ui] %s\n", why); _exit(1); }

static void write_all(const void* p, size_t n) {
  const uint8_t* b = (const uint8_t*)p;
  while (n) {
    ssize_t k = write(1, b, n);
    if (k < 0) { if (errno == EINTR) continue; _exit(0); }  // the engine has gone
    b += k; n -= (size_t)k;
  }
}

typedef struct { uint8_t* d; size_t n, cap; } Buf;
static void buf_bytes(Buf* b, const void* p, size_t n) {
  if (b->n + n > b->cap) { b->cap = (b->n + n) * 2 + 64; b->d = (uint8_t*)realloc(b->d, b->cap); if (!b->d) die("out of memory"); }
  if (n) memcpy(b->d + b->n, p, n);
  b->n += n;
}
static void buf_u32(Buf* b, uint32_t v) { buf_bytes(b, &v, 4); }
static void buf_str(Buf* b, const char* s) { uint32_t n = (uint32_t)strlen(s); buf_u32(b, n); buf_bytes(b, s, n); }
static void send_buf(uint32_t type, Buf* b) {
  uint32_t hdr[2] = {(uint32_t)b->n, type};
  write_all(hdr, 8);
  write_all(b->d, b->n);
  free(b->d);
  b->d = NULL; b->n = b->cap = 0;
}
static void send_failed(const char* why) { Buf b = {0}; buf_str(&b, why); send_buf(BR_FAILED, &b); }

// Reads what is available (waiting for it when `block`). The engine closing the pipe ends the program.
static void fill(int block) {
  struct pollfd p = {0, POLLIN, 0};
  if (poll(&p, 1, block ? -1 : 0) <= 0) return;
  if (g_inCap - g_inLen < 65536) { g_inCap = g_inCap * 2 + 65536; g_in = (uint8_t*)realloc(g_in, g_inCap); if (!g_in) die("out of memory"); }
  ssize_t k = read(0, g_in + g_inLen, g_inCap - g_inLen);
  if (k == 0) _exit(0);
  if (k < 0) { if (errno == EINTR || errno == EAGAIN) return; _exit(0); }
  g_inLen += (size_t)k;
}
static int pop_frame(Msg* m) {
  uint32_t len, type;
  if (g_inLen < 8) return 0;
  memcpy(&len, g_in, 4); memcpy(&type, g_in + 4, 4);
  if (g_inLen < 8 + (size_t)len) return 0;
  m->type = type; m->len = len; m->next = NULL;
  m->data = (uint8_t*)malloc(len ? len : 1);
  memcpy(m->data, g_in + 8, len);
  memmove(g_in, g_in + 8 + len, g_inLen - 8 - len);
  g_inLen -= 8 + len;
  return 1;
}
static void enqueue(Msg* m) {
  Msg* c = (Msg*)malloc(sizeof *c);
  *c = *m;
  if (g_qTail) g_qTail->next = c; else g_qHead = c;
  g_qTail = c;
}
// Waits for a message of `type`; anything else that arrives meanwhile is kept for later.
static Msg wait_for(uint32_t type) {
  for (;;) {
    Msg m;
    while (pop_frame(&m)) { if (m.type == type) return m; enqueue(&m); }
    fill(1);
  }
}

// Reading a frame's payload.
typedef struct { const uint8_t* p; size_t left; } Rd;
static uint32_t rd_u32(Rd* r) { uint32_t v = 0; if (r->left >= 4) { memcpy(&v, r->p, 4); r->p += 4; r->left -= 4; } else r->left = 0; return v; }
static uint64_t rd_u64(Rd* r) { uint64_t v = 0; if (r->left >= 8) { memcpy(&v, r->p, 8); r->p += 8; r->left -= 8; } else r->left = 0; return v; }
static float rd_f32(Rd* r) { float v = 0; if (r->left >= 4) { memcpy(&v, r->p, 4); r->p += 4; r->left -= 4; } else r->left = 0; return v; }
static char* rd_str(Rd* r) {
  uint32_t n = rd_u32(r);
  if (n > r->left) n = (uint32_t)r->left;
  char* s = (char*)malloc(n + 1);
  memcpy(s, r->p, n); s[n] = 0;
  r->p += n; r->left -= n;
  return s;
}

// ---------------------------------------------------------------- URIDs: the engine owns the table (the plugin's DSP uses the same numbers)
typedef struct { char* uri; uint32_t id; } UriId;
static UriId g_uris[512];
static int g_nUris;

static LV2_URID map_uri(LV2_URID_Map_Handle h, const char* uri) {
  (void)h;
  for (int i = 0; i < g_nUris; i++) if (!strcmp(g_uris[i].uri, uri)) return g_uris[i].id;
  Buf b = {0};
  buf_str(&b, uri);
  send_buf(BR_MAP, &b);
  Msg m = wait_for(BR_MAP_REPLY);
  Rd r = {m.data, m.len};
  uint32_t id = rd_u32(&r);
  free(m.data);
  if (g_nUris < 512) { g_uris[g_nUris].uri = strdup(uri); g_uris[g_nUris].id = id; g_nUris++; }
  return id;
}
static const char* unmap_uri(LV2_URID_Unmap_Handle h, LV2_URID id) {
  (void)h;
  for (int i = 0; i < g_nUris; i++) if (g_uris[i].id == id) return g_uris[i].uri;
  Buf b = {0};
  buf_u32(&b, id);
  send_buf(BR_UNMAP, &b);
  Msg m = wait_for(BR_UNMAP_REPLY);
  Rd r = {m.data, m.len};
  char* s = rd_str(&r);
  free(m.data);
  if (!*s) { free(s); return NULL; }
  if (g_nUris < 512) { g_uris[g_nUris].uri = s; g_uris[g_nUris].id = id; g_nUris++; }
  return s;
}

// ---------------------------------------------------------------- the window
static void* g_lib;
static const LV2UI_Descriptor* g_desc;
static LV2UI_Handle g_ui;
static GtkWidget* g_plug;
static const LV2UI_Resize* g_resizeExt;
static char** g_ports;
static uint32_t g_nPorts;
static float g_sampleRate = 48000.f, g_updateRate = 30.f, g_scale = 1.f;

static void ui_write(LV2UI_Controller c, uint32_t index, uint32_t size, uint32_t protocol, const void* buffer) {
  (void)c;
  Buf b = {0};
  buf_u32(&b, index); buf_u32(&b, size); buf_u32(&b, protocol);
  buf_bytes(&b, buffer, size);
  send_buf(BR_WRITE, &b);
}
static int ui_resize_cb(LV2UI_Feature_Handle h, int w, int hh) {
  (void)h;
  Buf b = {0};
  buf_u32(&b, (uint32_t)w); buf_u32(&b, (uint32_t)hh);
  send_buf(BR_RESIZE_REQ, &b);
  return 0;
}
static uint32_t ui_port_index(LV2UI_Feature_Handle h, const char* symbol) {
  (void)h;
  for (uint32_t i = 0; i < g_nPorts; i++) if (!strcmp(g_ports[i], symbol)) return i;
  return LV2UI_INVALID_PORT_INDEX;
}

static void do_open(Msg* m) {
  Rd r = {m->data, m->len};
  uint64_t parent = rd_u64(&r);
  g_sampleRate = rd_f32(&r);
  char* binary = rd_str(&r);
  char* uiUri = rd_str(&r);
  char* pluginUri = rd_str(&r);
  char* bundle = rd_str(&r);
  g_nPorts = rd_u32(&r);
  if (g_nPorts > 4096) g_nPorts = 4096;
  g_ports = (char**)calloc(g_nPorts + 1, sizeof(char*));
  for (uint32_t i = 0; i < g_nPorts; i++) g_ports[i] = rd_str(&r);

#if GTK_MAJOR_VERSION >= 3
  gdk_set_allowed_backends("x11");  // GtkPlug works only on X11 (also under Wayland, through XWayland)
#endif
  int argc = 1;
  char arg0[] = "rigorous-lv2-ui";
  char* argv_[] = {arg0, NULL};
  char** argv = argv_;
  if (!gtk_init_check(&argc, &argv)) { send_failed("could not open the X11 display"); _exit(1); }

  g_lib = dlopen(binary, RTLD_NOW | RTLD_LOCAL);
  if (!g_lib) { char why[600]; snprintf(why, sizeof why, "could not load the window library: %s", dlerror()); send_failed(why); _exit(1); }
  LV2UI_DescriptorFunction fn = (LV2UI_DescriptorFunction)dlsym(g_lib, "lv2ui_descriptor");
  for (uint32_t i = 0; fn && (g_desc = fn(i)); i++) if (!strcmp(g_desc->URI, uiUri)) break;
  if (!g_desc) { send_failed("the window library does not contain the window"); _exit(1); }

  static LV2_URID_Map map = {NULL, map_uri};
  static LV2_URID_Unmap unmap = {NULL, unmap_uri};
  static LV2UI_Port_Map portMap = {NULL, ui_port_index};
  static LV2UI_Resize resize = {NULL, ui_resize_cb};
  LV2_Options_Option options[] = {
      {LV2_OPTIONS_INSTANCE, 0, map_uri(NULL, LV2_PARAMETERS__sampleRate), sizeof(float), map_uri(NULL, "http://lv2plug.in/ns/ext/atom#Float"), &g_sampleRate},
      {LV2_OPTIONS_INSTANCE, 0, map_uri(NULL, LV2_UI__updateRate), sizeof(float), map_uri(NULL, "http://lv2plug.in/ns/ext/atom#Float"), &g_updateRate},
      {LV2_OPTIONS_INSTANCE, 0, map_uri(NULL, LV2_UI__scaleFactor), sizeof(float), map_uri(NULL, "http://lv2plug.in/ns/ext/atom#Float"), &g_scale},
      {LV2_OPTIONS_INSTANCE, 0, 0, 0, 0, NULL}};
  LV2_Feature fMap = {LV2_URID__map, &map}, fUnmap = {LV2_URID__unmap, &unmap}, fPort = {LV2_UI__portMap, &portMap},
              fResize = {LV2_UI__resize, &resize}, fOpt = {LV2_OPTIONS__options, options};
  const LV2_Feature* feats[] = {&fMap, &fUnmap, &fPort, &fResize, &fOpt, NULL};

  LV2UI_Widget widget = NULL;
  g_ui = g_desc->instantiate(g_desc, pluginUri, bundle, ui_write, NULL, &widget, feats);
  if (!g_ui || !widget) { send_failed("the plugin's window did not start (it may need a host feature Rigorous does not provide)"); _exit(1); }
  if (g_desc->extension_data) g_resizeExt = (const LV2UI_Resize*)g_desc->extension_data(LV2_UI__resize);

  g_plug = gtk_plug_new((unsigned long)parent);
  gtk_container_add(GTK_CONTAINER(g_plug), (GtkWidget*)widget);
  gtk_widget_show_all(g_plug);
  gtk_widget_realize(g_plug);
  int w = 0, h = 0;
#if GTK_MAJOR_VERSION >= 3
  GtkRequisition minr, natr;
  gtk_widget_get_preferred_size((GtkWidget*)widget, &minr, &natr);
  w = natr.width; h = natr.height;
#else
  GtkRequisition req;
  gtk_widget_size_request((GtkWidget*)widget, &req);
  w = req.width; h = req.height;
#endif
  if (w < 1) w = 400;
  if (h < 1) h = 300;
  uint64_t xid = (uint64_t)gtk_plug_get_id(GTK_PLUG(g_plug));
  Buf b = {0};
  buf_u32(&b, (uint32_t)w); buf_u32(&b, (uint32_t)h); buf_bytes(&b, &xid, 8);
  send_buf(BR_OPENED, &b);
  free(binary); free(uiUri); free(pluginUri); free(bundle);
}

static void handle(Msg* m) {
  Rd r = {m->data, m->len};
  switch (m->type) {
    case BR_OPEN: do_open(m); break;
    case BR_PORT_EVENT: {
      uint32_t index = rd_u32(&r), size = rd_u32(&r), protocol = rd_u32(&r);
      if (g_ui && g_desc && g_desc->port_event && size <= r.left) g_desc->port_event(g_ui, index, size, protocol, r.p);
      break;
    }
    case BR_RESIZE: {
      uint32_t w = rd_u32(&r), h = rd_u32(&r);
      if (g_ui && g_resizeExt && g_resizeExt->ui_resize) g_resizeExt->ui_resize(g_ui, (int)w, (int)h);
      break;
    }
    case BR_CLOSE:
      if (g_ui && g_desc && g_desc->cleanup) g_desc->cleanup(g_ui);
      _exit(0);
    default: break;  // a reply nobody waits for
  }
}

static void pump(void) {
  Msg m;
  while (g_qHead) { Msg* q = g_qHead; g_qHead = q->next; if (!g_qHead) g_qTail = NULL; handle(q); free(q->data); free(q); }
  while (pop_frame(&m)) { handle(&m); free(m.data); }
}

static gboolean on_stdin(GIOChannel* src, GIOCondition cond, gpointer data) {
  (void)src; (void)data;
  if (cond & (G_IO_HUP | G_IO_ERR)) _exit(0);
  fill(0);
  pump();
  return TRUE;
}

int main(void) {
  prctl(PR_SET_PDEATHSIG, SIGTERM);  // never outlive the engine
  g_loop = g_main_loop_new(NULL, FALSE);
  GIOChannel* ch = g_io_channel_unix_new(0);
  g_io_add_watch(ch, (GIOCondition)(G_IO_IN | G_IO_HUP | G_IO_ERR), on_stdin, NULL);
  g_main_loop_run(g_loop);
  return 0;
}
