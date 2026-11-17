// The GTK window of the LV2 test plugin (built for GTK 3 and for GTK 2): a gain slider. Rigorous shows it through a helper program
// (rigorous-lv2-ui-gtk3 or -gtk2). Soon after it opens, the window moves the slider to 0.5 as if the user had, to test that changes
// made in the window reach the plugin; it counts the values it is sent and writes the count and the last value to the file named by
// the environment variable RIGOROUS_TEST_TICKS (plus ".gtk3" or ".gtk2").
#include <gtk/gtk.h>
#include <lv2/core/lv2.h>
#include <lv2/ui/ui.h>
#include <stdio.h>
#include <stdlib.h>
#include <string.h>

#if GTK_MAJOR_VERSION >= 3
#define UI_URI "urn:rigorous:test:lv2:gtk3ui"
#define SUFFIX ".gtk3"
#else
#define UI_URI "urn:rigorous:test:lv2:gtk2ui"
#define SUFFIX ".gtk2"
#endif

typedef struct {
  GtkWidget* scale;
  LV2UI_Write_Function write;
  LV2UI_Controller controller;
  int events, setting;
  float last;
  guint timer;
} Ui;

static void report(Ui* u) {
  const char* base = getenv("RIGOROUS_TEST_TICKS");
  if (!base) return;
  char path[1024];
  snprintf(path, sizeof path, "%s" SUFFIX, base);
  FILE* f = fopen(path, "w");
  if (!f) return;
  fprintf(f, "%d %g\n", u->events, (double)u->last);
  fclose(f);
}

static void on_changed(GtkRange* r, gpointer data) {
  Ui* u = (Ui*)data;
  if (u->setting) return;  // a value the host sent: not a change by the user
  float v = (float)gtk_range_get_value(r);
  u->write(u->controller, 2, sizeof v, 0, &v);
}
static gboolean user_moves_slider(gpointer data) {
  Ui* u = (Ui*)data;
  u->timer = 0;
  gtk_range_set_value(GTK_RANGE(u->scale), 0.5);
  return FALSE;
}

static LV2UI_Handle instantiate(const LV2UI_Descriptor* d, const char* plugin_uri, const char* bundle, LV2UI_Write_Function write,
                                LV2UI_Controller controller, LV2UI_Widget* widget, const LV2_Feature* const* features) {
  (void)d; (void)plugin_uri; (void)bundle; (void)features;
  Ui* u = (Ui*)calloc(1, sizeof *u);
  u->write = write; u->controller = controller;
#if GTK_MAJOR_VERSION >= 3
  u->scale = gtk_scale_new_with_range(GTK_ORIENTATION_HORIZONTAL, 0.0, 2.0, 0.01);
#else
  u->scale = gtk_hscale_new_with_range(0.0, 2.0, 0.01);
#endif
  gtk_range_set_value(GTK_RANGE(u->scale), 1.0);
  gtk_widget_set_size_request(u->scale, 300, 50);
  g_signal_connect(u->scale, "value-changed", G_CALLBACK(on_changed), u);
  u->timer = g_timeout_add(300, user_moves_slider, u);
  *widget = (LV2UI_Widget)u->scale;
  return u;
}
static void cleanup(LV2UI_Handle h) {
  Ui* u = (Ui*)h;
  if (u->timer) g_source_remove(u->timer);
  free(u);
}
static void port_event(LV2UI_Handle h, uint32_t port, uint32_t size, uint32_t protocol, const void* buffer) {
  Ui* u = (Ui*)h;
  if (port != 2 || protocol != 0 || size != sizeof(float)) return;
  u->setting = 1;
  gtk_range_set_value(GTK_RANGE(u->scale), (double)*(const float*)buffer);
  u->setting = 0;
  u->last = *(const float*)buffer;
  u->events++;
  report(u);
}
static const void* extension_data(const char* uri) { (void)uri; return NULL; }

static const LV2UI_Descriptor descriptor = {UI_URI, instantiate, cleanup, port_event, extension_data};
LV2_SYMBOL_EXPORT const LV2UI_Descriptor* lv2ui_descriptor(uint32_t index) { return index == 0 ? &descriptor : NULL; }
