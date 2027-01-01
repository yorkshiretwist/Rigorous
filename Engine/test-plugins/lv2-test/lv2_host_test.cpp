// Tests the LV2 host without an audio device: scans and loads the LV2 test bundle, runs audio and MIDI through it block by block,
// and saves and restores its state.
//   rigorous-lv2-test <path to RigorousLv2Test.lv2>
#include <cstdio>
#include <cstdlib>
#include <unistd.h>

#include <chrono>
#include <fstream>
#include <poll.h>
#include <X11/Xlib.h>

#include "../../src/gui_x11.hpp"
#include "../../src/plugin.hpp"
#include "../../src/runloop.hpp"


// The host window with this title (searching every window on the screen), or 0.
static Window findWindow(Display* d, Window w, const char* title) {
  Atom name = XInternAtom(d, "_NET_WM_NAME", False), utf8 = XInternAtom(d, "UTF8_STRING", False);
  Atom type; int fmt; unsigned long n = 0, left = 0; unsigned char* data = nullptr;
  if (XGetWindowProperty(d, w, name, 0, 256, False, utf8, &type, &fmt, &n, &left, &data) == Success && data) {
    bool hit = std::string((char*)data, n) == title;
    XFree(data);
    if (hit) return w;
  }
  Window root, parent, *kids = nullptr;
  unsigned nk = 0;
  if (!XQueryTree(d, w, &root, &parent, &kids, &nk)) return 0;
  Window found = 0;
  for (unsigned i = 0; i < nk && !found; i++) found = findWindow(d, kids[i], title);
  if (kids) XFree(kids);
  return found;
}
static int childCount(Display* d, Window w) {
  Window root, parent, *kids = nullptr;
  unsigned nk = 0;
  if (!XQueryTree(d, w, &root, &parent, &kids, &nk)) return -1;
  if (kids) XFree(kids);
  return (int)nk;
}

static int g_failed = 0;
static void check(const char* name, bool cond, const std::string& detail = "") {
  std::printf("%s %s%s%s\n", cond ? "ok  " : "FAIL", name, cond || detail.empty() ? "" : " ", cond ? "" : detail.c_str());
  if (!cond) g_failed++;
}

