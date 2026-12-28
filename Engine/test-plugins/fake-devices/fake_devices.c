// A pretend USB audio and MIDI interface for the reconnect test (tests/engine-reconnect.mjs, Linux). It stands in for two libraries:
//   libjack            Rigorous loads "libjack.so.0" when JACK is used, so LD_LIBRARY_PATH points at this file's folder
//   the ALSA sequencer LD_PRELOAD puts these functions in front of the real libasound's
// The behaviour is that of PipeWire's JACK when an interface drops out: its ports vanish and come back under the same names with new
// ids, and the programs that were connected to them keep being called, connected to nothing.
//
// The file named by FAKE_CTL says what is happening, as "key value" lines, and is read again all the time:
//   device 0|1     the interface is unplugged / plugged in        server 0|1   the JACK server is stopped / running
//   frozen 0|1     the server stops calling                       period N     frames in a block
//   midi N HHHHHH  a MIDI message from the interface; each new N sends one
// What the interface hears is written to "<FAKE_CTL>.out": "cycles <n> peak <of the last 100 ms> links <n>".
#define _GNU_SOURCE
#include <alsa/asoundlib.h>
#include <fcntl.h>
#include <math.h>
#include <poll.h>
#include <pthread.h>
#include <stdint.h>
#include <stdio.h>
#include <stdlib.h>
#include <string.h>
#include <time.h>
#include <unistd.h>

#define RATE 48000
#define MAXBUF 8192
#define DEV "EIE Analog Stereo"

static pthread_mutex_t mx = PTHREAD_MUTEX_INITIALIZER;
static int device = 1, server = 1, frozen = 0, period = 512, generation = 1, midi_seq = 0;

// ---------------------------------------------------------------- JACK
typedef struct { char name[96]; int input, device, gen, links; uint64_t uuid; float buf[MAXBUF]; } port_t;
typedef struct {
  char name[64];
  int (*process)(uint32_t, void*); void* parg;
  void (*shutdown)(void*); void* sarg;
  int active;
} client_t;
static client_t* clients[32];
static port_t* ports[128];
static struct { port_t *from, *to; } links[128];
static pthread_mutex_t cycle_mx = PTHREAD_MUTEX_INITIALIZER;  // held while a client is being called

static port_t* add_port(const char* name, int input, int dev) {
  for (int i = 0; i < 128; i++) if (!ports[i]) {
    port_t* p = calloc(1, sizeof *p);
    static uint64_t next = 100;
    snprintf(p->name, sizeof p->name, "%s", name);
    p->input = input; p->device = dev; p->uuid = next++;
    return ports[i] = p;
  }
  return NULL;
}
static void drop_port(port_t* p) {  // the memory is kept: a caller may still hold the pointer
  for (int i = 0; i < 128; i++) { if (ports[i] == p) ports[i] = NULL; if (links[i].from == p || links[i].to == p) links[i].from = links[i].to = NULL; }
}
static void device_ports(int on) {
  if (!on) { for (int i = 0; i < 128; i++) if (ports[i] && ports[i]->device) drop_port(ports[i]); return; }
  add_port(DEV ":playback_FL", 1, 1); add_port(DEV ":playback_FR", 1, 1);
  add_port(DEV ":capture_FL", 0, 1); add_port(DEV ":capture_FR", 0, 1);
}

