#include "platform.hpp"
#include <filesystem>
#include <fstream>
#include <sstream>
#include <thread>

#ifdef _WIN32
#include <shlobj.h>
#else
#include <dirent.h>
#include <dlfcn.h>
#include <fcntl.h>
#include <pwd.h>
#include <signal.h>
#include <spawn.h>
#include <sys/stat.h>
#include <sys/wait.h>
#include <unistd.h>
#ifdef __APPLE__
#include <mach-o/dyld.h>
#endif
extern char** environ;
#endif

namespace fs = std::filesystem;

std::atomic<uint64_t> g_mainThreadId{0};
std::atomic<uint64_t> g_audioThreadId{0};
uint64_t currentThreadId() {
#ifdef _WIN32
  return GetCurrentThreadId();
#else
  return (uint64_t)std::hash<std::thread::id>()(std::this_thread::get_id());
#endif
}

namespace plat {

void sleepMs(int ms) { std::this_thread::sleep_for(std::chrono::milliseconds(ms)); }

static std::string homeDir() {
#ifdef _WIN32
  return {};
#else
  if (const char* h = getenv("HOME")) return h;
  if (auto* pw = getpwuid(getuid())) return pw->pw_dir;
  return "/tmp";
#endif
}

std::string dataDir() {
  fs::path d;
#ifdef _WIN32
  // RIGOROUS_DATA_DIR: used by the tests, so that they do not change the real plugin cache
  wchar_t buf[MAX_PATH];
  DWORD n = GetEnvironmentVariableW(L"RIGOROUS_DATA_DIR", buf, MAX_PATH);
  if (n > 0 && n < MAX_PATH) d = buf;
  else {
    SHGetFolderPathW(nullptr, CSIDL_APPDATA, nullptr, 0, buf);
    d = fs::path(buf) / "Rigorous";
  }
#else
  const char* own = getenv("RIGOROUS_DATA_DIR");
#ifdef __APPLE__
  d = fs::path(homeDir()) / "Library" / "Application Support" / "Rigorous";
#else
  const char* x = getenv("XDG_CONFIG_HOME");
  d = (x && *x ? fs::path(x) : fs::path(homeDir()) / ".config") / "Rigorous";
#endif
  if (own && *own) d = own;
#endif
  std::error_code ec;
  fs::create_directories(d, ec);
#ifdef _WIN32
  return narrow(d.wstring());
#else
  return d.string();
#endif
}

std::vector<std::string> defaultPluginDirs(const std::string& format) {
  std::vector<std::string> v;
  if (format == "lv2") {
    // where lilv looks by default (LV2_PATH overrides it); there is no standard folder on Windows beyond these
#ifdef _WIN32
    wchar_t buf[MAX_PATH];
    if (SUCCEEDED(SHGetFolderPathW(nullptr, CSIDL_APPDATA, nullptr, 0, buf))) v.push_back(narrow(buf) + "\LV2");
    if (SUCCEEDED(SHGetFolderPathW(nullptr, CSIDL_PROGRAM_FILES_COMMON, nullptr, 0, buf))) v.push_back(narrow(buf) + "\LV2");
#elif defined(__APPLE__)
    v.push_back(homeDir() + "/.lv2");
    v.push_back(homeDir() + "/Library/Audio/Plug-Ins/LV2");
    v.push_back("/Library/Audio/Plug-Ins/LV2");
#else
    v.push_back(homeDir() + "/.lv2");
    v.push_back("/usr/lib/lv2");
    v.push_back("/usr/local/lib/lv2");
    v.push_back("/usr/lib64/lv2");
    if (const char* x = getenv("LV2_PATH")) { std::string s = x; size_t a = 0; while (a <= s.size()) { size_t b = s.find(':', a); if (b == std::string::npos) b = s.size(); if (b > a) v.push_back(s.substr(a, b - a)); a = b + 1; } }
#endif
    return v;
  }
  bool vst3 = format == "vst3";
#ifdef _WIN32
  wchar_t buf[MAX_PATH];
  const char* sub = vst3 ? "VST3" : "CLAP";
  if (SUCCEEDED(SHGetFolderPathW(nullptr, CSIDL_PROGRAM_FILES_COMMON, nullptr, 0, buf))) v.push_back(narrow(buf) + "\\" + sub);
  if (SUCCEEDED(SHGetFolderPathW(nullptr, CSIDL_LOCAL_APPDATA, nullptr, 0, buf))) v.push_back(narrow(buf) + "\\Programs\\Common\\" + sub);
#elif defined(__APPLE__)
  std::string sub = vst3 ? "VST3" : "CLAP";
  v.push_back("/Library/Audio/Plug-Ins/" + sub);
  v.push_back(homeDir() + "/Library/Audio/Plug-Ins/" + sub);
#else
  std::string sub = vst3 ? "vst3" : "clap";
  v.push_back(homeDir() + "/." + sub);
  v.push_back("/usr/lib/" + sub);
  v.push_back("/usr/local/lib/" + sub);
  v.push_back("/usr/lib64/" + sub);
#endif
  return v;
}

std::string exePath() {
#ifdef _WIN32
  wchar_t buf[MAX_PATH * 2];
  GetModuleFileNameW(nullptr, buf, (DWORD)std::size(buf));
  return narrow(buf);
#elif defined(__APPLE__)
  char buf[4096];
  uint32_t n = sizeof buf;
  if (_NSGetExecutablePath(buf, &n) == 0) { std::error_code ec; return fs::canonical(buf, ec).string(); }
  return {};
#else
  char buf[4096];
  ssize_t n = readlink("/proc/self/exe", buf, sizeof buf - 1);
  return n > 0 ? std::string(buf, (size_t)n) : std::string();
#endif
}

ChildResult runScanChild(const std::string& file, const std::string& format, int timeoutMs) {
  ChildResult res;
#ifdef _WIN32
  wchar_t tmpDir[MAX_PATH], tmpFile[MAX_PATH];
  GetTempPathW(MAX_PATH, tmpDir);
  GetTempFileNameW(tmpDir, L"rgs", 0, tmpFile);
  SECURITY_ATTRIBUTES sa{sizeof sa, nullptr, TRUE};
  HANDLE out = CreateFileW(tmpFile, GENERIC_WRITE, FILE_SHARE_READ, &sa, CREATE_ALWAYS, FILE_ATTRIBUTE_TEMPORARY, nullptr);
  HANDLE in = CreateFileW(L"NUL", GENERIC_READ, FILE_SHARE_READ | FILE_SHARE_WRITE, &sa, OPEN_EXISTING, 0, nullptr);
  STARTUPINFOW si{};
  si.cb = sizeof si; si.dwFlags = STARTF_USESTDHANDLES; si.hStdOutput = out; si.hStdError = out; si.hStdInput = in;
  std::wstring cmd = L"\"" + widen(exePath()) + L"\" --scan-file \"" + widen(file) + L"\" " + widen(format);
  PROCESS_INFORMATION pi{};
  if (CreateProcessW(nullptr, cmd.data(), nullptr, nullptr, TRUE, CREATE_NO_WINDOW, nullptr, nullptr, &si, &pi)) {
    res.started = true;
    if (WaitForSingleObject(pi.hProcess, (DWORD)timeoutMs) == WAIT_TIMEOUT) { TerminateProcess(pi.hProcess, 1); res.timedOut = true; }
    else { DWORD code = 0; GetExitCodeProcess(pi.hProcess, &code); res.exitCode = (int)code; }
    CloseHandle(pi.hProcess); CloseHandle(pi.hThread);
  }
  CloseHandle(out); CloseHandle(in);
  { std::ifstream f(tmpFile, std::ios::binary); std::stringstream ss; ss << f.rdbuf(); res.output = ss.str(); }
  DeleteFileW(tmpFile);
#else
  char tmpl[] = "/tmp/rigorous-scan-XXXXXX";
  int fd = mkstemp(tmpl);
  if (fd < 0) return res;
  std::string exe = exePath();
  std::vector<std::string> args = {exe, "--scan-file", file, format};
  std::vector<char*> argv;
  for (auto& a : args) argv.push_back(a.data());
  argv.push_back(nullptr);
  posix_spawn_file_actions_t fa;
  posix_spawn_file_actions_init(&fa);
  posix_spawn_file_actions_adddup2(&fa, fd, 1);
  posix_spawn_file_actions_adddup2(&fa, fd, 2);
  posix_spawn_file_actions_addopen(&fa, 0, "/dev/null", O_RDONLY, 0);
  pid_t pid = 0;
  if (posix_spawn(&pid, exe.c_str(), &fa, nullptr, argv.data(), environ) == 0) {
    res.started = true;
    int waited = 0, status = 0;
    for (;;) {
      pid_t r = waitpid(pid, &status, WNOHANG);
      if (r == pid) { res.exitCode = WIFEXITED(status) ? WEXITSTATUS(status) : 128 + (WIFSIGNALED(status) ? WTERMSIG(status) : 0); break; }
      if (waited >= timeoutMs) { kill(pid, SIGKILL); waitpid(pid, &status, 0); res.timedOut = true; break; }
      usleep(20000); waited += 20;
    }
  }
  posix_spawn_file_actions_destroy(&fa);
  close(fd);
  { std::ifstream f(tmpl, std::ios::binary); std::stringstream ss; ss << f.rdbuf(); res.output = ss.str(); }
  unlink(tmpl);
#endif
  return res;
}

#ifndef _WIN32
// A macOS bundle keeps its code in Contents/MacOS/<name>.
static std::string bundleExecutable(const std::string& path) {
  std::error_code ec;
  if (!fs::is_directory(path, ec)) return path;
  fs::path macos = fs::path(path) / "Contents" / "MacOS";
  if (fs::is_directory(macos, ec))
    for (auto& e : fs::directory_iterator(macos, ec)) if (e.is_regular_file(ec)) return e.path().string();
  return path;
}
#endif

void* openLibrary(const std::string& path, std::string& err) {
#ifdef _WIN32
  HMODULE h = LoadLibraryW(widen(path).c_str());
  if (!h) err = "LoadLibrary failed (" + std::to_string(GetLastError()) + ")";
  return h;
#else
  void* h = dlopen(bundleExecutable(path).c_str(), RTLD_NOW | RTLD_LOCAL);
  if (!h) { const char* e = dlerror(); err = e ? e : "dlopen failed"; }
  return h;
#endif
}
void* librarySymbol(void* lib, const char* name) {
#ifdef _WIN32
  return reinterpret_cast<void*>(GetProcAddress((HMODULE)lib, name));
#else
  return dlsym(lib, name);
#endif
}
void closeLibrary(void* lib) {
#ifdef _WIN32
  FreeLibrary((HMODULE)lib);
#else
  dlclose(lib);
#endif
}

bool fileExists(const std::string& path) {
  std::error_code ec;
#ifdef _WIN32
  return fs::exists(widen(path), ec);
#else
  return fs::exists(path, ec);
#endif
}
bool isDirectory(const std::string& path) {
  std::error_code ec;
#ifdef _WIN32
  return fs::is_directory(widen(path), ec);
#else
  return fs::is_directory(path, ec);
#endif
}
std::string fileStamp(const std::string& path) {
  std::error_code ec;
#ifdef _WIN32
  auto t = fs::last_write_time(widen(path), ec);
#else
  auto t = fs::last_write_time(path, ec);
#endif
  return ec ? std::string() : std::to_string((long long)t.time_since_epoch().count());
}

}  // namespace plat
