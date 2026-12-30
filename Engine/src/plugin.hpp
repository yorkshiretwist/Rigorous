// The interface every hosted plugin format implements.
#pragma once
#include "common.hpp"

struct ParamInfo {
  std::string id;      // format specific id, as a string
  std::string name;
  std::string units;
  double normalized = 0;  // 0..1
  std::string text;       // display text for the current value
  bool stepped = false;
  int steps = 0;
  bool program = false;   // selects a preset or program (a trigger sweeping it would load presets)
};

struct PluginDesc {
  std::string format;    // "vst3" | "clap" | "lv2"
  std::string path;
  std::string uid;
  std::string name;
  std::string vendor;
  std::string kind;      // "Instrument" | "Effect"
  std::vector<std::string> cats;  // what the plugin says it is, in its format's own words: "Reverb" (VST3), "reverb" (CLAP), "ReverbPlugin" (LV2)
  // Keeps a category once. Categories are plain ASCII words in all three formats; anything else is a fault in the plugin and would not
  // survive as JSON, so it is left out.
  void addCat(const std::string& c) {
    if (c.empty() || std::find(cats.begin(), cats.end(), c) != cats.end()) return;
    for (unsigned char ch : c) if (ch < 0x20 || ch > 0x7e) return;
    cats.push_back(c);
  }
  json toJson() const { return {{"format", format}, {"path", path}, {"uid", uid}, {"name", name}, {"vendor", vendor}, {"kind", kind}, {"cats", cats}}; }
};

class Plugin {
 public:
  virtual ~Plugin() = default;
  // main thread
  virtual bool prepare(double sampleRate, int maxBlock) = 0;
  virtual std::vector<ParamInfo> params() = 0;
  virtual std::string setParam(const std::string& id, double normalized) = 0;  // returns the display text
  virtual std::string paramText(const std::string&, double) { return {}; }      // display text for a value
  virtual std::string saveState() = 0;                  // base64 text, empty if unsupported
  virtual bool loadState(const std::string& state) = 0;
  virtual bool hasGui() = 0;
  virtual bool guiOpen(HWND parent, int& w, int& h, bool& resizable) = 0;  // attach the plugin UI to a child of `parent`
  virtual void guiSize(int w, int h) = 0;                                  // the window was resized by the user
  virtual void guiClose() = 0;
  // A plugin whose window is its own top-level window (an LV2 "external UI"): the host makes no window for it, and guiOpen is given no parent.
  virtual bool guiExternal() { return false; }
  virtual void guiRaise() {}  // show an already open window of that kind again, in front
  // The window moved to a monitor with a different DPI: tell the plugin and return the client size it wants.
  virtual bool guiDpi(UINT dpi, int& w, int& h) = 0;
  // audio thread
  // `midiOut` is cleared by the caller; a plugin with a MIDI output adds what it plays during this block (frames are offsets in the block).
  virtual void process(float** in, float** out, int frames, const MidiBuf& midi, MidiBuf& midiOut, const Transport& t) = 0;

  int numIn = 0, numOut = 0;               // output channels exposed: every output bus/port one after another, main one first
  std::vector<int> outBusEnds;             // numOut after each output bus (so the bus boundaries)
  int autoOut = 0;                         // how many of those channels belong to the buses that are on by default
  bool acceptsMidi = false;
  bool producesMidi = false;               // the plugin has a note/event output
  std::string name, vendor;
  // Scale factor to send for a window at this DPI. A plugin that scales itself to the system DPI wants only the difference.
#ifdef _WIN32
  float scaleFor(UINT dpi) const { return selfScale ? dpi / (float)GetDpiForSystem() : dpi / 96.f; }
#else
  float scaleFor(UINT dpi) const { return dpi / 96.f; }
#endif
  bool selfScale = false;  // the plugin scales its own window to the screen: do not send it a scale factor
  // Called when the plugin itself changes a parameter (its window was used): id and normalized value, or "*" when many changed (any thread).
  std::function<void(const std::string& id, double value)> onEdit;
  std::function<void(int w, int h)> requestResize;  // plugin asks for a different window size (main thread)
  std::function<void()> requestClose;               // the plugin's window ended by itself and should be closed (main thread; set while the window is open)
};

std::unique_ptr<Plugin> loadVst3(const std::string& path, const std::string& uid, std::string& err);
std::unique_ptr<Plugin> loadClap(const std::string& path, const std::string& uid, std::string& err);
#ifdef RIGOROUS_HAS_LV2
std::unique_ptr<Plugin> loadLv2(const std::string& bundlePath, const std::string& uri, std::string& err);
std::vector<PluginDesc> scanLv2File(const std::string& bundlePath, std::string& err);  // the plugins in one .lv2 bundle folder
#endif
std::vector<PluginDesc> scanVst3File(const std::string& path, std::string& err);
std::vector<PluginDesc> scanClapFile(const std::string& path, std::string& err);
