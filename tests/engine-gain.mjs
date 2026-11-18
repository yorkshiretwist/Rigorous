// A wire's gain: wires carry the same 440 Hz sine wave (the test plugin RigorousToneTest.clap, so nothing else needs to be installed) to Main out with different gains (0, -6 and +12 dB), and a fourth is -inf.
// The wires' audio monitors see the signal after the gain, so their peaks over the same stretch of time must be in the ratios of the gains.
// Then the gain of one wire is changed while sound plays, without rebuilding the graph (wire.setGain).
//   node tests/engine-gain.mjs [engine] [folder or file with RigorousToneTest.clap]
import { startEngine, defaultEngine } from './engine-client.mjs';
import { existsSync, statSync } from 'node:fs';
import path from 'node:path';
const exe = process.argv[2] || defaultEngine();
const arg = process.argv[3] || ['Engine/build/Release', 'Engine/build'].find((p) => existsSync(path.join(p, 'RigorousToneTest.clap')));
if (!arg) { console.error('RigorousToneTest.clap not found: build the test-clap-tone target, or pass its folder'); process.exit(2); }
const plugin = path.resolve(statSync(arg).isDirectory() ? path.join(arg, 'RigorousToneTest.clap') : arg);
const e = startEngine(exe);
const peaks = {};
e.on((ev, p) => {
  if (ev !== 'monitor.audio') return;
  for (const col of p.cols) for (const lane of col) peaks[p.wire] = Math.max(peaks[p.wire] || 0, Math.abs(lane[0]), Math.abs(lane[1]));
});
const dev = await e.call('audio.devices');
await e.call('audio.start', { api: dev.find((a) => a.api === 'wasapi').api, sampleRate: 48000, bufferSize: 256, useInput: false });
const info = await e.call('plugin.add', { format: 'clap', path: plugin, uid: 'rigorous.test.tone' });
const gains = { 1: 0, 2: -6.0206, 3: 12, 4: -200 };
const graph = (g) => ({ wires: Object.keys(g).map((id) => ({ id: +id, a: info.nodeId, b: 'audio-out', pa: ['o0', 'o1'], pb: ['i0', 'i1'], type: 'audio', en: true, gain: g[id] })) });
await e.call('graph.set', graph(gains));
for (const id of [1, 2, 3, 4]) await e.call('monitor.start', { wire: id, kind: 'audio', lanes: 2 });
const wait = (ms) => new Promise((r) => setTimeout(r, ms));
await wait(1000);  // let the gain fades settle
for (const k of Object.keys(peaks)) delete peaks[k];
await wait(800);
const a = { ...peaks };
console.log('peaks', a);
const near = (x, y) => Math.abs(x - y) <= 0.02 * y;
const checks = [];
const check = (name, ok) => { checks.push(ok); console.log((ok ? 'ok   ' : 'FAIL ') + name); };
check('0 dB leaves the signal sound', a[1] > 0.001);
check('-6 dB halves it', near(a[2] / a[1], 0.5));
check('+12 dB multiplies it by about 3.98', near(a[3] / a[1], 3.98));
check('-inf is silent', (a[4] || 0) === 0);
// change a gain live: wire 1 from 0 dB to -inf and back to -12 dB
await e.call('wire.setGain', { id: 1, db: -200 });
await wait(300);
for (const k of Object.keys(peaks)) delete peaks[k];
await wait(500);
check('wire.setGain to -inf silences a playing wire', (peaks[1] || 0) === 0 && peaks[3] > 0.001);
await e.call('wire.setGain', { id: 1, db: -12 });
await wait(300);
for (const k of Object.keys(peaks)) delete peaks[k];
await wait(800);
check('wire.setGain back to -12 dB brings it back at a quarter of 0 dB', near(peaks[1] / a[1], 0.2512));
e.stop();
const ok = checks.every(Boolean);
console.log(ok ? 'PASS: wire gain scales, mutes and changes live' : 'FAIL');
process.exitCode = ok ? 0 : 1;
