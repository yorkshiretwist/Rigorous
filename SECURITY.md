# Security policy

## Reporting a vulnerability

Please **do not open a public issue** for a security problem. Instead, use GitHub's private reporting: on
the repository's **Security** tab choose **Report a vulnerability**. If that is not available, open an issue
titled "Security concern" **without any details** and I will arrange a private way for you to share them.

Include what you found, how to reproduce it and the version you tested. This is a hobby project run by one
person, so I cannot promise a response time, but I will try to acknowledge a report within a week and to fix
real problems quickly.

## What is in scope

- The **desktop app** (`App/`, `UI/`): for example, a `.rigo` project file, a plugin name or any other data
  that lets the interface run script, read or write files, or start programs without the user's say-so.
- The **engine** (`Engine/`): for example, a crafted project, request or plugin-scan result that crashes it,
  runs code or reads files it should not.
- The **GitHub workflows**: anything that could leak secrets or publish a tampered release.

## Not in scope

- **Plugins themselves.** A VST3 or CLAP plugin is native code that runs inside the engine with the same
  rights as Rigorous. Only open plugins and projects you trust. A plugin that crashes or misbehaves is a bug
  to report, not a vulnerability. (Plugin files are scanned in a separate process so a crash does not stop
  the app, but this is not a security sandbox.)
- The builds are **not code signed or notarized**, so the operating system warns on first run. That is known.
- Problems in third-party software (Electron, RtAudio and so on) that are already reported upstream. Tell me
  if I should update to a fixed version.

## Supported versions

Only the latest release is supported.