// ---------------------------------------------------------------- ALSA sequencer
typedef struct { int id, fds[2], dir, watch, listens, sends, gen; char name[64]; snd_seq_event_t ev; } seq_t;
static seq_t* seqs[64];
static void seq_send(seq_t* s, const snd_seq_event_t* e) { if (write(s->fds[1], e, sizeof *e) < 0) { /* full */ } }
static void announce(int type) {
  snd_seq_event_t e; memset(&e, 0, sizeof e);
  e.type = (unsigned char)type; e.data.addr.client = 24; e.data.addr.port = 0;
  for (int i = 0; i < 64; i++) if (seqs[i] && seqs[i]->watch) seq_send(seqs[i], &e);
}
int snd_seq_open(snd_seq_t** h, const char* n, int streams, int mode) {
  (void)n; (void)streams; (void)mode;
  pthread_mutex_lock(&mx);
  for (int i = 0; i < 64; i++) if (!seqs[i]) {
    seq_t* s = calloc(1, sizeof *s);
    s->id = 128 + i;
    if (pipe2(s->fds, O_NONBLOCK | O_CLOEXEC)) break;
    seqs[i] = s; *h = (snd_seq_t*)s;
    pthread_mutex_unlock(&mx);
    return 0;
  }
  pthread_mutex_unlock(&mx);
  return -ENOENT;
}
int snd_seq_close(snd_seq_t* h) {
  seq_t* s = (seq_t*)h;
  pthread_mutex_lock(&mx);
  seqs[s->id - 128] = NULL; close(s->fds[0]); close(s->fds[1]); free(s);
  pthread_mutex_unlock(&mx);
  return 0;
}
int snd_seq_set_client_name(snd_seq_t* h, const char* n) { snprintf(((seq_t*)h)->name, 64, "%s", n); return 0; }
int snd_seq_client_id(snd_seq_t* h) { return ((seq_t*)h)->id; }
int snd_seq_query_next_client(snd_seq_t* h, snd_seq_client_info_t* c) {
  (void)h;
  if (device && snd_seq_client_info_get_client(c) < 24) { snd_seq_client_info_set_client(c, 24); snd_seq_client_info_set_name(c, "EIE"); return 0; }
  return -ENOENT;
}
int snd_seq_get_any_client_info(snd_seq_t* h, int id, snd_seq_client_info_t* c) { (void)h; snd_seq_client_info_set_client(c, id); snd_seq_client_info_set_name(c, "EIE"); return 0; }
int snd_seq_query_next_port(snd_seq_t* h, snd_seq_port_info_t* p) {
  (void)h;
  if (!device || snd_seq_port_info_get_client(p) != 24 || snd_seq_port_info_get_port(p) != 255) return -ENOENT;  // (-1, "before the first", is kept in a byte)
  snd_seq_port_info_set_port(p, 0); snd_seq_port_info_set_name(p, "EIE MIDI 1");
  snd_seq_port_info_set_type(p, SND_SEQ_PORT_TYPE_MIDI_GENERIC | SND_SEQ_PORT_TYPE_HARDWARE);
  snd_seq_port_info_set_capability(p, SND_SEQ_PORT_CAP_READ | SND_SEQ_PORT_CAP_SUBS_READ | SND_SEQ_PORT_CAP_WRITE | SND_SEQ_PORT_CAP_SUBS_WRITE);
  return 0;
}
int snd_seq_create_port(snd_seq_t* h, snd_seq_port_info_t* p) { snd_seq_port_info_set_client(p, ((seq_t*)h)->id); snd_seq_port_info_set_port(p, 0); return 0; }
int snd_seq_create_simple_port(snd_seq_t* h, const char* n, unsigned c, unsigned t) { (void)h; (void)n; (void)c; (void)t; return 0; }
int snd_seq_delete_port(snd_seq_t* h, int p) { (void)h; (void)p; return 0; }
int snd_seq_connect_from(snd_seq_t* h, int me, int client, int port) { (void)me; if (client == 0 && port == 1) ((seq_t*)h)->watch = 1; return 0; }
int snd_seq_subscribe_port(snd_seq_t* h, snd_seq_port_subscribe_t* s) {
  int r = -EINVAL;
  pthread_mutex_lock(&mx);
  if (device) { r = 0; if (snd_seq_port_subscribe_get_sender(s)->client == 24) ((seq_t*)h)->listens = 1; else ((seq_t*)h)->sends = 1; }
  pthread_mutex_unlock(&mx);
  return r;
}
int snd_seq_unsubscribe_port(snd_seq_t* h, snd_seq_port_subscribe_t* s) { (void)s; ((seq_t*)h)->listens = ((seq_t*)h)->sends = 0; return 0; }
int snd_seq_event_input_pending(snd_seq_t* h, int fetch) { (void)fetch; struct pollfd p = {((seq_t*)h)->fds[0], POLLIN, 0}; return poll(&p, 1, 0) > 0; }
int snd_seq_event_input(snd_seq_t* h, snd_seq_event_t** e) {
  seq_t* s = (seq_t*)h;
  if (read(s->fds[0], &s->ev, sizeof s->ev) != sizeof s->ev) { *e = NULL; return -EAGAIN; }
  *e = &s->ev;
  return 1;
}
int snd_seq_free_event(snd_seq_event_t* e) { (void)e; return 0; }
int snd_seq_poll_descriptors_count(snd_seq_t* h, short ev) { (void)h; (void)ev; return 1; }
int snd_seq_poll_descriptors(snd_seq_t* h, struct pollfd* p, unsigned n, short ev) { (void)n; p->fd = ((seq_t*)h)->fds[0]; p->events = ev; p->revents = 0; return 1; }
int snd_seq_alloc_named_queue(snd_seq_t* h, const char* n) { (void)h; (void)n; return 0; }
int snd_seq_free_queue(snd_seq_t* h, int q) { (void)h; (void)q; return 0; }
int snd_seq_set_queue_tempo(snd_seq_t* h, int q, snd_seq_queue_tempo_t* t) { (void)h; (void)q; (void)t; return 0; }
int snd_seq_control_queue(snd_seq_t* h, int q, int t, int v, snd_seq_event_t* e) { (void)h; (void)q; (void)t; (void)v; (void)e; return 0; }
int snd_seq_drain_output(snd_seq_t* h) { (void)h; return 0; }
int snd_seq_event_output(snd_seq_t* h, snd_seq_event_t* e) { (void)h; (void)e; return 0; }

