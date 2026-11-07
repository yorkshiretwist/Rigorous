// Opens a plugin window through the engine and keeps it open for a few seconds (for manual or scripted inspection).
import { startEngine, defaultEngine } from './engine-client.mjs';
const exe = process.argv[2] || defaultEngine();
const name = process.argv[3] || 'Surge XT';
const secs = Number(process.argv[4] || 6);
const e = startEngine(exe);
e.on((ev, p) => console.log('event', ev, JSON.stringify(p).slice(0, 120)));
const list = (await e.call('scan.list')).plugins;
const d = list.find((p) => p.name === name);
const info = await e.call('plugin.add', d);
console.log('added', info.name, 'gui', info.hasGui);
try { console.log('guiOpen ->', await e.call('plugin.guiOpen', { nodeId: info.nodeId, title: name })); } catch (err) { console.log('guiOpen failed:', err.message); }
await new Promise((r) => setTimeout(r, secs * 1000));
e.stop();
