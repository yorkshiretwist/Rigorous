// Starts the engine and checks it answers. Safe on machines with no audio or MIDI hardware (CI).
import { startEngine, defaultEngine } from './engine-client.mjs';
const e = startEngine(process.argv[2] || defaultEngine());
const info = await e.call('engine.info');
console.log('engine.info', info);
let ok = typeof info.version === 'string' && ['windows', 'linux', 'macos'].includes(info.platform);
for (const m of ['audio.devices', 'midi.inputs', 'scan.defaultPaths', 'scan.list']) {
  try { const r = await e.call(m); console.log(m, 'ok', JSON.stringify(r).slice(0, 100)); } catch (err) { console.log(m, 'FAILED', err.message); ok = false; }
}
e.stop();
console.log(ok ? 'PASS' : 'FAIL');
process.exitCode = ok ? 0 : 1;
