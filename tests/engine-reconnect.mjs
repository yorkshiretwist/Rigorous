// An audio and MIDI interface that drops out and comes back, as a USB interface does when its cable is knocked: the engine must notice,
// say so, open it again, and let go of notes that were held. Linux only; needs no hardware, because the interface is a pretend one
// (Engine/test-plugins/fake-devices) that takes the place of libjack and of the ALSA sequencer.
//   node tests/engine-reconnect.mjs <engine> <folder with the fake-devices build> <RigorousToneTest.clap>
import { startEngine } from './engine-client.mjs';
import { mkdtempSync, readFileSync, renameSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';

const [exe, fake, tone] = process.argv.slice(2);
const inEngine = globalThis.enginePath || ((p) => p);  // (lets the engine run where files have other names, such as WSL)
const ctl = path.join(mkdtempSync(path.join(process.env.FAKE_DIR || tmpdir(), 'rigorous-')), 'ctl');
const state = { device: 1, server: 1, frozen: 0, period: 512 };
let midi = '', midiN = 0;
const world = (change = {}) => {
  Object.assign(state, change);
  writeFileSync(ctl + '.new', Object.entries(state).map(([k, v]) => k + ' ' + v).join('\n') + '\n' + midi);
  renameSync(ctl + '.new', ctl);
};
const send = async (hex) => { midi = 'midi ' + (++midiN) + ' ' + hex + '\n'; world(); await wait(120); };
const wait = (ms) => new Promise((r) => setTimeout(r, ms));
let last = { peak: 0, links: 0 };  // (kept while the file is being replaced)
const heard = () => { try { const m = readFileSync(ctl + '.out', 'utf8').match(/cycles (\d+) peak ([\d.]+) links (\d+)/); if (m) last = { peak: +m[2], links: +m[3] }; } catch { /* not there yet */ } return last; };
world();

const log = [], events = [], wire = [];
const e = startEngine(exe, { env: { FAKE_CTL: inEngine(ctl), LD_LIBRARY_PATH: fake, LD_PRELOAD: fake + '/libjack.so.0' }, log: (l) => { log.push(l); console.log('    ' + l); } });
e.on((ev, p) => { if (/^audio\.|^midi\.devices/.test(ev)) { events.push([ev, p]); } if (ev === 'monitor.midi') wire.push(...p.events); });
let ok = true;
const check = (name, cond, detail = '') => { console.log((cond ? 'ok   ' : 'FAIL ') + name + (cond ? '' : ' ' + detail)); if (!cond) ok = false; };
const until = async (fn, ms = 6000) => { const t = Date.now(); while (Date.now() - t < ms) { if (fn()) return true; await wait(50); } return false; };
const got = (name) => events.filter((x) => x[0] === name);
const has = (st, d1, d2) => wire.some((m) => m[0] === st && m[1] === d1 && (d2 === undefined || m[2] === d2));
const playing = () => until(() => { const h = heard(); return h.peak > 0.4 && h.links === 4; }, 2000);

const MIDI = 'EIE:EIE MIDI 1', cfg = { api: 'jack', device: 'EIE Analog Stereo', sampleRate: 48000, bufferSize: 512, useInput: true };
const st = await e.call('audio.start', cfg);
check('audio runs on the interface', st.running && st.api === 'jack' && st.device === cfg.device, JSON.stringify(st));
const t = await e.call('plugin.add', { format: 'clap', path: inEngine(path.resolve(tone)), uid: 'rigorous.test.tone' });
await e.call('midi.setInputs', { names: [MIDI] });
await e.call('graph.set', { wires: [
  { id: 1, a: t.nodeId, b: 'audio-out', pa: ['o0', 'o1'], pb: ['i0', 'i1'], type: 'audio', en: true },
  { id: 2, a: 'midi:' + MIDI, b: t.nodeId, pa: ['m0'], pb: ['m0'], type: 'midi', en: true }] });
await e.call('monitor.start', { wire: 2, kind: 'midi' });
check('the interface hears the plugin', await playing(), JSON.stringify(heard()));
await send('903c64'); await send('b0407f');
check('a key and the sustain pedal arrive', has(0x90, 60, 100) && has(0xb0, 64, 127), JSON.stringify(wire));

console.log('--- the interface drops out for 0.4 s and returns under the same names');
wire.length = 0;
world({ device: 0 }); await wait(400); world({ device: 1 });
check('the loss is noticed', await until(() => got('audio.lost').length === 1));
check('audio is back', await until(() => got('audio.back').length === 1));
check('the interface hears the plugin again, without help', await playing(), JSON.stringify(heard()));
check('the MIDI input is lost and back', await until(() => got('midi.devices').some((x) => x[1].lost.includes(MIDI)) && got('midi.devices').some((x) => x[1].back.includes(MIDI))));
await wait(300);
check('the held key and pedal were let go', has(0x80, 60) && has(0xb0, 64, 0), JSON.stringify(wire));
await send('904050');
check('the keyboard plays again', has(0x90, 64, 80), JSON.stringify(wire));
await send('804000');

console.log('--- a longer dropout');
world({ device: 0 }); await wait(2500);
check('audio reports that it is waiting', (await e.call('audio.status')).waiting === true);
world({ device: 1 });
check('audio is back', await until(() => got('audio.back').length === 2));
check('and is heard', await playing());

console.log('--- the block size changes under us, as PipeWire can do');
world({ period: 256 });
check('audio is back', await until(() => got('audio.back').length === 3));
check('with the new block size', (await e.call('audio.status')).bufferSize === 256);
check('and is heard', await playing());

console.log('--- the server stops calling');
world({ frozen: 1 });
check('the loss is noticed', await until(() => got('audio.lost').length === 4));
world({ frozen: 0 });
check('audio is back and heard', await until(() => got('audio.back').length === 4) && await playing());

console.log('--- the server is shut down and started again');
world({ server: 0 });
check('the loss is noticed', await until(() => got('audio.lost').length === 5));
await wait(800); world({ server: 1 });
check('audio is back and heard', await until(() => got('audio.back').length === 5) && await playing());

console.log('--- the user stops audio while the interface is away');
world({ device: 0 });
await until(() => got('audio.lost').length === 6);
await e.call('audio.stop'); world({ device: 1 }); await wait(1800);
check('it stays stopped', got('audio.back').length === 5 && (await e.call('audio.status')).running === false);

console.log('--- with automatic reconnection turned off');
await e.call('engine.setOptions', { autoReconnect: false });
await e.call('audio.start', cfg);
await until(() => got('midi.devices').length > 0);
world({ device: 0 });
check('the loss is still reported', await until(() => got('audio.lost').length === 7) && got('audio.lost')[6][1].reconnecting === false);
world({ device: 1 }); await wait(1800);
check('but nothing is reopened', (await e.call('audio.status')).running === false);
check('no glitches were invented along the way', got('audio.glitch').length === 0, JSON.stringify(got('audio.glitch')));
e.stop();

console.log('--- playing too loud');
world({ device: 1 });
const loudLog = [], loud = [];
const e2 = startEngine(exe, { env: { FAKE_CTL: inEngine(ctl), LD_LIBRARY_PATH: fake, LD_PRELOAD: fake + '/libjack.so.0', TONE_LEVEL: '1.5' }, log: (l) => { loudLog.push(l); console.log('    ' + l); } });
e2.on((ev, p) => { if (ev === 'audio.glitch') loud.push(p); });
await e2.call('audio.start', cfg);
const t2 = await e2.call('plugin.add', { format: 'clap', path: inEngine(path.resolve(tone)), uid: 'rigorous.test.tone' });
await e2.call('graph.set', { wires: [{ id: 1, a: t2.nodeId, b: 'audio-out', pa: ['o0', 'o1'], pb: ['i0', 'i1'], type: 'audio', en: true }] });
check('clipping is reported, by how much (3.5 dB)', await until(() => loud.some((g) => g.clip > 0 && Math.abs(g.clipDb - 3.52) < 0.1)), JSON.stringify(loud));
check('and logged', loudLog.some((l) => /clipping: .* by up to 3\.5 dB/.test(l)));
check('and is not counted as a dropout', (await e2.call('audio.status')).glitches === 0);
e2.stop();
console.log(ok ? 'PASS' : 'FAIL');
process.exit(ok ? 0 : 1);