int main(int argc, char** argv) {
  if (argc < 2) { std::fprintf(stderr, "usage: rigorous-lv2-test <RigorousLv2Test.lv2 folder>\n"); return 2; }
  std::string bundle = argv[1], err;

  // scanning
  auto descs = scanLv2File(bundle, err);
  check("scan finds the four test plugins", descs.size() == 4, err + " " + std::to_string(descs.size()));
  const PluginDesc* d0 = nullptr;
  for (auto& d : descs) if (d.uid == "urn:rigorous:test:lv2") d0 = &d;
  check("scan: the X11 test plugin is there", d0 != nullptr);
  if (!d0) return 1;
  check("scan: name", d0->name == "Rigorous LV2 Test", d0->name);
  check("scan: vendor", d0->vendor == "Rigorous", d0->vendor);
  check("scan: kind is Effect (it has an audio input)", d0->kind == "Effect", d0->kind);
  check("scan: format", d0->format == "lv2");
  check("scan: category, without the plain Plugin class", d0->cats == std::vector<std::string>{"UtilityPlugin"}, json(d0->cats).dump());

  // loading
  auto p = loadLv2(bundle, d0->uid, err);
  check("loads", p != nullptr, err);
  if (!p) return 1;
  check("prepares", p->prepare(48000, 256));
  check("one audio input and one audio output", p->numIn == 1 && p->numOut == 1);
  check("accepts and produces MIDI", p->acceptsMidi && p->producesMidi);
  check("has a window (X11UI)", p->hasGui());

  // parameters
  auto params = p->params();
  check("one parameter, gain", params.size() == 1 && params[0].id == "gain", std::to_string(params.size()));
  if (params.size() == 1) check("gain starts at its default (1 of 0..2 is 0.5)", std::abs(params[0].normalized - 0.5) < 1e-6);

  // audio
  const int N = 128;
  std::vector<float> in(N, 1.f), out(N, 0.f);
  float* ip[1] = {in.data()};
  float* op[1] = {out.data()};
  MidiBuf midi, midiOut;
  Transport t;
  auto run = [&]() { midiOut.clear(); std::fill(out.begin(), out.end(), 0.f); p->process(ip, op, N, midi, midiOut, t); };
  run();
  check("audio passes at gain 1", std::abs(out[0] - 1.f) < 1e-6 && std::abs(out[N - 1] - 1.f) < 1e-6);
  p->setParam("gain", 0.25);
  run();
  check("setParam changes the gain (0.25 of 0..2 is 0.5)", std::abs(out[10] - 0.5f) < 1e-6, std::to_string(out[10]));

  // MIDI in and out
  midi.clear();
  midi.push({10, 0x90, 60, 100});
  midi.push({20, 0x80, 60, 0});
  run();
  bool on = false, cc = false, off = false;
  for (int i = 0; i < midiOut.n; i++) {
    const MidiEv& e = midiOut.ev[i];
    if (e.st == 0x90 && e.d1 == 72 && e.d2 == 100 && e.frame == 10) on = true;
    if (e.st == 0xB0 && e.d1 == 20 && e.d2 == 72) cc = true;
    if (e.st == 0x80 && e.d1 == 72 && e.frame == 20) off = true;
  }
  check("MIDI note-on comes out an octave up at the same frame", on);
  check("MIDI controller comes out", cc);
  check("MIDI note-off comes out an octave up", off);
  midi.clear();

  // state
  p->setParam("gain", 0.75);  // 1.5
  std::string st = p->saveState();
  check("state is saved", !st.empty());
  p->setParam("gain", 0.0);
  run();
  check("gain 0 is silent", std::abs(out[5]) < 1e-6);
  check("state loads", p->loadState(st));
  run();
  check("state restores the gain (1.5)", std::abs(out[5] - 1.5f) < 1e-4, std::to_string(out[5]));

  // window: needs an X display (CI runs this under xvfb-run); the window test plugin writes what it saw to a file
  if (std::getenv("DISPLAY") && *std::getenv("DISPLAY")) {
    std::string base = "/tmp/rigorous-lv2-ticks-" + std::to_string((long)getpid());
    setenv("RIGOROUS_TEST_TICKS", base.c_str(), 1);
    std::remove((base + ".lv2").c_str());
    p->setParam("gain", 0.5);  // 1.0: the window should report this to its UI, then change it to 0.5 (0.25 normalized)
    std::string gerr;
    bool opened = x11gui::open(1, p.get(), "Rigorous LV2 window test", 0, 0, 0, gerr);
    check("the plugin window opens", opened, gerr);
    if (opened) {
      auto t0 = std::chrono::steady_clock::now();
      while (std::chrono::steady_clock::now() - t0 < std::chrono::milliseconds(1500)) {
        std::vector<pollfd> fds;
        int xfd = x11gui::connectionFd();
        if (xfd >= 0) fds.push_back({xfd, POLLIN, 0});
        size_t first = fds.size();
        runloop::fillPoll(fds);
        poll(fds.data(), (nfds_t)fds.size(), runloop::nextTimeoutMs(30));
        runloop::dispatch(fds, first);
        x11gui::processEvents();
      }
      std::ifstream f(base + ".lv2");
      int idles = 0, events = 0;
      double gain = -1;
      f >> idles >> events >> gain;
      check("the host calls the window's idle function", idles >= 5, std::to_string(idles));
      check("the host sends the window the control values", events >= 1, std::to_string(events));
      auto ps = p->params();
      check("a change made in the window reaches the plugin (gain 0.5 is 0.25 of 0..2)", ps.size() == 1 && std::abs(ps[0].normalized - 0.25) < 1e-6, ps.empty() ? "" : std::to_string(ps[0].normalized));
      x11gui::close(1, false);
    }
  } else {
    std::puts("skip the plugin window (no DISPLAY)");
  }

  // the external window (the plugin makes its own window): needs no display, the host only shows it, calls its run function and hides it
  {
    std::string base = "/tmp/rigorous-lv2-ext-" + std::to_string((long)getpid());
    setenv("RIGOROUS_TEST_TICKS", base.c_str(), 1);
    std::remove((base + ".ext").c_str());
    auto q = loadLv2(bundle, "urn:rigorous:test:lv2:ext", err);
    check("loads urn:rigorous:test:lv2:ext", q != nullptr, err);
    if (q) {
      q->prepare(48000, 512);
      check("an external window is available", q->hasGui());
      check("it is shown by the plugin itself, not in a window of the host", q->guiExternal());
      bool gone = false;
      x11gui::onClosed = [&](int id, int, int) { if (id == 3) gone = true; };
      std::string gerr;
      bool opened = x11gui::open(3, q.get(), "Rigorous LV2 external window test", 0, 0, 0, gerr);
      check("the external window opens", opened, gerr);
      if (opened) {
        auto t0 = std::chrono::steady_clock::now();
        while (!gone && std::chrono::steady_clock::now() - t0 < std::chrono::milliseconds(3000)) {
          std::vector<pollfd> fds;
          size_t first = fds.size();
          runloop::fillPoll(fds);
          poll(fds.data(), (nfds_t)fds.size(), runloop::nextTimeoutMs(30));
          runloop::dispatch(fds, first);
          x11gui::processEvents();
        }
        check("the window closing itself closes it in the host", gone);
        std::ifstream f(base + ".ext");
        int shows = 0, runs = 0, hides = 0, events = 0;
        f >> shows >> runs >> hides >> events;
        check("the host shows the window", shows >= 1, std::to_string(shows));
        check("the host calls its run function", runs >= 10, std::to_string(runs));
        check("the host sends it the control values", events >= 1, std::to_string(events));
        check("the host hides it when it closes", hides >= 1, std::to_string(hides));
      }
      x11gui::onClosed = nullptr;
    }
  }

  // the GTK windows, shown by the helper programs next to this program (skipped when a helper was not built)
  struct Gtk { const char* uid; const char* helper; const char* suffix; } gtks[] = {
      {"urn:rigorous:test:lv2:gtk3", "rigorous-lv2-ui-gtk3", ".gtk3"}, {"urn:rigorous:test:lv2:gtk2", "rigorous-lv2-ui-gtk2", ".gtk2"}};
  for (auto& g : gtks) {
    std::string helper = std::string(argv[0]).substr(0, std::string(argv[0]).rfind('/') + 1) + g.helper;
    if (!std::getenv("DISPLAY") || !*std::getenv("DISPLAY") || access(helper.c_str(), X_OK) != 0) { std::printf("skip %s (no DISPLAY or helper not built)\n", g.uid); continue; }
    std::string base = "/tmp/rigorous-lv2-ticks-" + std::to_string((long)getpid());
    setenv("RIGOROUS_TEST_TICKS", base.c_str(), 1);
    std::remove((base + g.suffix).c_str());
    auto q = loadLv2(bundle, g.uid, err);
    check((std::string("loads ") + g.uid).c_str(), q != nullptr, err);
    if (!q) continue;
    check("prepares", q->prepare(48000, 256));
    check("a GTK window is available through the helper", q->hasGui());
    std::string gerr;
    bool opened = x11gui::open(2, q.get(), "Rigorous LV2 GTK window test", 0, 0, 0, gerr);
    check("the GTK window opens", opened, gerr);
    if (opened) {
      auto t0 = std::chrono::steady_clock::now();
      while (std::chrono::steady_clock::now() - t0 < std::chrono::milliseconds(2000)) {
        std::vector<pollfd> fds;
        int xfd = x11gui::connectionFd();
        if (xfd >= 0) fds.push_back({xfd, POLLIN, 0});
        size_t first = fds.size();
        runloop::fillPoll(fds);
        poll(fds.data(), (nfds_t)fds.size(), runloop::nextTimeoutMs(30));
        runloop::dispatch(fds, first);
        x11gui::processEvents();
      }
      if (Display* dpy = x11gui::display()) {
        Window host = findWindow(dpy, DefaultRootWindow(dpy), "Rigorous LV2 GTK window test");
        check("the host window exists", host != 0);
        check("the GTK window sits inside the host window", host != 0 && childCount(dpy, host) >= 1, host ? std::to_string(childCount(dpy, host)) : "");
      }
      std::ifstream f(base + g.suffix);
      int events = 0;
      double last = -1;
      f >> events >> last;
      check("the host sends the GTK window the control values", events >= 1, std::to_string(events));
      auto ps = q->params();
      check("a change made in the GTK window reaches the plugin (0.5 is 0.25 of 0..2)", ps.size() == 1 && std::abs(ps[0].normalized - 0.25) < 1e-6, ps.empty() ? "" : std::to_string(ps[0].normalized));
      // a helper that dies (here: is killed) takes only its window with it: the window closes and this program carries on
      if (std::string(g.uid).find("gtk3") != std::string::npos) {
        (void)!std::system("pkill -KILL -f rigorous-lv2-ui-gtk3");  // (the shell running this matches too, so its status says nothing)
        auto t1 = std::chrono::steady_clock::now();
        while (std::chrono::steady_clock::now() - t1 < std::chrono::milliseconds(800)) {
          std::vector<pollfd> fds;
          int xfd = x11gui::connectionFd();
          if (xfd >= 0) fds.push_back({xfd, POLLIN, 0});
          size_t first = fds.size();
          runloop::fillPoll(fds);
          poll(fds.data(), (nfds_t)fds.size(), runloop::nextTimeoutMs(30));
          runloop::dispatch(fds, first);
          x11gui::processEvents();
        }
        Display* dpy2 = x11gui::display();
        check("when the helper dies the window closes", dpy2 && findWindow(dpy2, DefaultRootWindow(dpy2), "Rigorous LV2 GTK window test") == 0);
        check("the plugin still works afterwards", q->params().size() == 1);
      }
      x11gui::close(2, false);
    }
  }

  // text
  check("parameter text mentions the value", p->paramText("gain", 0.5).find('1') != std::string::npos, p->paramText("gain", 0.5));

  p.reset();
  std::puts(g_failed ? "FAIL" : "PASS");
  return g_failed ? 1 : 0;
}
