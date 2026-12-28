// A tiny client for the engine's JSON-lines protocol, used by the engine smoke tests.
import { spawn } from 'node:child_process';
import { existsSync } from 'node:fs';
import readline from 'node:readline';

// The engine built by CMake: Windows puts it under Release/, the other systems directly in build/.
export function defaultEngine() {
  const ext = process.platform === 'win32' ? '.exe' : '';
  return ['Engine/build/Release/rigorous-engine' + ext, 'Engine/build/rigorous-engine' + ext].find((p) => existsSync(p)) || 'Engine/build/Release/rigorous-engine' + ext;
}

// env: extra environment variables. log: called with each line the engine writes to its log (otherwise the log is shown).
export function startEngine(exe, { env = {}, log = null } = {}) {
  const child = spawn(exe, [], { stdio: ['pipe', 'pipe', log ? 'pipe' : 'inherit'], windowsHide: true, env: { ...process.env, ...env } });
  if (log) readline.createInterface({ input: child.stderr }).on('line', log);
  const pending = new Map();
  const listeners = [];
  let nextId = 1;
  readline.createInterface({ input: child.stdout }).on('line', (line) => {
    let m;
    try { m = JSON.parse(line); } catch { return; }
    if (m.event) { listeners.forEach((l) => l(m.event, m.params)); return; }
    const p = pending.get(m.id);
    if (!p) return;
    pending.delete(m.id);
    if (m.error) p.reject(new Error(m.error)); else p.resolve(m.result);
  });
  return {
    child,
    call(method, params = {}) {
      const id = nextId++;
      child.stdin.write(JSON.stringify({ id, method, params }) + '\n');
      return new Promise((resolve, reject) => pending.set(id, { resolve, reject }));
    },
    on(fn) { listeners.push(fn); },
    waitEvent(name, ms = 120000) {
      return new Promise((resolve, reject) => {
        const t = setTimeout(() => reject(new Error('timeout waiting for ' + name)), ms);
        listeners.push((e, p) => { if (e === name) { clearTimeout(t); resolve(p); } });
      });
    },
    stop() { child.stdin.end(); setTimeout(() => child.kill(), 500); },
  };
}
