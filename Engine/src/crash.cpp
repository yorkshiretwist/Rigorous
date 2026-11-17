#include "crash.hpp"

#include <csignal>
#include <initializer_list>
#include <cstdio>
#include <cstdlib>
#include <cstring>
#ifdef _WIN32
#include <windows.h>
#else
#include <fcntl.h>
#include <unistd.h>
#endif

namespace crash {

static char g_path[1024] = {0};

// Builds the report with plain C calls only (no allocation, no C++ streams): the process is already in a bad state.
static int formatReport(char* buf, int cap, const char* reason) {
  int a = g_audioNode.load(std::memory_order_relaxed), m = g_mainNode.load(std::memory_order_relaxed);
  if (g_loadPath[0] && a == kNone && m == kNone) {
    // a crash while a plugin was loading: name its file (backslashes and quotes escaped; the path is cut short rather than overflow)
    char esc[400];
    int k = 0;
    for (const char* c = g_loadPath; *c && k < (int)sizeof esc - 3; c++) {
      if (*c == '\\' || *c == '"') esc[k++] = '\\';
      if ((unsigned char)*c >= 0x20) esc[k++] = *c;
    }
    esc[k] = 0;
    return std::snprintf(buf, cap, "{\"node\":null,\"where\":\"load\",\"path\":\"%s\",\"reason\":\"%s\"}\n", esc, reason);
  }
  // the audio thread is the likelier culprit when both are inside a plugin: it runs for every block
  int node = a != kNone ? a : m;
  const char* where = a != kNone ? "audio" : "main";
  if (node == kNone) return std::snprintf(buf, cap, "{\"node\":null,\"where\":\"unknown\",\"reason\":\"%s\"}\n", reason);
  return std::snprintf(buf, cap, "{\"node\":%d,\"where\":\"%s\",\"reason\":\"%s\"}\n", node, where, reason);
}

static void writeReport(const char* reason) {
  if (!g_path[0]) return;
  char buf[768];
  int n = formatReport(buf, sizeof buf, reason);
  if (n <= 0) return;
#ifdef _WIN32
  HANDLE h = CreateFileA(g_path, GENERIC_WRITE, 0, nullptr, CREATE_ALWAYS, FILE_ATTRIBUTE_NORMAL, nullptr);
  if (h == INVALID_HANDLE_VALUE) return;
  DWORD w = 0;
  WriteFile(h, buf, (DWORD)n, &w, nullptr);
  CloseHandle(h);
#else
  int fd = open(g_path, O_WRONLY | O_CREAT | O_TRUNC, 0644);
  if (fd < 0) return;
  if (write(fd, buf, (size_t)n) < 0) { /* nothing more can be done */ }
  close(fd);
#endif
}

#ifdef _WIN32
static LONG WINAPI onException(EXCEPTION_POINTERS* info) {
  const char* reason = "exception";
  switch (info ? info->ExceptionRecord->ExceptionCode : 0) {
    case EXCEPTION_ACCESS_VIOLATION: reason = "access violation"; break;
    case EXCEPTION_STACK_OVERFLOW: reason = "stack overflow"; break;
    case EXCEPTION_ILLEGAL_INSTRUCTION: reason = "illegal instruction"; break;
    case EXCEPTION_INT_DIVIDE_BY_ZERO: reason = "divide by zero"; break;
    case EXCEPTION_IN_PAGE_ERROR: reason = "page error"; break;
    default: break;
  }
  writeReport(reason);
  return EXCEPTION_EXECUTE_HANDLER;  // end the process
}
static void onAbort(int) {
  writeReport("abort");
  TerminateProcess(GetCurrentProcess(), 3);
}
#else
static void onSignal(int sig) {
  const char* reason = sig == SIGSEGV ? "segmentation fault" : sig == SIGBUS ? "bus error" : sig == SIGFPE ? "arithmetic error"
                       : sig == SIGILL ? "illegal instruction" : "abort";
  writeReport(reason);
  _exit(128 + sig);
}
#endif

void install() {
  const char* p = std::getenv("RIGOROUS_CRASH_FILE");
  if (!p || !*p || std::strlen(p) >= sizeof g_path) return;
  std::memcpy(g_path, p, std::strlen(p) + 1);
#ifdef _WIN32
  SetUnhandledExceptionFilter(onException);
  std::signal(SIGABRT, onAbort);
#else
  static char altStack[64 * 1024];  // so a stack overflow can still run the handler
  stack_t ss{};
  ss.ss_sp = altStack;
  ss.ss_size = sizeof altStack;
  sigaltstack(&ss, nullptr);
  struct sigaction sa{};
  sa.sa_handler = onSignal;
  sa.sa_flags = SA_ONSTACK | SA_RESETHAND;
  sigemptyset(&sa.sa_mask);
  for (int s : {SIGSEGV, SIGBUS, SIGFPE, SIGILL, SIGABRT}) sigaction(s, &sa, nullptr);
#endif
}

}  // namespace crash
