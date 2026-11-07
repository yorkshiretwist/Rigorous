// Shared types and helpers for the Rigorous engine.
#pragma once
#ifdef _WIN32
#include <windows.h>
#else
using HWND = void*;
using UINT = unsigned int;
#endif
#include <algorithm>
#include <array>
#include <atomic>
#include <cstdint>
#include <cstdio>
#include <climits>
#include <cmath>
#include <cstring>
#include <functional>
#include <memory>
#include <mutex>
#include <string>
#include <vector>
#include <nlohmann/json.hpp>

using json = nlohmann::json;

// All diagnostics go to stderr: stdout is reserved for the JSON protocol.
#define LOGF(...) do { std::fprintf(stderr, "[engine] " __VA_ARGS__); std::fprintf(stderr, "\n"); std::fflush(stderr); } while (0)

#ifdef _WIN32
inline std::wstring widen(const std::string& s) {
  if (s.empty()) return {};
  int n = MultiByteToWideChar(CP_UTF8, 0, s.data(), (int)s.size(), nullptr, 0);
  std::wstring w(n, 0);
  MultiByteToWideChar(CP_UTF8, 0, s.data(), (int)s.size(), w.data(), n);
  return w;
}
inline std::string narrow(const std::wstring& w) {
  if (w.empty()) return {};
  int n = WideCharToMultiByte(CP_UTF8, 0, w.data(), (int)w.size(), nullptr, 0, nullptr, nullptr);
  std::string s(n, 0);
  WideCharToMultiByte(CP_UTF8, 0, w.data(), (int)w.size(), s.data(), n, nullptr, nullptr);
  return s;
}

#endif

inline std::string b64encode(const uint8_t* d, size_t n) {
  static const char* T = "ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/";
  std::string o;
  o.reserve((n + 2) / 3 * 4);
  for (size_t i = 0; i < n; i += 3) {
    uint32_t v = d[i] << 16 | (i + 1 < n ? d[i + 1] << 8 : 0) | (i + 2 < n ? d[i + 2] : 0);
    o += T[v >> 18 & 63]; o += T[v >> 12 & 63];
    o += i + 1 < n ? T[v >> 6 & 63] : '='; o += i + 2 < n ? T[v & 63] : '=';
  }
  return o;
}
inline std::vector<uint8_t> b64decode(const std::string& s) {
  std::vector<uint8_t> o;
  int val = 0, bits = -8;
  for (unsigned char c : s) {
    int d = c >= 'A' && c <= 'Z' ? c - 'A' : c >= 'a' && c <= 'z' ? c - 'a' + 26 : c >= '0' && c <= '9' ? c - '0' + 52 : c == '+' ? 62 : c == '/' ? 63 : -1;
    if (d < 0) continue;
    val = (val << 6) + d; bits += 6;
    if (bits >= 0) { o.push_back((uint8_t)(val >> bits & 0xFF)); bits -= 8; }
  }
  return o;
}

// A channel-voice MIDI message at a frame offset inside the current block.
struct MidiEv { uint32_t frame; uint8_t st, d1, d2; };

// Fixed capacity so the audio thread never allocates.
struct MidiBuf {
  static constexpr int CAP = 1024;
  std::array<MidiEv, CAP> ev;
  int n = 0;
  void clear() { n = 0; }
  void push(const MidiEv& e) { if (n < CAP) ev[n++] = e; }
  void sortByFrame() {
    for (int i = 1; i < n; i++) { MidiEv x = ev[i]; int j = i - 1; while (j >= 0 && ev[j].frame > x.frame) { ev[j + 1] = ev[j]; j--; } ev[j + 1] = x; }
  }
};

struct Transport { double bpm = 120.0; double sampleRate = 48000.0; int64_t samples = 0; };

// Thread ids used by the host extensions that plugins ask about.
extern std::atomic<uint64_t> g_mainThreadId;
extern std::atomic<uint64_t> g_audioThreadId;
uint64_t currentThreadId();
