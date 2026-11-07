// JACK: with a JACK server running (for example `jackd -d dummy -r 48000 -p 512`) the engine lists the JACK driver, opens a stream
// on it and plays the plugin MIDI test through it.
//   node tests/engine-jack.mjs <engine> <folder with the MIDI test plugins>
import { startEngine, defaultEngine } from './engine-client.mjs';
import { spawnSync } from 'node:child_process';

const exe = process.argv[2] || defaultEngine();
const folder = process.argv[3];
const e = startEngine(exe);
let ok = true;
const check = (name, cond, detail = '') => { console.log((cond ? 'ok   ' : 'FAIL ') + name + (cond ? '' : ' ' + detail)); if (!cond) ok = false; };

const apis = await e.call('audio.devices');
console.log('drivers:', apis.map((a) => a.api + ' (' + a.devices.length + ' devices)').join(', '));
const jack = apis.find((a) => a.api === 'jack');
check('the JACK driver is listed', !!jack);
if (jack) {
  console.log('JACK devices:', JSON.stringify(jack.devices.map((d) => [d.name, d.inputs, d.outputs, d.sampleRates])));
  const dev = jack.devices.find((d) => d.outputs > 0);
  check('a JACK device with outputs', !!dev);
  if (dev) {
    const st = await e.call('audio.start', { api: 'jack', device: dev.name, sampleRate: 48000, bufferSize: 512, useInput: false });
    console.log('audio.start ->', JSON.stringify(st));
    check('the stream runs on JACK', st.running && st.api === 'jack');
    check('the sample rate is the server\'s', st.sampleRate === 48000);
    await e.call('audio.stop');
  }
}
e.stop();
if (folder) {
  const r = spawnSync(process.execPath, ['tests/engine-midi-out.mjs', exe, folder, 'jack'], { stdio: 'inherit' });
  if (r.status !== 0) ok = false;
}
console.log(ok ? 'PASS' : 'FAIL');
process.exitCode = ok ? 0 : 1;
