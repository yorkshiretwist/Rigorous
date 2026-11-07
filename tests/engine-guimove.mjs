// Opens a plugin window, waits while something moves it to another monitor, and prints the sizes before and after.
import { startEngine, defaultEngine } from './engine-client.mjs';
const exe = process.argv[2] || defaultEngine();
const name = process.argv[3] || 'EchoBoy Jr';
const e = startEngine(exe);
const d = (await e.call('scan.list')).plugins.find((p) => p.name === name && p.format === 'vst3');
const info = await e.call('plugin.add', d);
console.log('OPEN', JSON.stringify(await e.call('plugin.guiOpen', { nodeId: info.nodeId, title: name, x: Number(process.argv[4] ?? 100), y: Number(process.argv[5] ?? 100), selfScale: /soundtoys/i.test(d.vendor) })));
await new Promise((r) => setTimeout(r, 1500));
console.log('BEFORE', JSON.stringify(await e.call('plugin.guiInfo', { nodeId: info.nodeId })));
await new Promise((r) => setTimeout(r, 7000));
console.log('AFTER', JSON.stringify(await e.call('plugin.guiInfo', { nodeId: info.nodeId })));
e.stop();
