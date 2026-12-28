// Glitches are counted, blamed on the right plugin and written to the log: the tone test plugin holds up some blocks, then makes
// invalid audio, then behaves. (Clipping is checked in engine-reconnect.mjs, where nobody can hear it.)
//   node tests/engine-glitch.mjs [engine] [folder or file with RigorousToneTest.clap] [audio api]
// Needs an audio device to run the audio thread; without one the test says so and passes.
import { startEngine, defaultEngine } from './engine-client.mjs';
import { existsSync, statSync } from 'node:fs';
import path from 'node:path';
const exe = process.argv[2] || defaultEngine();
const arg = process.argv[3] || ['Engine/build/Release', 'Engine/build'].find((p) => existsSync(path.join(p, 'RigorousToneTest.clap')));
const plugin = path.resolve(statSync(arg).isDirectory() ? path.join(arg, 'RigorousToneTest.clap') : arg);
const wait = (ms) => new Promise((r) => setTimeout(r, ms));
let ok = true;
const check = (name, cond, detail = '') => { console.log((cond ? 'ok   ' : 'FAIL ') + name + (cond ? '' : ' ' + detail)); if (!cond) ok = false; };

async function run(env) {
  const log = [], glitches = [];
  const e = startEngine(exe, { env: { TONE_LEVEL: '0.001', ...env }, log: (l) => { log.push(l); console.log('    ' + l); } });
  e.on((ev, p) => { if (ev === 'audio.glitch') glitches.push(p); });
  try { await e.call('audio.start', { api: process.argv[4] || '', useInput: false, bufferSize: 512 }); }
  catch (err) { console.log('SKIP: no audio device to run the engine on (' + err.message + ')'); e.stop(); process.exit(0); }
  const t = await e.call('plugin.add', { format: 'clap', path: plugin, uid: 'rigorous.test.tone' });
  await e.call('graph.set', { wires: [{ id: 1, a: t.nodeId, b: 'audio-out', pa: ['o0', 'o1'], pb: ['i0', 'i1'], type: 'audio', en: true }] });
  await wait(3500);
  const status = await e.call('audio.status');
  e.stop();
  return { log, glitches, status };
}
// (one after another: they share the audio device)
const slow = await run({ TONE_SLEEP_MS: '30' });
check('slow blocks are reported', slow.glitches.some((g) => g.slow > 0 && g.worstMs > g.blockMs), JSON.stringify(slow.glitches));
check('and blamed on the plugin', slow.glitches.some((g) => g.slowest === 'Rigorous Tone Test'));
check('and logged', slow.log.some((l) => /audio glitch: .*took too long.*Rigorous Tone Test/.test(l)));
check('and counted in the status', slow.status.glitches > 0);
const bad = await run({ TONE_NAN: '1' });
check('invalid audio is reported with the plugin that made it', bad.glitches.some((g) => g.invalid > 0 && g.bad === 'Rigorous Tone Test'), JSON.stringify(bad.glitches));
const good = await run({});
check('a well-behaved plugin does not clip or make invalid audio', good.glitches.every((g) => !g.clip && !g.invalid), JSON.stringify(good.glitches));
check('the log says what audio was started with', good.log.some((l) => /audio started: \w+, .+ Hz, \d+ samples/.test(l)));
console.log(ok ? 'PASS' : 'FAIL');
process.exit(ok ? 0 : 1);
