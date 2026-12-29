cmake_minimum_required(VERSION 3.24)
project(RigorousEngine VERSION 0.0.1 LANGUAGES C CXX)
if(APPLE)
  enable_language(OBJCXX)
  set(CMAKE_OBJCXX_STANDARD 20)
endif()

set(CMAKE_CXX_STANDARD 20)
set(CMAKE_CXX_STANDARD_REQUIRED ON)
set(CMAKE_CXX_EXTENSIONS OFF)
set(CMAKE_POLICY_VERSION_MINIMUM 3.5)
if(MSVC)
  set(CMAKE_MSVC_RUNTIME_LIBRARY "MultiThreaded$<$<CONFIG:Debug>:Debug>")
endif()
if(NOT CMAKE_BUILD_TYPE AND NOT CMAKE_CONFIGURATION_TYPES)
  set(CMAKE_BUILD_TYPE Release)
endif()

# ASIO (Windows only) uses the ASIO SDK files that RtAudio ships. Steinberg offers the SDK under the GPLv3 (this project is GPL-3.0)
# or a proprietary agreement; see THIRD-PARTY-NOTICES.md. Turn this off to build without ASIO.
option(RIGOROUS_ASIO "Build the ASIO audio backend (Windows)" ON)

# LV2 plugins (Linux only for now). lilv and the libraries it needs are ISC licensed and are compiled into the engine from source,
# so nothing has to be installed. Turn this off to build without LV2.
if(UNIX AND NOT APPLE)
  set(RIGOROUS_LV2_DEFAULT ON)
else()
  set(RIGOROUS_LV2_DEFAULT OFF)
endif()
option(RIGOROUS_LV2 "Host LV2 plugins (lilv, built from source)" ${RIGOROUS_LV2_DEFAULT})

include(FetchContent)
set(FETCHCONTENT_QUIET OFF)

