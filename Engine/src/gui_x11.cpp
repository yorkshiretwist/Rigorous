#ifdef __linux__
#include "gui_x11.hpp"
#include <X11/Xatom.h>
#include <X11/Xlib.h>
#include <X11/Xutil.h>
#include <X11/keysym.h>
#include <algorithm>
#include <climits>
#include <dlfcn.h>
#include <map>
#include <unistd.h>

namespace x11gui {

std::function<void(int nodeId, int x, int y)> onClosed;

namespace {

struct Win {
  int nodeId = 0;
  Window win = 0;
  Plugin* p = nullptr;
  bool resizable = false;
  int w = 0, h = 0;  // the size the plugin last knew about
};

Display* g_dpy = nullptr;
Atom g_wmProtocols = 0, g_wmDelete = 0, g_netWmName = 0, g_utf8 = 0;
std::map<int, Win> g_wins;

// A failed request (for example on a window that is already gone) must not end the engine, which Xlib's default would.
int xError(Display*, XErrorEvent* e) {
  LOGF("X11 error: request %d, code %d", (int)e->request_code, (int)e->error_code);
  return 0;
}

bool ensureDisplay(std::string& err) {
  if (g_dpy) return true;
  g_dpy = XOpenDisplay(nullptr);
  if (!g_dpy) { err = "Plugin windows need a graphical session: there is no X11 display to open them on."; return false; }
  XSetErrorHandler(xError);
  g_wmProtocols = XInternAtom(g_dpy, "WM_PROTOCOLS", False);
  g_wmDelete = XInternAtom(g_dpy, "WM_DELETE_WINDOW", False);
  g_netWmName = XInternAtom(g_dpy, "_NET_WM_NAME", False);
  g_utf8 = XInternAtom(g_dpy, "UTF8_STRING", False);
  return true;
}

// A window the user cannot resize says so in its hints, so the window manager leaves it at the size the plugin asked for.
void setHints(Window win, int w, int h, bool resizable, int x, int y, bool place) {
  XSizeHints sh{};
  sh.flags = PSize;
  sh.width = w; sh.height = h;
  if (place) { sh.flags |= USPosition | PPosition; sh.x = x; sh.y = y; }
  if (resizable) { sh.flags |= PMinSize; sh.min_width = 100; sh.min_height = 60; }
  else { sh.flags |= PMinSize | PMaxSize; sh.min_width = sh.max_width = w; sh.min_height = sh.max_height = h; }
  XSetWMNormalHints(g_dpy, win, &sh);
}

void screenPosition(Window win, int& x, int& y) {
  Window child;
  x = y = 0;
  XTranslateCoordinates(g_dpy, win, DefaultRootWindow(g_dpy), 0, 0, &x, &y, &child);
}

// The monitor Rigorous's own window is on, as a rectangle on the X screen; false when it cannot be told.
// The app is this process's parent, so its window is the one in the window manager's client list that carries the parent's process id.
// The monitors come from libXrandr, loaded when needed (Chromium, so the app, needs it anyway); the layout of the structure is fixed.
struct RRMonitor { Atom name; Bool primary; Bool automatic; int noutput; int x, y; int width, height; int mwidth, mheight; unsigned long* outputs; };

bool hostMonitor(int& mx, int& my, int& mw, int& mh) {
  Window root = DefaultRootWindow(g_dpy);
  int cx = 0, cy = 0;
  bool have = false;
  Atom list = XInternAtom(g_dpy, "_NET_CLIENT_LIST", True), pidAtom = XInternAtom(g_dpy, "_NET_WM_PID", True);
  if (list && pidAtom) {
    Atom type; int fmt; unsigned long n = 0, left = 0; unsigned char* data = nullptr;
    if (XGetWindowProperty(g_dpy, root, list, 0, 4096, False, XA_WINDOW, &type, &fmt, &n, &left, &data) == Success && data) {
      Window* wins = reinterpret_cast<Window*>(data);
      for (unsigned long i = 0; i < n && !have; i++) {
        unsigned char* pd = nullptr; unsigned long pn = 0, pl = 0; Atom pt; int pf;
        bool mine = XGetWindowProperty(g_dpy, wins[i], pidAtom, 0, 1, False, XA_CARDINAL, &pt, &pf, &pn, &pl, &pd) == Success && pd && pn == 1 && (pid_t) * reinterpret_cast<unsigned long*>(pd) == getppid();
        if (pd) XFree(pd);
        XWindowAttributes wa;
        if (mine && XGetWindowAttributes(g_dpy, wins[i], &wa) && wa.map_state == IsViewable) {
          Window child; int rx = 0, ry = 0;
          XTranslateCoordinates(g_dpy, wins[i], root, 0, 0, &rx, &ry, &child);
          cx = rx + wa.width / 2; cy = ry + wa.height / 2; have = true;
        }
      }
      XFree(data);
    }
  }
  if (!have) {  // the pointer is on the screen the user is working on
    Window r, c; int rx, ry, wx, wy; unsigned int m;
    if (!XQueryPointer(g_dpy, root, &r, &c, &rx, &ry, &wx, &wy, &m)) return false;
    cx = rx; cy = ry;
  }
  static void* lib = dlopen("libXrandr.so.2", RTLD_LAZY);
  if (!lib) return false;
  using GetMonitors = RRMonitor* (*)(Display*, Window, Bool, int*);
  using FreeMonitors = void (*)(RRMonitor*);
  auto get = reinterpret_cast<GetMonitors>(dlsym(lib, "XRRGetMonitors"));
  auto freeM = reinterpret_cast<FreeMonitors>(dlsym(lib, "XRRFreeMonitors"));
  if (!get || !freeM) return false;
  int count = 0;
  RRMonitor* mons = get(g_dpy, root, True, &count);
  if (!mons) return false;
  bool found = false;
  for (int i = 0; i < count && !found; i++)
    if (cx >= mons[i].x && cx < mons[i].x + mons[i].width && cy >= mons[i].y && cy < mons[i].y + mons[i].height) { mx = mons[i].x; my = mons[i].y; mw = mons[i].width; mh = mons[i].height; found = true; }
  freeM(mons);
  return found;
}

// Raises the window and asks the window manager to give it the focus (a plain map does neither on every desktop).
void bringToFront(Window win) {
  XMapRaised(g_dpy, win);
  Atom active = XInternAtom(g_dpy, "_NET_ACTIVE_WINDOW", False);
  XEvent ev{};
  ev.xclient.type = ClientMessage;
  ev.xclient.window = win;
  ev.xclient.message_type = active;
  ev.xclient.format = 32;
  ev.xclient.data.l[0] = 1;  // the request comes from an application
  ev.xclient.data.l[1] = CurrentTime;
  XSendEvent(g_dpy, DefaultRootWindow(g_dpy), False, SubstructureRedirectMask | SubstructureNotifyMask, &ev);
  XFlush(g_dpy);
}

Win* byWindow(Window w) {
  for (auto& kv : g_wins) if (kv.second.win == w) return &kv.second;
  return nullptr;
}

}  // namespace

Display* display() { return g_dpy; }

bool open(int nodeId, Plugin* p, const std::string& title, int x, int y, int center, std::string& err) {
  auto it = g_wins.find(nodeId);
  if (it != g_wins.end()) {
    if (it->second.win) bringToFront(it->second.win); else it->second.p->guiRaise();
    return true;
  }
  if (p->guiExternal()) {
    // The plugin makes and manages its own window (it can be put anywhere, on any monitor): there is no frame of ours, only the entry
    // that lets the window be closed from the app, and by the plugin itself.
    int w = 0, h = 0;
    bool resizable = false;
    if (!p->guiOpen(nullptr, w, h, resizable)) { err = "the plugin could not open its window"; return false; }
    Win entry;
    entry.nodeId = nodeId; entry.p = p;
    g_wins[nodeId] = entry;
    p->requestResize = nullptr;
    p->requestClose = [nodeId]() { close(nodeId, true); };
    return true;
  }
  if (!ensureDisplay(err)) return false;
  int screen = DefaultScreen(g_dpy);
  Window win = XCreateSimpleWindow(g_dpy, RootWindow(g_dpy, screen), x == INT_MIN ? 0 : x, y == INT_MIN ? 0 : y, 400, 300, 0, BlackPixel(g_dpy, screen), BlackPixel(g_dpy, screen));
  if (!win) { err = "cannot create a window"; return false; }
  XStoreName(g_dpy, win, title.c_str());
  XChangeProperty(g_dpy, win, g_netWmName, g_utf8, 8, PropModeReplace, reinterpret_cast<const unsigned char*>(title.data()), (int)title.size());
  XSetWMProtocols(g_dpy, win, &g_wmDelete, 1);
  XSelectInput(g_dpy, win, StructureNotifyMask | KeyPressMask);
  // Escape closes the window: the key goes to the plugin's own window inside it, so grab it on ours (a grab covers the whole window tree)
  XGrabKey(g_dpy, XKeysymToKeycode(g_dpy, XK_Escape), AnyModifier, win, False, GrabModeAsync, GrabModeAsync);
  XSync(g_dpy, False);  // the plugin has its own connection: the window has to exist on the server before it is handed over
  int w = 400, h = 300;
  bool resizable = false;
  if (!p->guiOpen(reinterpret_cast<HWND>(static_cast<uintptr_t>(win)), w, h, resizable)) {
    XDestroyWindow(g_dpy, win);
    XFlush(g_dpy);
    err = "the plugin could not open its window";
    return false;
  }
  bool place = x != INT_MIN && y != INT_MIN;
  if (center) {  // the middle of the monitor Rigorous is on (of the whole X screen if that cannot be told)
    int mx = 0, my = 0, mw = DisplayWidth(g_dpy, screen), mh = DisplayHeight(g_dpy, screen);
    hostMonitor(mx, my, mw, mh);
    x = mx + (mw - w) / 2;
    y = my + (mh - h) / 2;
    place = true;
  } else if (place) {  // keep a remembered position on the screen
    x = std::max(0, std::min(x, DisplayWidth(g_dpy, screen) - w));
    y = std::max(0, std::min(y, DisplayHeight(g_dpy, screen) - h));
  }
  setHints(win, w, h, resizable, x, y, place);
  XMoveResizeWindow(g_dpy, win, place ? x : 0, place ? y : 0, (unsigned)w, (unsigned)h);
  Win entry;
  entry.nodeId = nodeId; entry.win = win; entry.p = p; entry.resizable = resizable; entry.w = w; entry.h = h;
  g_wins[nodeId] = entry;
  p->requestResize = [nodeId](int cw, int ch) {
    auto f = g_wins.find(nodeId);
    if (f == g_wins.end()) return;
    setHints(f->second.win, cw, ch, f->second.resizable, 0, 0, false);
    XResizeWindow(g_dpy, f->second.win, (unsigned)cw, (unsigned)ch);
    XFlush(g_dpy);
  };
  p->requestClose = [nodeId]() { close(nodeId, true); };
  if (center == 2 && resizable) {  // fill the monitor where the plugin allows its window to be resized: ask the window manager to maximise it
    Atom st = XInternAtom(g_dpy, "_NET_WM_STATE", False);
    Atom both[2] = {XInternAtom(g_dpy, "_NET_WM_STATE_MAXIMIZED_HORZ", False), XInternAtom(g_dpy, "_NET_WM_STATE_MAXIMIZED_VERT", False)};
    XChangeProperty(g_dpy, win, st, XA_ATOM, 32, PropModeReplace, reinterpret_cast<const unsigned char*>(both), 2);  // before it is mapped
  }
  bringToFront(win);
  return true;
}

void close(int nodeId, bool notify) {
  auto it = g_wins.find(nodeId);
  if (it == g_wins.end()) return;
  Win w = it->second;
  int x = 0, y = 0;
  if (w.win) screenPosition(w.win, x, y);
  g_wins.erase(it);
  w.p->requestResize = nullptr;
  w.p->requestClose = nullptr;
  w.p->guiClose();  // the plugin detaches before its parent window goes
  if (w.win) { XDestroyWindow(g_dpy, w.win); XFlush(g_dpy); }
  if (notify && onClosed) onClosed(nodeId, x, y);
}

void closeAll() {
  std::vector<int> ids;
  for (auto& kv : g_wins) ids.push_back(kv.first);
  for (int id : ids) close(id, true);
}

int connectionFd() { return g_dpy ? ConnectionNumber(g_dpy) : -1; }

void processEvents() {
  if (!g_dpy) return;
  while (XPending(g_dpy)) {
    XEvent e;
    XNextEvent(g_dpy, &e);
    switch (e.type) {
      case ClientMessage:
        // the close button of the window manager's frame
        if (e.xclient.message_type == g_wmProtocols && (Atom)e.xclient.data.l[0] == g_wmDelete)
          if (Win* w = byWindow(e.xclient.window)) close(w->nodeId, true);
        break;
      case KeyPress:
        if (XLookupKeysym(&e.xkey, 0) == XK_Escape)
          if (Win* w = byWindow(e.xkey.window)) close(w->nodeId, true);
        break;
      case DestroyNotify:
        // the window was destroyed from outside: forget it (the plugin is told so it lets go of it)
        if (Win* w = byWindow(e.xdestroywindow.window)) {
          int id = w->nodeId;
          Plugin* p = w->p;
          g_wins.erase(id);
          p->requestResize = nullptr;
          p->requestClose = nullptr;
          p->guiClose();
          if (onClosed) onClosed(id, 0, 0);
        }
        break;
      case ConfigureNotify:
        if (Win* w = byWindow(e.xconfigure.window)) {
          int nw = e.xconfigure.width, nh = e.xconfigure.height;
          if (w->resizable && (nw != w->w || nh != w->h)) { w->w = nw; w->h = nh; w->p->guiSize(nw, nh); }
          else { w->w = nw; w->h = nh; }
        }
        break;
    }
  }
}

}  // namespace x11gui
#endif
