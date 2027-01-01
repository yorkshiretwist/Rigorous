// Rigorous engine: a JSON-lines protocol on stdin/stdout, a main thread that runs every request (and, on Windows,
// the plugin windows), the audio thread inside Engine, and a child-process plugin scanner.
#include <set>
#include "engine.hpp"
#include "crash.hpp"
#include "platform.hpp"
#ifdef _WIN32
#include <fcntl.h>
#include <io.h>
#include <objbase.h>
#include <ole2.h>
#include <shlobj.h>
#else
#include <fcntl.h>
#include <unistd.h>
#ifdef __linux__
#include <poll.h>
#include "gui_x11.hpp"
#include "runloop.hpp"
#endif
#endif
#include <condition_variable>
#include <deque>
#include <filesystem>
#include <fstream>
#include <sstream>
#include <thread>

namespace fs = std::filesystem;

static const char* VERSION = "0.3.0";
static std::mutex g_outMx;
#ifdef _WIN32
static HWND g_msgWnd = nullptr;
#endif
static Engine* g_engine = nullptr;

static void sendLine(const json& j) {
  std::string s = j.dump() + "\n";
  std::lock_guard<std::mutex> l(g_outMx);
  fwrite(s.data(), 1, s.size(), stdout);
  fflush(stdout);
}
static void sendEvent(const std::string& name, const json& params) { sendLine({{"event", name}, {"params", params}}); }

#ifdef _WIN32
// ---------------------------------------------------------------- plugin windows
struct GuiWin { int nodeId = 0; HWND hwnd = nullptr; Plugin* p = nullptr; bool resizable = false; bool sizeGiven = false; int center = 0; ULONGLONG openedAt = 0; };
static std::map<int, GuiWin> g_gui;
static const wchar_t* GUI_CLASS = L"RigorousPluginWindow";

static void guiClosed(int nodeId, bool notify) {
  auto it = g_gui.find(nodeId);
  if (it == g_gui.end()) return;
  GuiWin w = it->second;
  RECT r{};
  WINDOWPLACEMENT wp{sizeof wp};
  if (GetWindowPlacement(w.hwnd, &wp)) r = wp.rcNormalPosition;  // the restored position, also when the window is minimized now
  else GetWindowRect(w.hwnd, &r);
  g_gui.erase(it);
  w.p->requestResize = nullptr;
  w.p->guiClose();
  DestroyWindow(w.hwnd);
  if (notify) sendEvent("gui.closed", {{"nodeId", nodeId}, {"x", r.left}, {"y", r.top}});
}

static LRESULT CALLBACK guiProc(HWND h, UINT m, WPARAM wp, LPARAM lp) {
  int id = (int)(intptr_t)GetWindowLongPtrW(h, GWLP_USERDATA);
  crash::Scope crashScope(crash::g_mainNode, id ? id : crash::g_mainNode.load());  // the plugin's own window code runs inside this call (id is 0 until the window is set up)
  switch (m) {
    case WM_CLOSE: guiClosed(id, true); return 0;
    case WM_GETDPISCALEDSIZE: {
      // moving to a monitor with another DPI: let the plugin decide the new size instead of scaling the window blindly
      auto it = g_gui.find(id);
      if (it == g_gui.end()) break;
      int cw = 0, ch = 0;
      if (!it->second.p->guiDpi((UINT)wp, cw, ch)) break;
      RECT r{0, 0, cw, ch};
      AdjustWindowRectExForDpi(&r, (DWORD)GetWindowLongPtrW(h, GWL_STYLE), FALSE, 0, (UINT)wp);
      SIZE* sz = reinterpret_cast<SIZE*>(lp);
      sz->cx = r.right - r.left; sz->cy = r.bottom - r.top;
      it->second.sizeGiven = true;
      return TRUE;
    }
    case WM_DPICHANGED: {
      auto it = g_gui.find(id);
      RECT* sug = reinterpret_cast<RECT*>(lp);
      RECT out = *sug;
      if (it != g_gui.end()) {
        if (!it->second.sizeGiven) {
          int cw = 0, ch = 0;
          if (it->second.p->guiDpi((UINT)HIWORD(wp), cw, ch)) {
            RECT r{0, 0, cw, ch};
            AdjustWindowRectExForDpi(&r, (DWORD)GetWindowLongPtrW(h, GWL_STYLE), FALSE, 0, (UINT)HIWORD(wp));
            out.right = out.left + (r.right - r.left); out.bottom = out.top + (r.bottom - r.top);
          }
        }
        it->second.sizeGiven = false;
      }
      SetWindowPos(h, nullptr, out.left, out.top, out.right - out.left, out.bottom - out.top, SWP_NOZORDER | SWP_NOACTIVATE);
      return 0;
    }
    case WM_SIZE: {
      auto it = g_gui.find(id);
      if (it != g_gui.end() && it->second.resizable && wp != SIZE_MINIMIZED) it->second.p->guiSize(LOWORD(lp), HIWORD(lp));
      return 0;
    }
  }
  return DefWindowProcW(h, m, wp, lp);
}

