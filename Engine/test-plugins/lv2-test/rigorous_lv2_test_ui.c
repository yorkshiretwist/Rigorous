// The X11 window of the LV2 test plugin: a coloured child window. On its first idle call it writes the gain control (to test that
// changes made in a plugin window reach the host); it counts idle calls and port events and writes both to the file named by the
// environment variable RIGOROUS_TEST_TICKS (plus ".lv2"), so the tests can see the host drives it.
#include <X11/Xlib.h>
#include <lv2/core/lv2.h>
#include <lv2/ui/ui.h>
#include <stdio.h>
#include <stdlib.h>
#include <string.h>

typedef struct {
  Display* dpy;
  Window win;
  LV2UI_Write_Function write;
  LV2UI_Controller controller;
  int idles, events;
  float last_gain;
} Ui;

static void report(Ui* u) {
  const char* base = getenv("RIGOROUS_TEST_TICKS");
  if (!base) return;
  char path[1024];
  snprintf(path, sizeof path, "%s.lv2", base);
  FILE* f = fopen(path, "w");
  if (!f) return;
  fprintf(f, "%d %d %g\n", u->idles, u->events, (double)u->last_gain);
  fclose(f);
}

static LV2UI_Handle instantiate(const LV2UI_Descriptor* d, const char* plugin_uri, const char* bundle, LV2UI_Write_Function write,
                                LV2UI_Controller controller, LV2UI_Widget* widget, const LV2_Feature* const* features) {
  (void)d; (void)plugin_uri; (void)bundle;
  Window parent = 0;
  for (int i = 0; features[i]; i++) if (!strcmp(features[i]->URI, LV2_UI__parent)) parent = (Window)(unsigned long)features[i]->data;
  if (!parent) return NULL;
  Ui* u = (Ui*)calloc(1, sizeof *u);
  u->dpy = XOpenDisplay(NULL);
  if (!u->dpy) { free(u); return NULL; }
  u->write = write; u->controller = controller;
  u->win = XCreateSimpleWindow(u->dpy, parent, 0, 0, 320, 200, 0, 0, 0x339966);
  XStoreName(u->dpy, u->win, "rigorous-test-lv2-view");
  XMapWindow(u->dpy, u->win);
  XSync(u->dpy, False);
  *widget = (LV2UI_Widget)(unsigned long)u->win;
  return u;
}
static void cleanup(LV2UI_Handle h) {
  Ui* u = (Ui*)h;
  if (u->dpy) { XDestroyWindow(u->dpy, u->win); XCloseDisplay(u->dpy); }
  free(u);
}
static void port_event(LV2UI_Handle h, uint32_t port, uint32_t size, uint32_t protocol, const void* buffer) {
  Ui* u = (Ui*)h;
  if (port == 2 && protocol == 0 && size == sizeof(float)) { u->last_gain = *(const float*)buffer; u->events++; report(u); }
}
static int idle(LV2UI_Handle h) {
  Ui* u = (Ui*)h;
  if (u->idles++ == 0) { float g = 0.5f; u->write(u->controller, 2, sizeof g, 0, &g); }
  if (u->idles % 5 == 0) report(u);
  return 0;
}
static const LV2UI_Idle_Interface idle_iface = {idle};
static const void* extension_data(const char* uri) { return !strcmp(uri, LV2_UI__idleInterface) ? &idle_iface : NULL; }

static const LV2UI_Descriptor descriptor = {"urn:rigorous:test:lv2:ui", instantiate, cleanup, port_event, extension_data};
LV2_SYMBOL_EXPORT const LV2UI_Descriptor* lv2ui_descriptor(uint32_t index) { return index == 0 ? &descriptor : NULL; }
