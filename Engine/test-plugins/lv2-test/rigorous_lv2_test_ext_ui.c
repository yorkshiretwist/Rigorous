// The "external" window of the LV2 test plugin (the KXStudio external-ui extension): there is no real window, only the table of functions
// a host calls. It counts show, run and hide calls and writes them to the file named by the environment variable RIGOROUS_TEST_TICKS
// (plus ".ext"), and after its 10th run it reports that its window was closed, so the tests can see the host handles both directions.
#include <lv2/core/lv2.h>
#include <lv2/ui/ui.h>
#include <stdio.h>
#include <stdlib.h>
#include <string.h>

typedef struct LV2_External_UI_Widget {
  void (*run)(struct LV2_External_UI_Widget*);
  void (*show)(struct LV2_External_UI_Widget*);
  void (*hide)(struct LV2_External_UI_Widget*);
} LV2_External_UI_Widget;
typedef struct LV2_External_UI_Host {
  void (*ui_closed)(LV2UI_Controller controller);
  const char* plugin_human_id;
} LV2_External_UI_Host;

typedef struct {
  LV2_External_UI_Widget widget;  // first, so the widget pointer is the instance pointer
  const LV2_External_UI_Host* host;
  LV2UI_Controller controller;
  int shows, runs, hides, events;
  int closed;
} Ui;

static void report(Ui* u) {
  const char* base = getenv("RIGOROUS_TEST_TICKS");
  if (!base) return;
  char path[1024];
  snprintf(path, sizeof path, "%s.ext", base);
  FILE* f = fopen(path, "w");
  if (!f) return;
  fprintf(f, "%d %d %d %d\n", u->shows, u->runs, u->hides, u->events);
  fclose(f);
}
static void w_show(LV2_External_UI_Widget* w) { Ui* u = (Ui*)w; u->shows++; report(u); }
static void w_hide(LV2_External_UI_Widget* w) { Ui* u = (Ui*)w; u->hides++; report(u); }
static void w_run(LV2_External_UI_Widget* w) {
  Ui* u = (Ui*)w;
  u->runs++;
  if (u->runs == 10 && !u->closed) { u->closed = 1; report(u); if (u->host && u->host->ui_closed) u->host->ui_closed(u->controller); }
}

static LV2UI_Handle instantiate(const LV2UI_Descriptor* d, const char* plugin_uri, const char* bundle, LV2UI_Write_Function write,
                                LV2UI_Controller controller, LV2UI_Widget* widget, const LV2_Feature* const* features) {
  (void)d; (void)plugin_uri; (void)bundle; (void)write;
  const LV2_External_UI_Host* host = NULL;
  for (int i = 0; features[i]; i++)
    if (!strcmp(features[i]->URI, "http://kxstudio.sf.net/ns/lv2ext/external-ui#Host")) host = (const LV2_External_UI_Host*)features[i]->data;
  if (!host) return NULL;
  Ui* u = (Ui*)calloc(1, sizeof *u);
  u->widget.run = w_run; u->widget.show = w_show; u->widget.hide = w_hide;
  u->host = host; u->controller = controller;
  *widget = (LV2UI_Widget)&u->widget;
  return u;
}
static void cleanup(LV2UI_Handle h) { free(h); }
static void port_event(LV2UI_Handle h, uint32_t port, uint32_t size, uint32_t protocol, const void* buffer) {
  Ui* u = (Ui*)h;
  (void)buffer;
  if (port == 2 && protocol == 0 && size == sizeof(float)) { u->events++; report(u); }
}

static const LV2UI_Descriptor descriptor = {"urn:rigorous:test:lv2:extui", instantiate, cleanup, port_event, NULL};
LV2_SYMBOL_EXPORT const LV2UI_Descriptor* lv2ui_descriptor(uint32_t index) { return index == 0 ? &descriptor : NULL; }
