// JACK without linking it: RtAudio's JACK driver calls the functions below, and each one is forwarded to the system's
// libjack, which is loaded the first time it is needed. A computer without JACK (or PipeWire's JACK library) then still starts
// Rigorous; the JACK driver just finds no server. (Linking libjack directly would stop the whole program from starting there.)
#include <jack/jack.h>
#include <dlfcn.h>
#include <initializer_list>
#include <cstdint>
#include <mutex>
#include <string>
#include <vector>
#include "jack_watch.hpp"

namespace {
void* jackLibrary() {
  static void* h = [] {
    for (const char* n : {"libjack.so.0", "libjack.so", "libjack64.so.0"})
      if (void* x = dlopen(n, RTLD_NOW | RTLD_LOCAL)) return x;
    return static_cast<void*>(nullptr);
  }();
  return h;
}
template <typename F>
F symbol(const char* name) {
  void* h = jackLibrary();
  return h ? reinterpret_cast<F>(dlsym(h, name)) : nullptr;
}

// The ports the open stream was connected to (see jack_watch.hpp). The lock is never taken by the audio thread.
struct Peer { std::string name; uint64_t uuid; };
std::mutex g_peerMx;
jack_client_t* g_peerClient = nullptr;
std::vector<Peer> g_peers;

// 0 when this JACK does not have port ids. PipeWire gives a port that comes back a new one.
uint64_t portUuid(const jack_port_t* p) {
  static auto fn = symbol<uint64_t (*)(const jack_port_t*)>("jack_port_uuid");
  return fn && p ? fn(p) : 0;
}
void addPeer(jack_client_t* c, const char* name) {
  jack_port_t* p = jack_port_by_name(c, name);
  std::lock_guard<std::mutex> l(g_peerMx);
  if (g_peerClient != c) { g_peerClient = c; g_peers.clear(); }
  g_peers.push_back({name, portUuid(p)});
}
}  // namespace

bool jackwatch::portLost(std::string& port) {
  std::lock_guard<std::mutex> l(g_peerMx);
  for (auto& e : g_peers) {
    jack_port_t* p = jack_port_by_name(g_peerClient, e.name.c_str());
    uint64_t id = portUuid(p);
    if (!p || (id && e.uuid && id != e.uuid)) { port = e.name; return true; }
  }
  return false;
}

#define JACK_FN(name) static auto fn = symbol<decltype(&name)>(#name)

extern "C" {

int jack_activate(jack_client_t* c) { JACK_FN(jack_activate); return fn ? fn(c) : -1; }
int jack_deactivate(jack_client_t* c) { JACK_FN(jack_deactivate); return fn ? fn(c) : -1; }

jack_client_t* jack_client_open(const char* name, jack_options_t options, jack_status_t* status, ...) {
  JACK_FN(jack_client_open);
  if (!fn) {
    if (status) *status = static_cast<jack_status_t>(JackFailure | JackServerFailed);
    return nullptr;
  }
  return fn(name, options, status);
}
int jack_client_close(jack_client_t* c) {
  JACK_FN(jack_client_close);
  { std::lock_guard<std::mutex> l(g_peerMx); if (g_peerClient == c) { g_peerClient = nullptr; g_peers.clear(); } }
  return fn ? fn(c) : -1;
}

int jack_connect(jack_client_t* c, const char* from, const char* to) {
  JACK_FN(jack_connect);
  int r = fn ? fn(c, from, to) : -1;
  if (r == 0) { addPeer(c, from); addPeer(c, to); }
  return r;
}
jack_nframes_t jack_get_buffer_size(jack_client_t* c) { JACK_FN(jack_get_buffer_size); return fn ? fn(c) : 0; }
jack_nframes_t jack_get_sample_rate(jack_client_t* c) { JACK_FN(jack_get_sample_rate); return fn ? fn(c) : 0; }

const char** jack_get_ports(jack_client_t* c, const char* namePattern, const char* typePattern, unsigned long flags) {
  JACK_FN(jack_get_ports);
  return fn ? fn(c, namePattern, typePattern, flags) : nullptr;
}
void jack_on_shutdown(jack_client_t* c, JackShutdownCallback cb, void* arg) { JACK_FN(jack_on_shutdown); if (fn) fn(c, cb, arg); }

jack_port_t* jack_port_by_name(jack_client_t* c, const char* name) { JACK_FN(jack_port_by_name); return fn ? fn(c, name) : nullptr; }
void* jack_port_get_buffer(jack_port_t* p, jack_nframes_t n) { JACK_FN(jack_port_get_buffer); return fn ? fn(p, n) : nullptr; }
jack_nframes_t jack_port_get_latency(jack_port_t* p) { JACK_FN(jack_port_get_latency); return fn ? fn(p) : 0; }
void jack_port_get_latency_range(jack_port_t* p, jack_latency_callback_mode_t mode, jack_latency_range_t* range) {
  JACK_FN(jack_port_get_latency_range);
  if (fn) fn(p, mode, range);
  else if (range) range->min = range->max = 0;
}
const char* jack_port_name(const jack_port_t* p) { JACK_FN(jack_port_name); return fn ? fn(p) : nullptr; }
jack_port_t* jack_port_register(jack_client_t* c, const char* name, const char* type, unsigned long flags, unsigned long bufferSize) {
  JACK_FN(jack_port_register);
  return fn ? fn(c, name, type, flags, bufferSize) : nullptr;
}
int jack_port_unregister(jack_client_t* c, jack_port_t* p) { JACK_FN(jack_port_unregister); return fn ? fn(c, p) : -1; }

int jack_set_client_registration_callback(jack_client_t* c, JackClientRegistrationCallback cb, void* arg) {
  JACK_FN(jack_set_client_registration_callback);
  return fn ? fn(c, cb, arg) : -1;
}
void jack_set_error_function(void (*func)(const char*)) { JACK_FN(jack_set_error_function); if (fn) fn(func); }
int jack_set_process_callback(jack_client_t* c, JackProcessCallback cb, void* arg) { JACK_FN(jack_set_process_callback); return fn ? fn(c, cb, arg) : -1; }
int jack_set_xrun_callback(jack_client_t* c, JackXRunCallback cb, void* arg) { JACK_FN(jack_set_xrun_callback); return fn ? fn(c, cb, arg) : -1; }

}  // extern "C"
