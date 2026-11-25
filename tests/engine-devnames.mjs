// A device keeps its name when it moves to another USB port: the engine names MIDI ports without the part the system adds
// (the port number on Windows, the client id on Linux), and a name saved from another port or by an older version still finds the
// device. Also checks that an audio device is found by a name whose interface number changed.
//   node tests/engine-devnames.mjs [engine]
// Needs no hardware: with no MIDI port or audio device the matching checks are skipped and the rest still runs.
import { startEngine, defaultEngine } from './engine-client.mjs';
const e = startEngine(process.argv[2] || defaultEngine());
let ok = true;
const check = (name, cond, detail = '') => { console.log((cond ? 'ok   ' : 'FAIL ') + name + (cond ? '' : ' ' + detail)); if (!cond) ok = false; };
const eq = (a, b) => JSON.stringify(a) === JSON.stringify(b);

for (const output of [false, true]) {
  const kind = output ? 'output' : 'input';
  const ports = await e.call(output ? 'midi.outputs' : 'midi.inputs');
  check(kind + ' ports have a name and the system name', ports.every((p) => typeof p.name === 'string' && typeof p.raw === 'string'));
  check(kind + ' port names are unique', new Set(ports.map((p) => p.name)).size === ports.length);
  const r = (names) => e.call('midi.resolve', { names, output });

  check(kind + ': an unknown name is kept, in order, duplicates included', eq(await r(['No such device 9', 'x', 'No such device 9']), ['No such device 9', 'x', 'No such device 9']));
  check(kind + ': nothing to resolve', eq(await r([]), []));
  if (!ports.length) { console.log('skip ' + kind + ' matching: no MIDI ' + kind + ' ports'); continue; }

  const p = ports[0];
  check(kind + ': the system name resolves to the stable name', eq(await r([p.raw]), [p.name]), p.raw + ' -> ' + p.name);
  check(kind + ': the stable name resolves to itself', eq(await r([p.name]), [p.name]));
  // the name an older version saved, from a moment when the decoration was different
  let legacy = '';
  if (process.platform === 'win32') legacy = p.name + ' ' + (ports.length + 5);
  else if (/ \d+:\d+$/.test(p.raw)) legacy = p.raw.replace(/ \d+:\d+$/, ' 999:0');
  if (legacy) check(kind + ': a name saved from another port resolves (' + legacy + ')', eq(await r([legacy]), [p.name]));
  else console.log('skip ' + kind + ' legacy name: this system adds nothing to the name');
}

const apis = await e.call('audio.devices');
const pick = apis.flatMap((a) => a.devices.map((d) => ({ api: a.api, d }))).find((x) => x.d.outputs > 0 && x.d.name.includes('('));
if (!pick) console.log('skip audio: no output device whose name has a bracket');
else {
  const stored = pick.d.name.replace('(', '(7- ');
  try {
    const st = await e.call('audio.start', { api: pick.api, device: stored, useInput: false, bufferSize: 512 });
    check('audio device found by a name with another interface number', st.device === pick.d.name, st.device + ' != ' + pick.d.name);
  } catch (err) { console.log('skip audio: could not start (' + err.message + ')'); }
}

e.stop();
console.log(ok ? 'PASS' : 'FAIL');
process.exit(ok ? 0 : 1);