FetchContent_Declare(json GIT_REPOSITORY https://github.com/nlohmann/json.git GIT_TAG v3.12.0 GIT_SHALLOW ON)
FetchContent_Declare(clap GIT_REPOSITORY https://github.com/free-audio/clap.git GIT_TAG 1.2.10 GIT_SHALLOW ON)
FetchContent_Declare(rtaudio GIT_REPOSITORY https://github.com/thestk/rtaudio.git GIT_TAG 6.0.1 GIT_SHALLOW ON SOURCE_SUBDIR _none)
FetchContent_Declare(rtmidi GIT_REPOSITORY https://github.com/thestk/rtmidi.git GIT_TAG 6.0.0 GIT_SHALLOW ON SOURCE_SUBDIR _none)
if(RIGOROUS_LV2)
  # these projects build with meson, so only their sources are downloaded (SOURCE_SUBDIR _none) and compiled below
  FetchContent_Declare(lv2 GIT_REPOSITORY https://github.com/lv2/lv2.git GIT_TAG v1.18.10 GIT_SHALLOW ON SOURCE_SUBDIR _none)
  FetchContent_Declare(zix GIT_REPOSITORY https://github.com/drobilla/zix.git GIT_TAG v0.6.2 GIT_SHALLOW ON SOURCE_SUBDIR _none)
  FetchContent_Declare(serd GIT_REPOSITORY https://github.com/drobilla/serd.git GIT_TAG v0.32.4 GIT_SHALLOW ON SOURCE_SUBDIR _none)
  FetchContent_Declare(sord GIT_REPOSITORY https://github.com/drobilla/sord.git GIT_TAG v0.16.18 GIT_SHALLOW ON SOURCE_SUBDIR _none)
  FetchContent_Declare(sratom GIT_REPOSITORY https://github.com/drobilla/sratom.git GIT_TAG v0.6.18 GIT_SHALLOW ON SOURCE_SUBDIR _none)
  FetchContent_Declare(lilv GIT_REPOSITORY https://github.com/lv2/lilv.git GIT_TAG v0.24.26 GIT_SHALLOW ON SOURCE_SUBDIR _none)
endif()
FetchContent_Declare(vst3sdk GIT_REPOSITORY https://github.com/steinbergmedia/vst3sdk.git GIT_TAG v3.8.1_build_84 GIT_SHALLOW ON
  GIT_SUBMODULES "base;cmake;pluginterfaces;public.sdk")

set(JSON_BuildTests OFF CACHE BOOL "" FORCE)
set(JSON_Install OFF CACHE BOOL "" FORCE)
set(BUILD_SHARED_LIBS OFF CACHE BOOL "" FORCE)
set(SMTG_USE_STATIC_CRT ON CACHE BOOL "" FORCE)
set(SMTG_ENABLE_VSTGUI_SUPPORT OFF CACHE BOOL "" FORCE)
set(SMTG_ENABLE_VST3_PLUGIN_EXAMPLES OFF CACHE BOOL "" FORCE)
set(SMTG_ENABLE_VST3_HOSTING_EXAMPLES OFF CACHE BOOL "" FORCE)
set(SMTG_ADD_VST3_PLUGINS_SAMPLES OFF CACHE BOOL "" FORCE)
set(SMTG_ADD_VST3_HOSTING_SAMPLES OFF CACHE BOOL "" FORCE)
set(SMTG_ADD_VSTGUI OFF CACHE BOOL "" FORCE)
set(SMTG_RUN_VST_VALIDATOR OFF CACHE BOOL "" FORCE)
set(SMTG_CREATE_PLUGIN_LINK OFF CACHE BOOL "" FORCE)
set(SMTG_CREATE_BUNDLE_FOR_WINDOWS OFF CACHE BOOL "" FORCE)

FetchContent_MakeAvailable(json clap rtaudio rtmidi vst3sdk)

if(RIGOROUS_LV2)
  FetchContent_MakeAvailable(lv2 zix serd sord sratom lilv)
  add_library(lv2deps STATIC
    ${zix_SOURCE_DIR}/src/allocator.c ${zix_SOURCE_DIR}/src/btree.c ${zix_SOURCE_DIR}/src/bump_allocator.c ${zix_SOURCE_DIR}/src/digest.c
    ${zix_SOURCE_DIR}/src/errno_status.c ${zix_SOURCE_DIR}/src/filesystem.c ${zix_SOURCE_DIR}/src/hash.c ${zix_SOURCE_DIR}/src/path.c
    ${zix_SOURCE_DIR}/src/ring.c ${zix_SOURCE_DIR}/src/status.c ${zix_SOURCE_DIR}/src/string_view.c ${zix_SOURCE_DIR}/src/system.c
    ${zix_SOURCE_DIR}/src/tree.c ${zix_SOURCE_DIR}/src/posix/environment_posix.c ${zix_SOURCE_DIR}/src/posix/filesystem_posix.c
    ${zix_SOURCE_DIR}/src/posix/sem_posix.c ${zix_SOURCE_DIR}/src/posix/system_posix.c ${zix_SOURCE_DIR}/src/posix/thread_posix.c
    ${serd_SOURCE_DIR}/src/base64.c ${serd_SOURCE_DIR}/src/byte_source.c ${serd_SOURCE_DIR}/src/env.c ${serd_SOURCE_DIR}/src/n3.c
    ${serd_SOURCE_DIR}/src/node.c ${serd_SOURCE_DIR}/src/reader.c ${serd_SOURCE_DIR}/src/string.c ${serd_SOURCE_DIR}/src/system.c
    ${serd_SOURCE_DIR}/src/uri.c ${serd_SOURCE_DIR}/src/writer.c
    ${sord_SOURCE_DIR}/src/sord.c ${sord_SOURCE_DIR}/src/syntax.c
    ${sratom_SOURCE_DIR}/src/sratom.c
    ${lilv_SOURCE_DIR}/src/collections.c ${lilv_SOURCE_DIR}/src/dylib.c ${lilv_SOURCE_DIR}/src/instance.c ${lilv_SOURCE_DIR}/src/lib.c
    ${lilv_SOURCE_DIR}/src/node.c ${lilv_SOURCE_DIR}/src/plugin.c ${lilv_SOURCE_DIR}/src/pluginclass.c ${lilv_SOURCE_DIR}/src/port.c
    ${lilv_SOURCE_DIR}/src/query.c ${lilv_SOURCE_DIR}/src/scalepoint.c ${lilv_SOURCE_DIR}/src/state.c ${lilv_SOURCE_DIR}/src/ui.c
    ${lilv_SOURCE_DIR}/src/util.c ${lilv_SOURCE_DIR}/src/world.c)
  target_include_directories(lv2deps PUBLIC ${lv2_SOURCE_DIR}/include ${lilv_SOURCE_DIR}/include ${sord_SOURCE_DIR}/include
    ${serd_SOURCE_DIR}/include ${sratom_SOURCE_DIR}/include ${zix_SOURCE_DIR}/include)
  target_compile_definitions(lv2deps PRIVATE _GNU_SOURCE _POSIX_C_SOURCE=200809L _XOPEN_SOURCE=600 ZIX_STATIC ZIX_INTERNAL
    SERD_STATIC SERD_INTERNAL SORD_STATIC SORD_INTERNAL SORD_VERSION="0.16.18" SRATOM_STATIC SRATOM_INTERNAL LILV_STATIC LILV_INTERNAL)
  target_compile_definitions(lv2deps PUBLIC ZIX_STATIC SERD_STATIC SORD_STATIC SRATOM_STATIC LILV_STATIC)
  target_link_libraries(lv2deps PUBLIC m pthread ${CMAKE_DL_LIBS})
  set_target_properties(lv2deps PROPERTIES C_STANDARD 99 POSITION_INDEPENDENT_CODE ON)
  target_compile_options(lv2deps PRIVATE -w)  # third-party code: not ours to tidy

  # LV2 plugins whose window is a GTK window are shown by small helper programs (one per GTK version) that the engine starts: a process
  # can load only one GTK version, and the engine itself uses no toolkit. See src/lv2_ui_bridge.h. They need the GTK development files;
  # without them the plugins still work but have no window.
  option(RIGOROUS_LV2_GTK "Build the helpers that show GTK windows of LV2 plugins (needs libgtk-3-dev and/or libgtk2.0-dev)" ON)
  set(LV2_UI_HELPERS "")
  if(RIGOROUS_LV2_GTK)
    find_package(PkgConfig REQUIRED)
    pkg_check_modules(GTK3 QUIET IMPORTED_TARGET gtk+-3.0)
    pkg_check_modules(GTK2 QUIET IMPORTED_TARGET gtk+-2.0)
    foreach(V 3 2)
      if(GTK${V}_FOUND)
        add_executable(rigorous-lv2-ui-gtk${V} src/lv2_ui_bridge.c)
        target_include_directories(rigorous-lv2-ui-gtk${V} PRIVATE ${lv2_SOURCE_DIR}/include)
        target_link_libraries(rigorous-lv2-ui-gtk${V} PRIVATE PkgConfig::GTK${V} ${CMAKE_DL_LIBS})
        target_compile_options(rigorous-lv2-ui-gtk${V} PRIVATE -w)
        list(APPEND LV2_UI_HELPERS rigorous-lv2-ui-gtk${V})
      else()
        message(STATUS "GTK ${V} development files not found: LV2 plugins with a GTK ${V} window will have no window")
      endif()
    endforeach()
  endif()
endif()

# RtAudio and RtMidi are built from source here (their own CMake files clash with each other)
add_library(rtio STATIC ${rtaudio_SOURCE_DIR}/RtAudio.cpp ${rtmidi_SOURCE_DIR}/RtMidi.cpp)
target_include_directories(rtio PUBLIC ${rtaudio_SOURCE_DIR} ${rtmidi_SOURCE_DIR} ${rtaudio_SOURCE_DIR}/include)
if(WIN32)
  target_compile_definitions(rtio PUBLIC __WINDOWS_WASAPI__ __WINDOWS_MM__ NOMINMAX)
  target_link_libraries(rtio PUBLIC ole32 winmm ksuser mfplat mfuuid wmcodecdspuuid)
  if(RIGOROUS_ASIO)
    target_sources(rtio PRIVATE ${rtaudio_SOURCE_DIR}/include/asio.cpp ${rtaudio_SOURCE_DIR}/include/asiodrivers.cpp
      ${rtaudio_SOURCE_DIR}/include/asiolist.cpp ${rtaudio_SOURCE_DIR}/include/iasiothiscallresolver.cpp)
    target_compile_definitions(rtio PUBLIC __WINDOWS_ASIO__)
  endif()
elseif(APPLE)
  target_compile_definitions(rtio PUBLIC __MACOSX_CORE__)
  target_link_libraries(rtio PUBLIC "-framework CoreAudio" "-framework CoreMIDI" "-framework CoreFoundation")
else()
  find_package(PkgConfig REQUIRED)
  find_package(ALSA REQUIRED)
  option(RIGOROUS_PULSE "Build the PulseAudio/PipeWire audio backend (Linux)" ON)
  target_compile_definitions(rtio PUBLIC __LINUX_ALSA__)
  target_link_libraries(rtio PUBLIC ALSA::ALSA pthread ${CMAKE_DL_LIBS})
  if(RIGOROUS_PULSE)
    pkg_check_modules(PULSE REQUIRED libpulse-simple)
    target_compile_definitions(rtio PUBLIC __LINUX_PULSE__)
    target_include_directories(rtio PUBLIC ${PULSE_INCLUDE_DIRS})
    target_link_libraries(rtio PUBLIC ${PULSE_LIBRARIES})
  endif()
  # JACK needs only its headers here: src/jack_dl.cpp loads libjack when it is first used, so the program also starts on a
  # computer that has no JACK. (RtMidi stays on ALSA: __UNIX_JACK__ is defined for RtAudio.cpp alone.)
  find_path(JACK_INCLUDE_DIR jack/jack.h)
  if(JACK_INCLUDE_DIR)
    message(STATUS "JACK headers found: building the JACK driver")
    set_source_files_properties(${rtaudio_SOURCE_DIR}/RtAudio.cpp PROPERTIES COMPILE_DEFINITIONS __UNIX_JACK__)
    target_include_directories(rtio PRIVATE ${JACK_INCLUDE_DIR})
    target_sources(rtio PRIVATE src/jack_dl.cpp)
    target_compile_definitions(rtio PUBLIC RIGOROUS_HAS_JACK=1)  # not __UNIX_JACK__: RtMidi must not see that
  else()
    message(WARNING "The JACK headers (jack/jack.h) were not found, so the JACK driver is left out. Install libjack-jackd2-dev to include it.")
  endif()
endif()

set(HOSTING ${vst3sdk_SOURCE_DIR}/public.sdk/source)
set(ENGINE_SOURCES src/main.cpp src/crash.cpp src/engine.cpp src/watch.cpp src/platform.cpp src/clap_host.cpp src/vst3_host.cpp ${HOSTING}/common/memorystream.cpp)
if(WIN32)
  list(APPEND ENGINE_SOURCES ${HOSTING}/vst/hosting/module_win32.cpp)
  # the SDK's Windows module loader predates char8_t
  set_source_files_properties(${HOSTING}/vst/hosting/module_win32.cpp PROPERTIES COMPILE_OPTIONS "/Zc:char8_t-")
elseif(APPLE)
  list(APPEND ENGINE_SOURCES ${HOSTING}/vst/hosting/module_mac.mm)
  set_source_files_properties(${HOSTING}/vst/hosting/module_mac.mm PROPERTIES COMPILE_OPTIONS "-fobjc-arc")
else()
  list(APPEND ENGINE_SOURCES ${HOSTING}/vst/hosting/module_linux.cpp src/runloop.cpp src/gui_x11.cpp)
  find_package(X11 REQUIRED)  # plugin windows are X11 windows
endif()

if(RIGOROUS_LV2)
  list(APPEND ENGINE_SOURCES src/lv2_host.cpp)
endif()
add_executable(rigorous-engine ${ENGINE_SOURCES})
target_link_libraries(rigorous-engine PRIVATE nlohmann_json::nlohmann_json clap rtio sdk_hosting sdk_common sdk base pluginterfaces)
if(RIGOROUS_LV2)
  target_compile_definitions(rigorous-engine PRIVATE RIGOROUS_HAS_LV2=1)
  target_link_libraries(rigorous-engine PRIVATE lv2deps)
  if(LV2_UI_HELPERS)
    add_dependencies(rigorous-engine ${LV2_UI_HELPERS})  # built together, and kept next to the engine
  endif()
endif()
if(WIN32)
  target_compile_definitions(rigorous-engine PRIVATE UNICODE _UNICODE NOMINMAX WIN32_LEAN_AND_MEAN)
  target_compile_options(rigorous-engine PRIVATE /utf-8 /W3 /permissive-)
  target_link_libraries(rigorous-engine PRIVATE shell32 ole32 oleaut32 user32 advapi32 shlwapi)
elseif(APPLE)
  target_link_libraries(rigorous-engine PRIVATE "-framework CoreFoundation" "-framework Foundation")
else()
  target_link_libraries(rigorous-engine PRIVATE ${CMAKE_DL_LIBS} pthread X11::X11)
  target_link_options(rigorous-engine PRIVATE -static-libstdc++ -static-libgcc)
endif()

# Unit test for the stable device names (no hardware): build/rigorous-devname-test
add_executable(rigorous-devname-test test-plugins/devname_test.cpp)
target_include_directories(rigorous-devname-test PRIVATE src)
target_compile_features(rigorous-devname-test PRIVATE cxx_std_17)

# A tiny CLAP plugin (the CLAP project's own template) used by the engine smoke tests. (macOS needs a bundle; skipped there.)
if(NOT APPLE)
  add_library(test-clap-plugin SHARED ${clap_SOURCE_DIR}/src/plugin-template.c ${clap_SOURCE_DIR}/src/main.c)
  target_link_libraries(test-clap-plugin PRIVATE clap)
  set_target_properties(test-clap-plugin PROPERTIES PREFIX "" SUFFIX ".clap" OUTPUT_NAME "RigorousTest")

  # Test plugins that play MIDI back (an octave up): one per plugin format, to check the plugin MIDI output.
  add_library(test-clap-midi SHARED test-plugins/clap-midi-test.c)
  target_link_libraries(test-clap-midi PRIVATE clap)
  set_target_properties(test-clap-midi PROPERTIES PREFIX "" SUFFIX ".clap" OUTPUT_NAME "RigorousMidiTest")

  # A CLAP plugin that makes a 440 Hz sine wave: a known signal for the wire gain test.
  add_library(test-clap-tone SHARED test-plugins/clap-tone-test.c)
  target_link_libraries(test-clap-tone PRIVATE clap)
  if(UNIX)
    target_link_libraries(test-clap-tone PRIVATE m)
  endif()
  set_target_properties(test-clap-tone PROPERTIES PREFIX "" SUFFIX ".clap" OUTPUT_NAME "RigorousToneTest")

  # A pretend USB interface (audio through JACK, and MIDI) that can be unplugged by a test: see tests/engine-reconnect.mjs.
  if(UNIX AND JACK_INCLUDE_DIR)
    add_library(fake-devices SHARED EXCLUDE_FROM_ALL test-plugins/fake-devices/fake_devices.c)
    target_link_libraries(fake-devices PRIVATE ALSA::ALSA pthread m)
    set_target_properties(fake-devices PROPERTIES PREFIX "" SUFFIX "" OUTPUT_NAME "libjack.so.0" LIBRARY_OUTPUT_DIRECTORY ${CMAKE_BINARY_DIR}/fake-devices)
  endif()

  # A small LV2 plugin bundle (gain, MIDI an octave up, and an X11 window) for the LV2 tests.
  if(RIGOROUS_LV2)
    set(LV2_TEST_DIR ${CMAKE_BINARY_DIR}/RigorousLv2Test.lv2)
    set(LIB_SUFFIX ".so")
    configure_file(test-plugins/lv2-test/manifest.ttl.in ${LV2_TEST_DIR}/manifest.ttl @ONLY)
    configure_file(test-plugins/lv2-test/rigorous_lv2_test.ttl ${LV2_TEST_DIR}/rigorous_lv2_test.ttl COPYONLY)
    add_library(test-lv2 MODULE test-plugins/lv2-test/rigorous_lv2_test.c)
    target_include_directories(test-lv2 PRIVATE ${lv2_SOURCE_DIR}/include)
    set_target_properties(test-lv2 PROPERTIES PREFIX "" OUTPUT_NAME "rigorous_lv2_test" LIBRARY_OUTPUT_DIRECTORY ${LV2_TEST_DIR})
    foreach(V 3 2)  # the GTK windows of the test plugins (shown through the helpers)
      if(GTK${V}_FOUND)
        add_library(test-lv2-gtk${V}-ui MODULE test-plugins/lv2-test/rigorous_lv2_test_gtk_ui.c)
        target_include_directories(test-lv2-gtk${V}-ui PRIVATE ${lv2_SOURCE_DIR}/include)
        target_link_libraries(test-lv2-gtk${V}-ui PRIVATE PkgConfig::GTK${V})
        set_target_properties(test-lv2-gtk${V}-ui PROPERTIES PREFIX "" OUTPUT_NAME "rigorous_lv2_test_gtk${V}_ui" LIBRARY_OUTPUT_DIRECTORY ${LV2_TEST_DIR})
      endif()
    endforeach()
    add_library(test-lv2-ext-ui MODULE test-plugins/lv2-test/rigorous_lv2_test_ext_ui.c)  # the external window (no toolkit needed)
    target_include_directories(test-lv2-ext-ui PRIVATE ${lv2_SOURCE_DIR}/include)
    set_target_properties(test-lv2-ext-ui PROPERTIES PREFIX "" OUTPUT_NAME "rigorous_lv2_test_ext_ui" LIBRARY_OUTPUT_DIRECTORY ${LV2_TEST_DIR})
    add_library(test-lv2-ui MODULE test-plugins/lv2-test/rigorous_lv2_test_ui.c)
    target_include_directories(test-lv2-ui PRIVATE ${lv2_SOURCE_DIR}/include)
    target_link_libraries(test-lv2-ui PRIVATE X11::X11)
    set_target_properties(test-lv2-ui PROPERTIES PREFIX "" OUTPUT_NAME "rigorous_lv2_test_ui" LIBRARY_OUTPUT_DIRECTORY ${LV2_TEST_DIR})
    # runs the LV2 host over that bundle without an audio device: build/rigorous-lv2-test build/RigorousLv2Test.lv2
    add_executable(rigorous-lv2-test test-plugins/lv2-test/lv2_host_test.cpp src/lv2_host.cpp src/platform.cpp src/gui_x11.cpp src/runloop.cpp)
    target_compile_definitions(rigorous-lv2-test PRIVATE RIGOROUS_HAS_LV2=1)
    target_include_directories(rigorous-lv2-test PRIVATE src)
    target_compile_features(rigorous-lv2-test PRIVATE cxx_std_20)
    target_link_libraries(rigorous-lv2-test PRIVATE nlohmann_json::nlohmann_json lv2deps X11::X11)
  endif()

  # A plugin that crashes on purpose, for the crash-resilience test.
  add_library(test-clap-crash SHARED test-plugins/clap-crash-test.c)
  target_link_libraries(test-clap-crash PRIVATE clap)
  set_target_properties(test-clap-crash PROPERTIES PREFIX "" SUFFIX ".clap" OUTPUT_NAME "RigorousCrashTest")

  set(SDK_ROOT ${vst3sdk_SOURCE_DIR})
  smtg_add_vst3plugin(RigorousMidiTestVst3 test-plugins/vst3-midi-test.cpp
    ${SDK_ROOT}/public.sdk/source/vst/vstsinglecomponenteffect.cpp)
  target_link_libraries(RigorousMidiTestVst3 PRIVATE sdk)
  if(UNIX)  # the SDK's helper adds the Windows entry point itself, but not this one
    target_sources(RigorousMidiTestVst3 PRIVATE ${SDK_ROOT}/public.sdk/source/main/linuxmain.cpp)
  endif()
  target_compile_features(RigorousMidiTestVst3 PRIVATE cxx_std_17)
  if(UNIX)  # the test plugins have a small X11 window
    target_link_libraries(test-clap-midi PRIVATE X11::X11)
    target_link_libraries(RigorousMidiTestVst3 PRIVATE X11::X11)
  endif()
endif()
