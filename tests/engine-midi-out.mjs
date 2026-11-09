// Plugin MIDI output: loads a test plugin that plays every note an octave higher (plus a controller, a polyphonic pressure and a
// pitch bend), wires its MIDI output to a second copy and watches the wire.
//   node tests/engine-midi-out.mjs <engine> <plugin file or folder> [audio api]
// Needs an audio device to run the audio thread; without one the test says so and passes.
import { startEngine, defaultEngine } from './engine-client.mjs';
import path from 'node:path';
import { statSync } from 'node:fs';

const exe = process.argv[2] || defaultEngine();
const file = path.resolve(process.argv[3]);
const api = process.argv[4] || '';
const root = statSync(file).isDirectory() ? file : path.dirname(file);
const e = startEngine(exe);
const seen = [];
const act = {};  // node id -> { in, out } seen in midi.activity events
e.on((ev, p) => {
  if (ev === 'monitor.midi') seen.push(...p.events);
  if (ev === 'midi.activity') for (const n of p.nodes) { const a = act[n.id] = act[n.id] || { in: false, out: false }; a.in ||= n.in; a.out ||= n.out; }
});
const wait = (ms) => new Promise((r) => setTimeout(r, ms));

const done = e.waitEvent('scan.done');
await e.call('scan.start', { paths: [root] });
const all = (await done).plugins;
const plugins = statSync(file).isDirectory() ? all : all.filter((p) => path.resolve(p.path) === file);
if (!plugins.length) { console.log('FAIL: no plugin found in', root); process.exit(1); }

try { await e.call('audio.start', { api, useInput: false, bufferSize: 256 }); }
catch (err) { console.log('SKIP: no audio device to run the engine on (' + err.message + ')'); e.stop(); process.exit(0); }

let ok = true;
const check = (name, cond, detail = '') => { console.log((cond ? 'ok   ' : 'FAIL ') + name + (cond ? '' : ' ' + detail)); if (!cond) ok = false; };

for (const d of plugins) {
  console.log('--- ' + d.format + ' ' + d.name);
  seen.length = 0;
  const a = await e.call('plugin.add', d);
  const b = await e.call('plugin.add', d);
  check('plugin reports a MIDI output', a.producesMidi === true, JSON.stringify(a));
  check('plugin reports a MIDI input', a.acceptsMidi === true);
  await e.call('graph.set', { wires: [{ id: 7, a: a.nodeId, b: b.nodeId, pa: ['m0'], pb: ['m0'], type: 'midi', en: true }] });
  await e.call('monitor.start', { wire: 7, kind: 'midi' });
  await wait(300);
  await e.call('plugin.sendMidi', { nodeId: a.nodeId, st: 0x90, d1: 60, d2: 100 });
  await wait(400);
  await e.call('plugin.sendMidi', { nodeId: a.nodeId, st: 0x80, d1: 60, d2: 0 });
  await wait(400);
  const has = (st, d1, d2) => seen.some((m) => m[0] === st && m[1] === d1 && (d2 === undefined || m[2] === d2));
  console.log('events on the wire:', JSON.stringify(seen));
  check('note on, an octave up', has(0x90, 72, 100));
  check('controller 20 = 72', has(0xB0, 20, 72));
  check('note off, an octave up', has(0x80, 72));
  check('the sending plugin reports MIDI in and out activity', act[a.nodeId]?.in === true && act[a.nodeId]?.out === true, JSON.stringify(act));
  check('the receiving plugin reports MIDI in activity', act[b.nodeId]?.in === true, JSON.stringify(act));
  if (d.format === 'vst3') {
    check('polyphonic pressure', has(0xA0, 72, 64));
    check('pitch bend (low 0, high 96)', has(0xE0, 0, 96));
  }
  await e.call('graph.set', { wires: [] });
  await e.call('plugin.remove', { nodeId: a.nodeId });
  await e.call('plugin.remove', { nodeId: b.nodeId });
}
e.stop();
console.log(ok ? 'PASS' : 'FAIL');
process.exitCode = ok ? 0 : 1;