// Escape closes the plugin window that has the keyboard focus. The key goes to the plugin's own child window, which this process cannot
// listen to directly, so a hook on this thread's message queue (where all plugin windows live) sees it first. A plugin's pop-up menu is a
// window of its own, so Escape in a pop-up still only closes the pop-up.
static HHOOK g_escHook = nullptr;
static LRESULT CALLBACK escHook(int code, WPARAM wp, LPARAM lp) {
  MSG* m = reinterpret_cast<MSG*>(lp);
  if (code >= 0 && wp == PM_REMOVE && m && m->message == WM_KEYDOWN && m->wParam == VK_ESCAPE) {
    HWND root = GetAncestor(m->hwnd, GA_ROOT);
    for (auto& g : g_gui)
      if (g.second.hwnd == root) { m->message = WM_NULL; PostMessageW(root, WM_CLOSE, 0, 0); break; }
  }
  return CallNextHookEx(g_escHook, code, wp, lp);
}

static void sizeClient(HWND h, int cw, int ch) {
  DWORD style = (DWORD)GetWindowLongPtrW(h, GWL_STYLE);
  RECT r{0, 0, cw, ch};
  AdjustWindowRectExForDpi(&r, style, FALSE, 0, GetDpiForWindow(h));
  SetWindowPos(h, nullptr, 0, 0, r.right - r.left, r.bottom - r.top, SWP_NOMOVE | SWP_NOZORDER | SWP_NOACTIVATE);
}

// Windows only lets the process that has the keyboard focus take the foreground: a window opened by this engine (a separate
// process from the app) would otherwise appear behind the app and only flash its taskbar button. Joining the input queue of the
// current foreground thread for the moment of the call makes the request count as coming from it.
static void bringToFront(HWND h) {
  if (IsIconic(h)) ShowWindow(h, SW_RESTORE);
  HWND fg = GetForegroundWindow();
  DWORD me = GetCurrentThreadId(), other = fg ? GetWindowThreadProcessId(fg, nullptr) : 0;
  bool attached = other && other != me && AttachThreadInput(other, me, TRUE);
  SetWindowPos(h, HWND_TOPMOST, 0, 0, 0, 0, SWP_NOMOVE | SWP_NOSIZE | SWP_SHOWWINDOW);
  SetWindowPos(h, HWND_NOTOPMOST, 0, 0, 0, 0, SWP_NOMOVE | SWP_NOSIZE | SWP_SHOWWINDOW);
  BringWindowToTop(h);
  SetForegroundWindow(h);
  SetActiveWindow(h);
  if (attached) AttachThreadInput(other, me, FALSE);
}

// The app's own window: this process's parent owns it. Its monitor is the one new plugin windows are centred on.
#include <tlhelp32.h>
static DWORD parentProcessId() {
  HANDLE snap = CreateToolhelp32Snapshot(TH32CS_SNAPPROCESS, 0);
  DWORD me = GetCurrentProcessId(), parent = 0;
  PROCESSENTRY32W pe{sizeof pe};
  if (snap != INVALID_HANDLE_VALUE) {
    for (BOOL ok = Process32FirstW(snap, &pe); ok; ok = Process32NextW(snap, &pe)) if (pe.th32ProcessID == me) { parent = pe.th32ParentProcessID; break; }
    CloseHandle(snap);
  }
  return parent;
}
static HWND findAppWindow() {
  struct Ctx { DWORD pid; HWND found; } ctx{parentProcessId(), nullptr};
  if (!ctx.pid) return nullptr;
  EnumWindows([](HWND h, LPARAM lp) -> BOOL {
    Ctx* c = reinterpret_cast<Ctx*>(lp);
    DWORD pid = 0;
    GetWindowThreadProcessId(h, &pid);
    if (pid == c->pid && IsWindowVisible(h) && !IsIconic(h) && GetWindow(h, GW_OWNER) == nullptr && GetWindowTextLengthW(h) > 0) { c->found = h; return FALSE; }
    return TRUE;
  }, reinterpret_cast<LPARAM>(&ctx));
  return ctx.found;
}

