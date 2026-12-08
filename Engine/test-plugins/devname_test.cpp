// Unit test for the device-name rules in src/devname.hpp. No audio or MIDI hardware needed; the platform is passed in, so the
// Windows, Linux and macOS rules are all checked on whichever machine runs it.
#include "devname.hpp"
#include <cstdio>
using namespace devnames;

static int failures = 0;
#define CHECK(c) do { if (!(c)) { std::printf("FAIL line %d: %s\n", __LINE__, #c); failures++; } } while (0)
using V = std::vector<std::string>;

int main() {
  // Windows: RtMidi appends the port index, which changes with the USB port
  CHECK(midiCanonical("Oxygen 25 2", 2, true) == "Oxygen 25");
  CHECK(midiCanonical("Oxygen 25 3", 3, true) == "Oxygen 25");
  CHECK(midiCanonical("Launchpad Mini 2 0", 0, true) == "Launchpad Mini 2");  // the number that belongs to the name survives
  CHECK(midiCanonical("MIDIIN2 (Oxygen 25) 4", 4, true) == "MIDIIN2 (Oxygen 25)");
  // Linux: client:port ids
  CHECK(midiCanonical("Oxygen 25:Oxygen 25 MIDI 1 24:0", 1, false) == "Oxygen 25:Oxygen 25 MIDI 1");
  CHECK(midiCanonical("Oxygen 25:Oxygen 25 MIDI 1 32:0", 1, false) == "Oxygen 25:Oxygen 25 MIDI 1");
  // macOS and JACK: nothing to remove, including names that end in a number
  CHECK(midiCanonical("Launchpad Mini 2", 0, false) == "Launchpad Mini 2");
  CHECK(midiCanonical("system:midi_capture_1", 0, false) == "system:midi_capture_1");

  // a keyboard moved to another port is still the same device
  V before = {"Midi Through 0", "Oxygen 25 1"}, after = {"Midi Through 0", "Keystation 2", "Oxygen 25 2"};
  V cb = midiCanonicalList(before, true), ca = midiCanonicalList(after, true);
  CHECK(cb[1] == "Oxygen 25");
  CHECK(midiResolve(cb[1], after, ca, true) == 2);
  CHECK(midiResolve("Oxygen 25 1", after, ca, true) == 2);  // the name an older version saved
  CHECK(midiResolve("Oxygen 25 2", after, ca, true) == 2);  // exact system name
  CHECK(midiResolve("Nothing 9", after, ca, true) == -1);
  // an unplugged device is not mistaken for another one whose name starts the same
  CHECK(midiResolve("Oxygen 25", V{"Oxygen 49 0"}, midiCanonicalList(V{"Oxygen 49 0"}, true), true) == -1);
  // Linux: the client id changed
  V la = {"Oxygen 25:Oxygen 25 MIDI 1 32:0"}, lc = midiCanonicalList(la, false);
  CHECK(midiResolve("Oxygen 25:Oxygen 25 MIDI 1 24:0", la, lc, false) == 0);
  CHECK(midiResolve("Oxygen 25:Oxygen 25 MIDI 1", la, lc, false) == 0);
  // macOS: a canonical name that ends in a number is not stripped
  V ma = {"Launchpad Mini 2"}, mc = midiCanonicalList(ma, false);
  CHECK(midiResolve("Launchpad Mini 2", ma, mc, false) == 0);

  // two identical devices stay addressable
  V twins = midiCanonicalList(V{"Oxygen 25 1", "Oxygen 25 2"}, true);
  CHECK(twins[0] == "Oxygen 25" && twins[1] == "Oxygen 25 #2");
  CHECK(midiResolve("Oxygen 25 #2", V{"Oxygen 25 1", "Oxygen 25 2"}, twins, true) == 1);

  // audio
  CHECK(audioCanonical("Speakers (2- USB Audio Device)") == "Speakers (USB Audio Device)");
  CHECK(audioCanonical("Speakers (USB Audio Device)") == "Speakers (USB Audio Device)");
  CHECK(audioCanonical("Speakers (Realtek(R) Audio)") == "Speakers (Realtek(R) Audio)");
  CHECK(audioCanonical("Focusrite USB ASIO") == "Focusrite USB ASIO");
  V au = {"Speakers (Realtek Audio)", "Speakers (3- USB Audio Device)"};
  CHECK(audioResolve("Speakers (2- USB Audio Device)", au) == 1);
  CHECK(audioResolve("Speakers (USB Audio Device)", au) == 1);
  CHECK(audioResolve("Speakers (3- USB Audio Device)", au) == 1);
  CHECK(audioResolve("Headphones (USB Audio Device)", au) == -1);
  V amb = {"Speakers (2- USB Audio Device)", "Speakers (3- USB Audio Device)"};
  CHECK(audioResolve("Speakers (4- USB Audio Device)", amb) == -1);  // two identical interfaces: do not guess
  CHECK(audioResolve("Speakers (3- USB Audio Device)", amb) == 1);

  std::printf(failures ? "%d FAILED\n" : "all device name tests passed\n", failures);
  return failures ? 1 : 0;
}
