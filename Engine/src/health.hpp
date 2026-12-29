// What the engine keeps to notice, describe and recover from trouble in the audio and MIDI chain. Used by engine.cpp and watch.cpp.
#pragma once
#include <array>
#include <atomic>
#include <chrono>
#include <cstdint>

inline uint64_t wallNs() { return (uint64_t)std::chrono::duration_cast<std::chrono::nanoseconds>(std::chrono::steady_clock::now().time_since_epoch()).count(); }

// One audio block in which something went wrong. The audio thread writes these; the main thread adds them up and logs them.
struct BlockReport {
  enum : uint8_t {
    Slow = 1,     // the block took longer to make than it lasts
    Late = 2,     // the system called us long after the block was due
    Driver = 4,   // the audio driver reported a dropout
    Clip = 8,     // the output went over full scale
    Invalid = 16  // the output held NaN or infinity (it is muted)
  };
  uint8_t what = 0;
  float blockMs = 0, gapMs = 0;        // time spent making the block / time since the last one started
  int slowNode = 0; float slowMs = 0;  // the plugin that took longest in this block
  float peak = 0;                      // the largest sample (1 = full scale)
  int badNode = 0;                     // the first plugin whose output was not valid
  uint32_t faults = 0;                 // times this thread waited for memory to be read back from disk (Linux)
};

struct ReportRing {
  static constexpr uint32_t N = 1024;
  std::array<BlockReport, N> buf{};
  std::atomic<uint32_t> head{0}, tail{0};
  void push(const BlockReport& r) {  // when full, the newest is dropped
    uint32_t h = head.load(std::memory_order_relaxed);
    if (h - tail.load(std::memory_order_acquire) >= N) return;
    buf[h % N] = r;
    head.store(h + 1, std::memory_order_release);
  }
  bool pop(BlockReport& r) {
    uint32_t t = tail.load(std::memory_order_relaxed);
    if (t == head.load(std::memory_order_acquire)) return false;
    r = buf[t % N];
    tail.store(t + 1, std::memory_order_release);
    return true;
  }
};

// What a MIDI input has left pressed, so it can be let go when the device disappears: its own note-offs will never come.
// Explicit note-offs are used because many VST3 plugins do not receive the "all notes off" controller. Audio thread only.
struct HeldMidi {
  uint64_t notes[16][2] = {};
  uint16_t sustain = 0, bend = 0;  // one bit per channel
  void track(uint8_t st, uint8_t d1, uint8_t d2) {
    int ch = st & 0x0F;
    uint16_t cb = (uint16_t)(1u << ch);
    uint64_t nb = 1ull << (d1 & 63);
    switch (st & 0xF0) {
      case 0x90: if (d2) { notes[ch][(d1 & 127) >> 6] |= nb; break; } [[fallthrough]];
      case 0x80: notes[ch][(d1 & 127) >> 6] &= ~nb; break;
      case 0xB0: if (d1 == 64) sustain = (uint16_t)(d2 >= 64 ? sustain | cb : sustain & ~cb); break;
      case 0xE0: bend = (uint16_t)(d1 != 0 || d2 != 64 ? bend | cb : bend & ~cb); break;
    }
  }
  template <class Push>
  void release(Push push) {
    for (int ch = 0; ch < 16; ch++) {
      for (int n = 0; n < 128; n++) if (notes[ch][n >> 6] >> (n & 63) & 1) push((uint8_t)(0x80 | ch), (uint8_t)n, (uint8_t)0);
      if (sustain >> ch & 1) push((uint8_t)(0xB0 | ch), (uint8_t)64, (uint8_t)0);
      if (bend >> ch & 1) push((uint8_t)(0xE0 | ch), (uint8_t)0, (uint8_t)64);
      notes[ch][0] = notes[ch][1] = 0;
    }
    sustain = bend = 0;
  }
};