// Centres the window on the work area of the monitor Rigorous is on (the main monitor if that cannot be told), or puts it where it was last (kept on a screen that still exists).
static void placeWindow(HWND h, int center, bool havePos, int x, int y) {
  RECT r{};
  GetWindowRect(h, &r);
  int w = r.right - r.left, ht = r.bottom - r.top;
  if (center) {
    MONITORINFO mi{sizeof mi};
    HWND app = findAppWindow();
    GetMonitorInfoW(app ? MonitorFromWindow(app, MONITOR_DEFAULTTONEAREST) : MonitorFromPoint(POINT{0, 0}, MONITOR_DEFAULTTOPRIMARY), &mi);
    x = mi.rcWork.left + ((mi.rcWork.right - mi.rcWork.left) - w) / 2;
    y = mi.rcWork.top + ((mi.rcWork.bottom - mi.rcWork.top) - ht) / 2;
  } else if (havePos) {
    RECT want{x, y, x + w, y + ht};
    if (!MonitorFromRect(&want, MONITOR_DEFAULTTONULL)) {  // on a monitor that is not there now
      MONITORINFO mi{sizeof mi};
      GetMonitorInfoW(MonitorFromRect(&want, MONITOR_DEFAULTTONEAREST), &mi);
      x = std::max<LONG>(mi.rcWork.left, std::min<LONG>(x, mi.rcWork.right - w));
      y = std::max<LONG>(mi.rcWork.top, std::min<LONG>(y, mi.rcWork.bottom - ht));
    }
  } else return;
  SetWindowPos(h, nullptr, x, y, 0, 0, SWP_NOSIZE | SWP_NOZORDER | SWP_NOACTIVATE);
}

static bool guiOpenOnce(int nodeId, Plugin* p, const std::string& title, int x, int y, int center, std::string& err) {
  auto it = g_gui.find(nodeId);
  if (it != g_gui.end()) { bringToFront(it->second.hwnd); return true; }
  if (!g_escHook) g_escHook = SetWindowsHookExW(WH_GETMESSAGE, escHook, nullptr, GetCurrentThreadId());
  DWORD style = WS_OVERLAPPED | WS_CAPTION | WS_SYSMENU | WS_MINIMIZEBOX | WS_CLIPCHILDREN | WS_CLIPSIBLINGS;
  HWND h = CreateWindowExW(0, GUI_CLASS, widen(title).c_str(), style, x == INT_MIN ? CW_USEDEFAULT : x, y == INT_MIN ? CW_USEDEFAULT : y, 400, 300, nullptr, nullptr, GetModuleHandleW(nullptr), nullptr);
  if (!h) { err = "cannot create a window"; return false; }
  SetWindowLongPtrW(h, GWLP_USERDATA, nodeId);
  int w = 400, ht = 300;
  bool resizable = false;
  if (!p->guiOpen(h, w, ht, resizable)) { DestroyWindow(h); err = "the plugin could not open its window"; return false; }
  if (resizable) { SetWindowLongPtrW(h, GWL_STYLE, GetWindowLongPtrW(h, GWL_STYLE) | WS_THICKFRAME | WS_MAXIMIZEBOX); SetWindowPos(h, nullptr, 0, 0, 0, 0, SWP_NOMOVE | SWP_NOSIZE | SWP_NOZORDER | SWP_FRAMECHANGED); }
  g_gui[nodeId] = {nodeId, h, p, false, false};  // `resizable` is switched on after the first size so the initial fit does not echo
  sizeClient(h, w, ht);
  g_gui[nodeId].resizable = resizable;
  g_gui[nodeId].center = center;
  g_gui[nodeId].openedAt = GetTickCount64();
  // Many plugins change their size just after opening. A window that was asked to be centred is kept centred through that
  // (for the first couple of seconds only, so a window the user has moved stays where it was put).
  p->requestResize = [h, nodeId](int cw, int ch) {
    sizeClient(h, cw, ch);
    auto g = g_gui.find(nodeId);
    if (g != g_gui.end() && g->second.center && !IsZoomed(h) && GetTickCount64() - g->second.openedAt < 2500) placeWindow(h, g->second.center, false, 0, 0);
  };
  placeWindow(h, center, x != INT_MIN && y != INT_MIN, x, y);
  // The engine is started hidden, and the first ShowWindow call in a process obeys that start-up flag, so show it explicitly too.
  // center == 2: fill the monitor (maximised) when the plugin lets its window be resized; otherwise it stays centred at its own size.
  ShowWindow(h, (center == 2 && resizable) ? SW_SHOWMAXIMIZED : SW_SHOWNORMAL);
  bringToFront(h);
  return true;
}


