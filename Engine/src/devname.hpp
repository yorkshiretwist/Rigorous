// Stable device names.
//
// The system decorates device names with things that depend on where a device is plugged in or on the order the system lists
// devices in, so the same keyboard can be called "Oxygen 25 2" in one USB port and "Oxygen 25 3" in another:
//   Windows (WinMM) RtMidi appends the port number:        "Oxygen 25 2"
//   Linux (ALSA)    RtMidi appends the client and port id: "Oxygen 25:Oxygen 25 MIDI 1 24:0"
//   Windows audio   the interface number is in brackets:   "Speakers (2- USB Audio Device)"
// macOS (CoreMIDI) and JACK names carry no such number, so they pass through unchanged.
//
// Projects and settings refer to devices by the canonical name (the name without that decoration), and a stored name is matched
// to a live port by canonical name. Names stored by older versions (which still carry the decoration) are matched too.
// Header only, no dependencies, so it can be tested on its own.
#pragma once
#include <cctype>
#include <string>
#include <vector>

namespace devnames {

#ifdef _WIN32
constexpr bool kWinMm = true;
#else
constexpr bool kWinMm = false;
#endif

inline bool allDigits(const std::string& s, size_t from, size_t to) {
  if (from >= to) return false;
  for (size_t i = from; i < to; i++) if (!std::isdigit((unsigned char)s[i])) return false;
  return true;
}

// "Name 24:0" -> "Name" (the ALSA client and port ids). Anything else is left alone.
inline std::string stripAlsaIds(const std::string& s) {
  size_t colon = s.rfind(':');
  if (colon == std::string::npos || colon == 0) return s;
  size_t sp = s.rfind(' ', colon);
  if (sp == std::string::npos) return s;
  if (!allDigits(s, sp + 1, colon) || !allDigits(s, colon + 1, s.size())) return s;
  return s.substr(0, sp);
}

// "Name 2" -> "Name": one trailing number separated by a space. Only used for WinMM names, which always carry one.
inline std::string stripTrailingNumber(const std::string& s) {
  size_t sp = s.rfind(' ');
  if (sp == std::string::npos || sp == 0 || !allDigits(s, sp + 1, s.size())) return s;
  return s.substr(0, sp);
}

// The canonical name of the MIDI port that the system lists at `index` as `raw`.
inline std::string midiCanonical(const std::string& raw, unsigned index, bool winmm = kWinMm) {
  std::string s = stripAlsaIds(raw);
  if (winmm) {
    std::string suffix = " " + std::to_string(index);
    if (s.size() > suffix.size() && s.compare(s.size() - suffix.size(), suffix.size(), suffix) == 0) s.resize(s.size() - suffix.size());
    else s = stripTrailingNumber(s);  // the list changed since the index was added: still a WinMM name
  }
  return s;
}

// Canonical names of a whole port list. Two ports that end up with the same name (two identical devices) get " #2", " #3", ...
// in list order, so each stays addressable.
inline std::vector<std::string> midiCanonicalList(const std::vector<std::string>& raw, bool winmm = kWinMm) {
  std::vector<std::string> out;
  for (size_t i = 0; i < raw.size(); i++) {
    std::string base = midiCanonical(raw[i], (unsigned)i, winmm), name = base;
    int n = 1;
    for (;;) {
      bool taken = false;
      for (auto& o : out) if (o == name) { taken = true; break; }
      if (!taken) break;
      name = base + " #" + std::to_string(++n);
    }
    out.push_back(name);
  }
  return out;
}

// Which port a stored name means, or -1. In order: the exact system name, the canonical name, and a name stored by an older
// version (system name from another moment, e.g. "Oxygen 25 2" when the port is now listed as "Oxygen 25 3").
inline int midiResolve(const std::string& stored, const std::vector<std::string>& raw, const std::vector<std::string>& canon, bool winmm = kWinMm) {
  for (size_t i = 0; i < raw.size(); i++) if (raw[i] == stored) return (int)i;
  for (size_t i = 0; i < canon.size(); i++) if (canon[i] == stored) return (int)i;
  std::string legacy = stripAlsaIds(stored);
  if (winmm) legacy = stripTrailingNumber(legacy);
  int found = -1;
  for (size_t i = 0; i < canon.size(); i++)
    if (canon[i] == legacy) { found = (int)i; break; }
  return found;
}

// Audio devices: "Speakers (2- USB Audio Device)" -> "Speakers (USB Audio Device)". The change is idempotent, so a stored name
// and a live name are compared by canonicalising both.
inline std::string audioCanonical(const std::string& raw) {
  std::string out;
  for (size_t i = 0; i < raw.size(); i++) {
    out += raw[i];
    if (raw[i] == '(') {
      size_t j = i + 1;
      while (j < raw.size() && std::isdigit((unsigned char)raw[j])) j++;
      if (j > i + 1 && j + 1 < raw.size() && raw[j] == '-' && raw[j + 1] == ' ') i = j + 1;  // skip "2- "
    }
  }
  return stripAlsaIds(out);
}

// Which of `names` a stored audio device name means: an exact match, else the only one with the same canonical name, else -1.
inline int audioResolve(const std::string& stored, const std::vector<std::string>& names) {
  for (size_t i = 0; i < names.size(); i++) if (names[i] == stored) return (int)i;
  std::string c = audioCanonical(stored);
  int found = -1;
  for (size_t i = 0; i < names.size(); i++)
    if (audioCanonical(names[i]) == c) { if (found >= 0) return -1; found = (int)i; }
  return found;
}

}  // namespace devnames
