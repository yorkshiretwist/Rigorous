// Lists the audio drivers (including ASIO) and, if an ASIO device exists, opens it briefly at a small buffer.
import { startEngine, defaultEngine } from './engine-client.mjs';
const exe = process.argv[2] || defaultEngine();
const buf = Number(process.argv[3] || 128);
const e = startEngine(exe);
const apis = await e.call('audio.devices');
for (const a of apis) console.log(a.api, '=>', a.devices.map((d) => `${d.name} (in ${d.inputs}/out ${d.outputs}, rates ${d.sampleRates.join(',')})`));
const asio = apis.find((a) => a.api === 'asio');
if (asio && asio.devices.length) {
  const d = asio.devices.find((x) => x.outputs > 0);
  try {
    const st = await e.call('audio.start', { api: 'asio', device: d.name, sampleRate: 48000, bufferSize: buf, useInput: d.inputs > 0 });
    console.log('ASIO started:', st);
    console.log('settings dialog list while running:', (await e.call('audio.devices')).map((a) => a.api + ':' + a.devices.length));
    await new Promise((r) => setTimeout(r, 1500));
    await e.call('audio.stop');
  } catch (err) { console.log('ASIO start failed:', err.message); }
}
e.stop();