// Some plugins scale their window to the screen themselves and then scale again when told the display scale, which
// makes the window far bigger than intended. If a window does not fit on its monitor, try again without the scale request.
// `scaledSelf` reports that the plugin turned out to scale itself, so the app can remember it.
static bool guiOpen(int nodeId, Plugin* p, const std::string& title, int x, int y, int center, std::string& err, bool& scaledSelf) {
  scaledSelf = false;
  if (!guiOpenOnce(nodeId, p, title, x, y, center, err)) return false;
  auto it = g_gui.find(nodeId);
  if (it == g_gui.end() || p->selfScale) return true;
  auto tooBig = [&](HWND h) {
    if (IsZoomed(h)) return false;
    MONITORINFO mi{sizeof mi};
    GetMonitorInfoW(MonitorFromWindow(h, MONITOR_DEFAULTTONEAREST), &mi);
    RECT r{};
    GetWindowRect(h, &r);
    return (r.right - r.left) > (mi.rcWork.right - mi.rcWork.left) || (r.bottom - r.top) > (mi.rcWork.bottom - mi.rcWork.top);
  };
  if (!tooBig(it->second.hwnd)) return true;
  guiClosed(nodeId, false);
  p->selfScale = true;
  if (guiOpenOnce(nodeId, p, title, x, y, center, err) && g_gui.count(nodeId) && !tooBig(g_gui[nodeId].hwnd)) {
    scaledSelf = true;
    LOGF("gui %s: window did not fit with the scale request; using the plugin's own scaling", title.c_str());
    return true;
  }
  // it did not help: go back to the normal behaviour
  guiClosed(nodeId, false);
  p->selfScale = false;
  return guiOpenOnce(nodeId, p, title, x, y, center, err);
}

static void guiCloseAll() {
  std::vector<int> ids;
  for (auto& g : g_gui) ids.push_back(g.first);
  for (int id : ids) guiClosed(id, true);
}

#elif defined(__linux__)
// ---------------------------------------------------------------- plugin windows (X11, see gui_x11.cpp)
static void guiClosed(int nodeId, bool notify) { x11gui::close(nodeId, notify); }
static bool guiOpen(int nodeId, Plugin* p, const std::string& title, int x, int y, int center, std::string& err, bool& scaledSelf) {
  scaledSelf = false;
  return x11gui::open(nodeId, p, title, x, y, center, err);
}
static void guiCloseAll() { x11gui::closeAll(); }

#else
// Plugin windows are not available on macOS yet: plugins still load, run and can be edited from the side panel.
static void guiClosed(int, bool) {}
static bool guiOpen(int, Plugin*, const std::string&, int, int, bool, std::string& err, bool& scaledSelf) {
  scaledSelf = false;
  err = "Plugin windows are not available on this platform yet. Use the parameter list in the side panel.";
  return false;
}
static void guiCloseAll() {}
#endif

// ---------------------------------------------------------------- scanning
static std::string pathStr(const fs::path& p) {
#ifdef _WIN32
  return narrow(p.wstring());
#else
  return p.string();
#endif
}

static fs::path cachePath() { return fs::path(plat::dataDir()) / "plugin-cache.json"; }

static std::mutex g_cacheMx;
static json g_cache = json::object();  // path -> {v, stamp, plugins:[...], failed:bool, error}
// Raise this when the scanner starts to report something new about plugins, so that files that have not changed are read again.
// 2: plugin categories ("cats").
constexpr int kCacheVersion = 2;

// Whether a cache entry can be used as it is. A file that failed is not tried again just because the entry is old: a newer scanner reads
// more from a plugin but does not make a broken one load, and each try can take until the time limit.
static bool cacheUsable(const json& entry, const std::string& stamp) {
  return entry.value("stamp", "") == stamp && (entry.value("failed", false) || entry.value("v", 1) >= kCacheVersion);
}

static void loadCache() {
  std::ifstream f(cachePath());
  if (f) g_cache = json::parse(f, nullptr, false);
  if (!g_cache.is_object()) g_cache = json::object();
}
static void saveCache() {
  std::ofstream f(cachePath());
  f << g_cache.dump();
}

// Runs this program again with --scan-file so a crashing or hanging plugin cannot take the engine down.
static bool scanInChild(const std::string& file, const std::string& format, json& result) {
  plat::ChildResult r = plat::runScanChild(file, format, 30000);
  if (!r.started) { result = {{"error", "cannot start the scanner"}}; return false; }
  if (r.timedOut) { result = {{"error", "timed out while scanning"}}; return false; }
  std::istringstream f(r.output);
  std::string line, last;
  while (std::getline(f, line)) if (!line.empty() && line[0] == '{') last = line;
  json j = json::parse(last, nullptr, false);
  if (r.exitCode == 0 && j.is_object()) { result = j; return !j.contains("error"); }
  result = {{"error", r.exitCode != 0 ? "crashed while scanning (exit code " + std::to_string(r.exitCode) + ")" : "no result"}};
  return false;
}