static void midi_in(unsigned v) {
  snd_seq_event_t e; memset(&e, 0, sizeof e);
  unsigned st = v >> 16 & 0xF0, ch = v >> 16 & 0x0F, d1 = v >> 8 & 0x7F, d2 = v & 0x7F;
  if (st == 0x90 || st == 0x80) { e.type = st == 0x90 ? SND_SEQ_EVENT_NOTEON : SND_SEQ_EVENT_NOTEOFF; e.data.note.channel = (unsigned char)ch; e.data.note.note = (unsigned char)d1; e.data.note.velocity = (unsigned char)d2; }
  else { e.type = SND_SEQ_EVENT_CONTROLLER; e.data.control.channel = (unsigned char)ch; e.data.control.param = d1; e.data.control.value = (int)d2; }
  for (int i = 0; i < 64; i++) if (seqs[i] && seqs[i]->listens) seq_send(seqs[i], &e);
}

// ---------------------------------------------------------------- the pretend world
static void read_ctl(void) {
  const char* path = getenv("FAKE_CTL");
  FILE* f = path ? fopen(path, "r") : NULL;
  if (!f) return;
  int d = device, sv = server, n; char key[16]; unsigned v;
  pthread_mutex_lock(&mx);
  while (fscanf(f, "%15s %d", key, &n) == 2) {
    if (!strcmp(key, "device")) d = n;
    else if (!strcmp(key, "server")) sv = n;
    else if (!strcmp(key, "frozen")) frozen = n;
    else if (!strcmp(key, "period")) period = n;
    else if (!strcmp(key, "midi")) { if (fscanf(f, "%x", &v) == 1 && n != midi_seq) { midi_seq = n; if (device) midi_in(v); } }
  }
  if (d != device) {
    device = d;
    device_ports(d);
    if (!d) for (int i = 0; i < 64; i++) if (seqs[i]) seqs[i]->listens = seqs[i]->sends = 0;
    announce(d ? SND_SEQ_EVENT_PORT_START : SND_SEQ_EVENT_PORT_EXIT);
  }
  client_t* tell[32]; int nt = 0;
  if (sv != server) { server = sv; if (!sv) for (int i = 0; i < 32; i++) if (clients[i] && clients[i]->shutdown && clients[i]->active) tell[nt++] = clients[i]; }
  pthread_mutex_unlock(&mx);
  fclose(f);
  for (int i = 0; i < nt; i++) tell[i]->shutdown(tell[i]->sarg);
}
static void* world(void* a) {
  (void)a;
  long cycles = 0; float peak = 0; struct timespec next; clock_gettime(CLOCK_MONOTONIC, &next);
  double ctlAt = 0, outAt = 0, t = 0;
  for (;;) {
    int n = period;
    t += (double)n / RATE;
    next.tv_nsec += (long)(1e9 * n / RATE); while (next.tv_nsec >= 1000000000L) { next.tv_nsec -= 1000000000L; next.tv_sec++; }
    clock_nanosleep(CLOCK_MONOTONIC, TIMER_ABSTIME, &next, NULL);
    if (t >= ctlAt) { ctlAt = t + 0.02; read_ctl(); }
    if (!server || frozen) continue;
    cycles++;
    pthread_mutex_lock(&cycle_mx);
    for (int i = 0; i < 32; i++) {
      client_t* c = clients[i];
      if (!c || !c->active || !c->process) continue;
      if (c->process((uint32_t)n, c->parg) != 0) c->active = 0;  // as jackd does with a client that fails
    }
    int nl = 0;
    pthread_mutex_lock(&mx);
    for (int i = 0; i < 128; i++) if (links[i].from) { nl++; if (links[i].to->device) for (int k = 0; k < n; k++) peak = fmaxf(peak, fabsf(links[i].from->buf[k])); }
    pthread_mutex_unlock(&mx);
    pthread_mutex_unlock(&cycle_mx);
    if (t >= outAt) {
      outAt = t + 0.1;
      char p[1024], q[1040]; snprintf(p, sizeof p, "%s.out", getenv("FAKE_CTL")); snprintf(q, sizeof q, "%s.tmp", p);
      FILE* f = fopen(q, "w");
      if (f) { fprintf(f, "cycles %ld peak %.4f links %d\n", cycles, peak, nl); fclose(f); rename(q, p); }
      peak = 0;
    }
  }
  return NULL;
}
__attribute__((constructor)) static void begin(void) {
  if (!getenv("FAKE_CTL")) return;
  // the same file is loaded twice (as libjack and as a preload) but is one library, so this runs once
  device_ports(1);
  pthread_t th; pthread_create(&th, NULL, world, NULL); pthread_detach(th);
}

