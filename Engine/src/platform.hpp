// The few things that differ between Windows, Linux and macOS.
#pragma once
#include "common.hpp"

namespace plat {

// Where Rigorous keeps the plugin cache (created if needed).
std::string dataDir();

// Folders searched for plugins by default. format is "vst3", "clap" or "lv2".
std::vector<std::string> defaultPluginDirs(const std::string& format);

// Full path of this program.
std::string exePath();

// Runs `exe --scan-file <file> <format>` and captures what it prints. Kills it after timeoutMs.
struct ChildResult { bool started = false, timedOut = false; int exitCode = -1; std::string output; };
ChildResult runScanChild(const std::string& file, const std::string& format, int timeoutMs);

// Shared libraries. For a macOS bundle (.clap/.vst3 directory) the executable inside is found.
void* openLibrary(const std::string& path, std::string& err);
void* librarySymbol(void* lib, const char* name);
void closeLibrary(void* lib);

void sleepMs(int ms);

// Last write time as a comparable string, "" if the file is missing.
std::string fileStamp(const std::string& path);
bool fileExists(const std::string& path);
bool isDirectory(const std::string& path);

}  // namespace plat