static std::atomic<bool> g_scanning{false};

#ifdef RIGOROUS_HAS_LV2
constexpr bool kHasLv2 = true;
#else
constexpr bool kHasLv2 = false;
#endif

static void scanWorker(std::vector<std::string> roots, bool force) {
  struct Item { std::string path, format; };
  std::vector<Item> items;
  for (auto& root : roots) {
    std::error_code ec;
    if (!plat::fileExists(root)) continue;
#ifdef _WIN32
    fs::path rootPath(widen(root));
#else
    fs::path rootPath(root);
#endif
    for (fs::recursive_directory_iterator it(rootPath, fs::directory_options::skip_permission_denied, ec), end; it != end; it.increment(ec)) {
      if (ec) break;
      std::string ext = it->path().extension().string();
      std::transform(ext.begin(), ext.end(), ext.begin(), ::tolower);
      if (ext == ".vst3" || ext == ".clap" || (kHasLv2 && ext == ".lv2" && it->is_directory(ec))) {
        items.push_back({pathStr(it->path()), ext == ".vst3" ? "vst3" : ext == ".clap" ? "clap" : "lv2"});
        if (it->is_directory(ec)) it.disable_recursion_pending();
      }
    }
  }
  std::atomic<size_t> next{0}, done{0};
  size_t total = items.size();
  sendEvent("scan.progress", {{"done", 0}, {"total", total}, {"current", ""}});
  auto work = [&]() {
    for (;;) {
      size_t i = next++;
      if (i >= total) return;
      const Item& it = items[i];
      std::string stamp = plat::fileStamp(it.path);
      bool cached = false;
      {
        std::lock_guard<std::mutex> l(g_cacheMx);
        if (!force && g_cache.contains(it.path) && cacheUsable(g_cache[it.path], stamp)) cached = true;
      }
      if (!cached) {
        json r;
        bool ok = scanInChild(it.path, it.format, r);
        std::lock_guard<std::mutex> l(g_cacheMx);
        json e = {{"v", kCacheVersion}, {"stamp", stamp}, {"failed", !ok}, {"plugins", ok ? r["plugins"] : json::array()}};
        if (!ok) e["error"] = r.value("error", "failed");
        g_cache[it.path] = e;
      }
      size_t d = ++done;
      if (d % 4 == 0 || d == total) sendEvent("scan.progress", {{"done", d}, {"total", total}, {"current", it.path}});
    }
  };
  std::vector<std::thread> pool;
  for (int i = 0; i < 4; i++) pool.emplace_back(work);
  for (auto& t : pool) t.join();
  json plugins = json::array(), failed = json::array();
  {
    std::lock_guard<std::mutex> l(g_cacheMx);
    // drop cache entries whose files are gone, or that are not in any of the folders scanned this time
    std::set<std::string> seen;
    for (auto& it : items) seen.insert(it.path);
    for (auto it = g_cache.begin(); it != g_cache.end();) { if (!seen.count(it.key()) || !plat::fileExists(it.key())) it = g_cache.erase(it); else ++it; }
    for (auto& kv : g_cache.items()) {
      if (kv.value().value("failed", false)) failed.push_back({{"path", kv.key()}, {"error", kv.value().value("error", "")}});
      else for (auto& p : kv.value()["plugins"]) plugins.push_back(p);
    }
    saveCache();
  }
  sendEvent("scan.done", {{"plugins", plugins}, {"failed", failed}});
  g_scanning = false;
}

static json cachedList() {
  json plugins = json::array(), failed = json::array();
  std::lock_guard<std::mutex> l(g_cacheMx);
  for (auto& kv : g_cache.items()) {
    if (kv.value().value("failed", false)) failed.push_back({{"path", kv.key()}, {"error", kv.value().value("error", "")}});
    else for (auto& p : kv.value()["plugins"]) plugins.push_back(p);
  }
  return {{"plugins", plugins}, {"failed", failed}};
}

// ---------------------------------------------------------------- request handling
static json paramsJson(Plugin* p) {
  json a = json::array();
  for (auto& x : p->params()) a.push_back({{"id", x.id}, {"name", x.name}, {"units", x.units}, {"value", x.normalized}, {"text", x.text}, {"stepped", x.stepped}, {"steps", x.steps}, {"program", x.program}});
  return a;
}

