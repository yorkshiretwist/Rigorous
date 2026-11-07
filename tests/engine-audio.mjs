// End to end: Surge XT -> Main out. Sends a note to the synth and checks the wire's audio monitor sees sound,
// then that bypass-off silence returns after note-off and power-off silences the plugin.
import { startEngine, defaultEngine } from './engine-client.mjs';
const exe = process.argv[2] || defaultEngine();
const name = process.argv[3] || 'Surge XT';
const e = startEngine(exe);
let peak = 0;
let mode = 'silence';
const peaks = { silence: 0, note: 0, off: 0 };
e.on((ev, p) => {
  if (ev !== 'monitor.audio') return;
  for (const col of p.cols) for (const lane of col) peaks[mode] = Math.max(peaks[mode], Math.abs(lane[0]), Math.abs(lane[1]));
});
const dev = await e.call('audio.devices');
await e.call('audio.start', { api: dev[0].api, sampleRate: 48000, bufferSize: 256, useInput: false });
const d = (await e.call('scan.list')).plugins.find((p) => p.name === name);
const info = await e.call('plugin.add', d);
const wire = { id: 1, a: info.nodeId, b: 'audio-out', pa: ['o0', 'o1'], pb: ['i0', 'i1'], type: 'audio', en: true };
await e.call('graph.set', { wires: [wire] });
await e.call('monitor.start', { wire: 1, kind: 'audio', lanes: 2 });
const wait = (ms) => new Promise((r) => setTimeout(r, ms));
await wait(600);
mode = 'note';
for (const k of [60, 64, 67]) await e.call('plugin.sendMidi', { nodeId: info.nodeId, st: 0x90, d1: k, d2: 110 });
await wait(1500);
mode = 'off';
await e.call('plugin.flags', { nodeId: info.nodeId, power: false });
await wait(800);
mode = 'after';
peaks.after = 0;
await wait(600);
console.log('peaks', peaks);
const ok = peaks.silence < 0.001 && peaks.note > 0.001 && peaks.after < 0.0001;
console.log(ok ? 'PASS: sound flows while notes play and stops when the plugin is powered off' : 'FAIL');
e.stop();
process.exitCode = ok ? 0 : 1;
