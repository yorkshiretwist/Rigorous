import { startEngine, defaultEngine } from './engine-client.mjs';
const exe = process.argv[2] || defaultEngine();
const only = process.argv.slice(3);
const e = startEngine(exe);
const list = (await e.call('scan.list')).plugins;
console.log('cached plugins:', list.length);
const dev = await e.call('audio.devices');
console.log(JSON.stringify(dev.map(a => ({ api: a.api, devices: a.devices.map(d => `${d.name} in${d.inputs} out${d.outputs}${d.isDefault ? ' *' : ''}`) })), null, 1));
const st = await e.call('audio.start', { api: dev[0].api, sampleRate: 48000, bufferSize: 512, useInput: false });
console.log('audio', st);
let ok = 0, bad = [];
const pick = only.length ? list.filter(p => only.some(o => p.name.toLowerCase().includes(o.toLowerCase()))) : list;
for (const p of pick) {
  try {
    const info = await e.call('plugin.add', p);
    const params = await e.call('plugin.params', { nodeId: info.nodeId });
    const state = await e.call('plugin.getState', { nodeId: info.nodeId });
    await e.call('graph.set', { wires: [
      { id: 1, a: info.nodeId, b: 'audio-out', pa: info.numOut >= 2 ? ['o0', 'o1'] : ['o0'], pb: info.numOut >= 2 ? ['i0', 'i1'] : ['i0', 'i1'], type: 'audio', en: true }] });
    await new Promise(r => setTimeout(r, 150));
    await e.call('plugin.remove', { nodeId: info.nodeId });
    ok++;
    if (only.length) console.log(p.name, 'in', info.numIn, 'out', info.numOut, 'midi', info.acceptsMidi, 'gui', info.hasGui, 'params', params.length, 'state', state.state.length);
  } catch (err) { bad.push(`${p.name}: ${err.message}`); }
}
console.log('loaded OK', ok, 'of', pick.length);
console.log(bad.join('\n'));
e.stop();