static Plugin* needPlugin(const json& p) {
  Plugin* pl = g_engine->plugin(p.at("nodeId").get<int>());
  if (!pl) throw std::runtime_error("no such plugin");
  return pl;
}

static json handle(const std::string& m, const json& p) {
  // Tell the crash handler which plugin this request is about, so a crash inside the plugin can be blamed on it.
  int scopeNode = crash::kNone;
  if (p.is_object()) { auto it = p.find("nodeId"); if (it != p.end() && it->is_number_integer()) scopeNode = it->get<int>(); }
  crash::Scope crashScope(crash::g_mainNode, scopeNode);
#ifdef _WIN32
  if (m == "engine.info") return {{"version", VERSION}, {"platform", "windows"}, {"pluginWindows", true}, {"lv2", kHasLv2}};
#elif defined(__APPLE__)
  if (m == "engine.info") return {{"version", VERSION}, {"platform", "macos"}, {"pluginWindows", false}, {"lv2", kHasLv2}};
#else
  if (m == "engine.info") return {{"version", VERSION}, {"platform", "linux"}, {"pluginWindows", true}, {"lv2", kHasLv2}};
#endif
  if (m == "audio.devices") return g_engine->audioDevices();
  if (m == "audio.start") { std::string err; json r = g_engine->audioStart(p, err); if (!err.empty()) throw std::runtime_error(err); return r; }
  if (m == "audio.stop") { g_engine->audioStop(); return g_engine->audioStatus(); }
  if (m == "engine.setOptions") { if (p.contains("autoReconnect")) g_engine->setAutoReconnect(p["autoReconnect"].get<bool>()); return true; }
  if (m == "audio.status") return g_engine->audioStatus();
  if (m == "perf.get") return g_engine->perf(p.value("threads", false));
  if (m == "midi.inputs") return g_engine->midiInputs();
  if (m == "midi.setInputs") { std::vector<std::string> n; for (auto& x : p["names"]) n.push_back(x.get<std::string>()); g_engine->midiSetInputs(n); return true; }
  if (m == "midi.outputs") return g_engine->midiOutputs();
  if (m == "midi.setOutputs") { std::vector<std::string> n; for (auto& x : p["names"]) n.push_back(x.get<std::string>()); g_engine->midiSetOutputs(n); return true; }
  if (m == "midi.resolve") { std::vector<std::string> n; for (auto& x : p["names"]) n.push_back(x.get<std::string>()); return g_engine->midiResolve(n, p.value("output", false)); }
  if (m == "midi.setBindings") { g_engine->setBindings(p["bindings"]); return true; }
  if (m == "midi.setLearn") { g_engine->setLearn(p.value("on", false)); return true; }
  if (m == "plugin.sendMidi") { if (!g_engine->sendMidi(p["nodeId"], p["st"], p["d1"], p.value("d2", 0))) throw std::runtime_error("no such node"); return true; }
  if (m == "engine.panic") { g_engine->panic(); return true; }
  if (m == "transport.tempo") { g_engine->setTempo(p.value("bpm", 120.0)); return true; }
  if (m == "wire.setGain") { g_engine->setWireGain(p["id"], p["db"].get<double>()); return true; }
  if (m == "graph.set") { g_engine->setGraph(p); return true; }
  if (m == "monitor.start") { g_engine->monitorStart(p["wire"], p["kind"], p.value("lanes", 1), p.value("ref", std::string())); return true; }
  if (m == "monitor.stop") { g_engine->monitorStop(p["wire"], p["kind"]); return true; }
  if (m == "plugin.add") {
    json info; std::string err;
    std::snprintf(crash::g_loadPath, sizeof crash::g_loadPath, "%s", p["path"].get<std::string>().c_str());  // blamed if the plugin crashes while loading
    int id = g_engine->addPlugin(p["format"], p["path"], p["uid"], info, err);
    crash::g_loadPath[0] = 0;
    if (!id) throw std::runtime_error(err.empty() ? "could not load the plugin" : err);
    return info;
  }
  if (m == "plugin.remove") { int id = p["nodeId"]; guiClosed(id, false); g_engine->removeNode(id); return true; }
  if (m == "plugin.flags") { g_engine->setFlags(p["nodeId"], p); return true; }
  if (m == "plugin.params") return paramsJson(needPlugin(p));
  if (m == "plugin.setParam") return {{"text", needPlugin(p)->setParam(p["id"].get<std::string>(), p["value"].get<double>())}};
  if (m == "plugin.getState") return {{"state", needPlugin(p)->saveState()}};
  if (m == "plugin.setState") return {{"ok", needPlugin(p)->loadState(p["state"].get<std::string>())}};
  if (m == "plugin.guiOpen") {
    std::string err;
    needPlugin(p)->selfScale = p.value("selfScale", false);
    bool scaledSelf = false;
    if (!guiOpen(p["nodeId"], needPlugin(p), p.value("title", "Plugin"), p.value("x", INT_MIN), p.value("y", INT_MIN), p.value("center", 0), err, scaledSelf)) throw std::runtime_error(err);
    return {{"ok", true}, {"selfScale", scaledSelf}};
  }
  if (m == "plugin.guiClose") { guiClosed(p["nodeId"], false); return true; }
#ifdef _WIN32
  if (m == "plugin.guiInfo") {
    auto it = g_gui.find(p["nodeId"].get<int>());
    if (it == g_gui.end()) throw std::runtime_error("no window");
    RECT c{}, cr{};
    GetClientRect(it->second.hwnd, &c);
    HWND ch = GetWindow(it->second.hwnd, GW_CHILD);
    if (ch) GetWindowRect(ch, &cr);
    return {{"client", {c.right, c.bottom}}, {"child", {cr.right - cr.left, cr.bottom - cr.top}}, {"dpi", (int)GetDpiForWindow(it->second.hwnd)}};
  }
#endif
  if (m == "gui.closeAll") { guiCloseAll(); return true; }
  if (m == "scan.defaultPaths") return {{"vst3", plat::defaultPluginDirs("vst3")}, {"clap", plat::defaultPluginDirs("clap")}, {"lv2", kHasLv2 ? plat::defaultPluginDirs("lv2") : std::vector<std::string>()}};
  if (m == "scan.list") return cachedList();
  if (m == "scan.start") {
    if (g_scanning.exchange(true)) throw std::runtime_error("a scan is already running");
    std::vector<std::string> roots;
    for (auto& x : p["paths"]) roots.push_back(x.get<std::string>());
    std::thread(scanWorker, roots, p.value("force", false)).detach();
    return true;
  }
  throw std::runtime_error("unknown method " + m);
}