// ---------------------------------------------------------------- the JACK calls Rigorous uses
void* jack_client_open(const char* name, int options, int* status, ...) {
  (void)options;
  if (!server) { if (status) *status = 0x11; return NULL; }
  pthread_mutex_lock(&mx);
  client_t* c = calloc(1, sizeof *c);
  snprintf(c->name, sizeof c->name, "%s", name);
  for (int i = 0; i < 32; i++) if (!clients[i]) { clients[i] = c; break; }
  pthread_mutex_unlock(&mx);
  return c;
}
int jack_deactivate(void* v) { client_t* c = v; pthread_mutex_lock(&cycle_mx); c->active = 0; pthread_mutex_unlock(&cycle_mx); return 0; }
int jack_client_close(void* v) {
  client_t* c = v;
  pthread_mutex_lock(&cycle_mx); pthread_mutex_lock(&mx);
  char own[80]; snprintf(own, sizeof own, "%s:", c->name);
  for (int i = 0; i < 128; i++) if (ports[i] && !strncmp(ports[i]->name, own, strlen(own))) drop_port(ports[i]);
  for (int i = 0; i < 32; i++) if (clients[i] == c) clients[i] = NULL;
  pthread_mutex_unlock(&mx); pthread_mutex_unlock(&cycle_mx);
  return 0;
}
int jack_activate(void* v) { ((client_t*)v)->active = 1; return 0; }
uint32_t jack_get_buffer_size(void* c) { (void)c; return (uint32_t)period; }
uint32_t jack_get_sample_rate(void* c) { (void)c; return RATE; }
void jack_on_shutdown(void* v, void (*cb)(void*), void* a) { ((client_t*)v)->shutdown = cb; ((client_t*)v)->sarg = a; }
int jack_set_process_callback(void* v, int (*cb)(uint32_t, void*), void* a) { ((client_t*)v)->process = cb; ((client_t*)v)->parg = a; return 0; }
int jack_set_xrun_callback(void* v, int (*cb)(void*), void* a) { (void)v; (void)cb; (void)a; return 0; }
void jack_set_error_function(void (*f)(const char*)) { (void)f; }
int jack_set_client_registration_callback(void* v, void (*cb)(const char*, int, void*), void* a) { (void)v; (void)cb; (void)a; return 0; }
void* jack_port_register(void* v, const char* n, const char* t, unsigned long fl, unsigned long sz) {
  (void)t; (void)sz; char full[96]; snprintf(full, sizeof full, "%s:%.30s", ((client_t*)v)->name, n);
  pthread_mutex_lock(&mx); port_t* p = add_port(full, (fl & 1) != 0, 0); pthread_mutex_unlock(&mx); return p;
}
int jack_port_unregister(void* c, void* p) { (void)c; pthread_mutex_lock(&mx); drop_port(p); pthread_mutex_unlock(&mx); return 0; }
void* jack_port_get_buffer(void* p, uint32_t n) { (void)n; return ((port_t*)p)->buf; }
const char* jack_port_name(const void* p) { return ((const port_t*)p)->name; }
uint64_t jack_port_uuid(const void* p) { return ((const port_t*)p)->uuid; }
uint32_t jack_port_get_latency(void* p) { (void)p; return 0; }
void jack_port_get_latency_range(void* p, int m, uint32_t* r) { (void)p; (void)m; r[0] = r[1] = 0; }
void* jack_port_by_name(void* c, const char* n) {
  (void)c; void* r = NULL;
  pthread_mutex_lock(&mx);
  for (int i = 0; i < 128; i++) if (ports[i] && !strcmp(ports[i]->name, n)) r = ports[i];
  pthread_mutex_unlock(&mx);
  return r;
}
const char** jack_get_ports(void* c, const char* pat, const char* type, unsigned long flags) {
  (void)c; (void)type;
  const char** l = calloc(129, sizeof *l); int n = 0;
  // the pattern is the device's name with regular-expression characters escaped; names here have none
  char want[128] = ""; if (pat) { int k = 0; for (; *pat && k < 127; pat++) if (*pat != '\\' && *pat != '^' && *pat != '(' && *pat != ')') want[k++] = *pat; want[k] = 0; }
  char* star = strchr(want, '*'); if (star) *(star > want && star[-1] == '.' ? star - 1 : star) = 0;
  pthread_mutex_lock(&mx);
  for (int i = 0; i < 128; i++) {
    if (!ports[i] || strncmp(ports[i]->name, want, strlen(want))) continue;
    if (((flags & 1) && !ports[i]->input) || ((flags & 2) && ports[i]->input)) continue;
    l[n++] = ports[i]->name;
  }
  pthread_mutex_unlock(&mx);
  if (!n) { free(l); return NULL; }
  return l;
}
int jack_connect(void* c, const char* from, const char* to) {
  port_t *a = jack_port_by_name(c, from), *b = jack_port_by_name(c, to);
  if (!a || !b) return -1;
  pthread_mutex_lock(&mx);
  for (int i = 0; i < 128; i++) if (!links[i].from) { links[i].from = a; links[i].to = b; break; }
  pthread_mutex_unlock(&mx);
  return 0;
}