// ---------------------------------------------------------------- stdin reader and main loop
static std::mutex g_qMx;
static std::deque<std::string> g_queue;
static std::condition_variable g_qCv;
static bool g_eof = false;
#ifdef __linux__
static int g_wake[2] = {-1, -1};  // the reader thread writes here to wake the main loop
static void wakeMain() { if (g_wake[1] >= 0) { char c = 1; if (write(g_wake[1], &c, 1) < 0) { /* the pipe is full: the loop is already awake */ } } }
#endif
#ifdef _WIN32
static const UINT WM_REQ = WM_APP + 1, WM_EOF = WM_APP + 2;
#endif

static void readerThread() {
  std::string line;
  char buf[1 << 16];
  while (std::fgets(buf, sizeof buf, stdin)) {
    line += buf;
    if (line.empty() || line.back() != '\n') continue;
    { std::lock_guard<std::mutex> l(g_qMx); g_queue.push_back(line); }
    line.clear();
#ifdef _WIN32
    PostMessageW(g_msgWnd, WM_REQ, 0, 0);
#else
    g_qCv.notify_one();
#ifdef __linux__
    wakeMain();
#endif
#endif
  }
#ifdef _WIN32
  PostMessageW(g_msgWnd, WM_EOF, 0, 0);
#else
  { std::lock_guard<std::mutex> l(g_qMx); g_eof = true; }
  g_qCv.notify_one();
#ifdef __linux__
  wakeMain();
#endif
#endif
}

static void pump() {
  for (;;) {
    std::string line;
    { std::lock_guard<std::mutex> l(g_qMx); if (g_queue.empty()) return; line = g_queue.front(); g_queue.pop_front(); }
    json req = json::parse(line, nullptr, false);
    if (!req.is_object()) continue;
    json resp = {{"id", req.value("id", 0)}};
    try { resp["result"] = handle(req.value("method", ""), req.contains("params") ? req["params"] : json::object()); }
    catch (std::exception& e) { resp["error"] = e.what(); }
    sendLine(resp);
  }
}

#ifdef _WIN32
static LRESULT CALLBACK msgProc(HWND h, UINT m, WPARAM wp, LPARAM lp) {
  switch (m) {
    case WM_REQ: pump(); return 0;
    case WM_TIMER:
      if (g_engine) for (auto& e : g_engine->drainEvents()) sendLine(e);
      return 0;
    case WM_EOF: guiCloseAll(); g_engine->audioStop(); ExitProcess(0); return 0;
  }
  return DefWindowProcW(h, m, wp, lp);
}
#endif

static int scanFileMode(const std::string& path, const std::string& format) {
#ifdef _WIN32
  SetErrorMode(SEM_FAILCRITICALERRORS | SEM_NOGPFAULTERRORBOX);
  OleInitialize(nullptr);
#endif
  std::string err;
  std::vector<PluginDesc> d;
  if (format == "clap") d = scanClapFile(path, err);
#ifdef RIGOROUS_HAS_LV2
  else if (format == "lv2") d = scanLv2File(path, err);
#endif
  else d = scanVst3File(path, err);
  json j;
  if (d.empty() && !err.empty()) j = {{"error", err}};
  else { j["plugins"] = json::array(); for (auto& x : d) j["plugins"].push_back(x.toJson()); }
  std::printf("\n%s\n", j.dump().c_str());
  std::fflush(stdout);
  _exit(0);  // do not run plugin library teardown
}

int main(int argc, char** argv) {
#ifdef _WIN32
  SetProcessDpiAwarenessContext(DPI_AWARENESS_CONTEXT_PER_MONITOR_AWARE_V2);
#endif
  if (argc >= 4 && std::string(argv[1]) == "--scan-file") return scanFileMode(argv[2], argv[3]);
  crash::install();
#ifdef _WIN32
  _setmode(_fileno(stdout), _O_BINARY);
  _setmode(_fileno(stdin), _O_BINARY);
  OleInitialize(nullptr);
#endif
  g_mainThreadId = currentThreadId();
  loadCache();
  Engine engine;
  g_engine = &engine;

#ifdef _WIN32
  HINSTANCE inst = GetModuleHandleW(nullptr);
  WNDCLASSW wc{};
  wc.lpfnWndProc = msgProc; wc.hInstance = inst; wc.lpszClassName = L"RigorousMsg";
  RegisterClassW(&wc);
  WNDCLASSW gc{};
  gc.lpfnWndProc = guiProc; gc.hInstance = inst; gc.lpszClassName = GUI_CLASS; gc.hCursor = LoadCursor(nullptr, IDC_ARROW); gc.hbrBackground = (HBRUSH)(COLOR_BTNFACE + 1);
  RegisterClassW(&gc);
  g_msgWnd = CreateWindowExW(0, L"RigorousMsg", L"", 0, 0, 0, 0, 0, HWND_MESSAGE, nullptr, inst, nullptr);
  SetTimer(g_msgWnd, 1, 30, nullptr);

  std::thread(readerThread).detach();
  sendEvent("ready", {{"version", VERSION}});
  MSG msg;
  while (GetMessageW(&msg, nullptr, 0, 0) > 0) { TranslateMessage(&msg); DispatchMessageW(&msg); }
  return 0;
#elif defined(__linux__)
  // The loop sleeps in poll() on: the wake pipe (a request arrived), the X11 connection (window events), and the descriptors and
  // timers plugins registered for their windows.
  if (pipe(g_wake) == 0) { for (int fd : g_wake) fcntl(fd, F_SETFL, fcntl(fd, F_GETFL, 0) | O_NONBLOCK); }
  x11gui::onClosed = [](int nodeId, int x, int y) { sendEvent("gui.closed", {{"nodeId", nodeId}, {"x", x}, {"y", y}}); };
  std::thread(readerThread).detach();
  sendEvent("ready", {{"version", VERSION}});
  for (;;) {
    std::vector<pollfd> fds;
    fds.push_back({g_wake[0], POLLIN, 0});
    int xfd = x11gui::connectionFd();
    if (xfd >= 0) fds.push_back({xfd, POLLIN, 0});
    size_t first = fds.size();
    runloop::fillPoll(fds);
    poll(fds.data(), (nfds_t)fds.size(), runloop::nextTimeoutMs(30));
    if (fds[0].revents) { char buf[256]; while (read(g_wake[0], buf, sizeof buf) > 0) {} }
    runloop::dispatch(fds, first);
    x11gui::processEvents();
    { std::lock_guard<std::mutex> l(g_qMx); if (g_eof && g_queue.empty()) break; }
    pump();
    for (auto& e : engine.drainEvents()) sendLine(e);
  }
  guiCloseAll();
  engine.audioStop();
  return 0;
#else
  std::thread(readerThread).detach();
  sendEvent("ready", {{"version", VERSION}});
  for (;;) {
    {
      std::unique_lock<std::mutex> l(g_qMx);
      g_qCv.wait_for(l, std::chrono::milliseconds(30), [] { return !g_queue.empty() || g_eof; });
      if (g_eof && g_queue.empty()) break;
    }
    pump();
    for (auto& e : engine.drainEvents()) sendLine(e);
  }
  engine.audioStop();
  return 0;
#endif
}
