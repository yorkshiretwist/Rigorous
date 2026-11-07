// Opens each named plugin's window in turn and prints the sizes it reports (see the engine log lines on stderr).
import { startEngine, defaultEngine } from './engine-client.mjs';
const exe = process.argv[2] || defaultEngine();
const names = process.argv.slice(3);
const e = startEngine(exe);
const list = (await e.call('scan.list')).plugins;
for (const n of names) {
  const d = list.find((p) => p.name === n && p.format === 'vst3');
  if (!d) { console.log('not found', n); continue; }
  const info = await e.call('plugin.add', d);
  try { console.log('OPEN', n, JSON.stringify(await e.call('plugin.guiOpen', { nodeId: info.nodeId, title: n, selfScale: false }))); } catch (err) { console.log(n, 'guiOpen failed', err.message); }
  await new Promise((r) => setTimeout(r, 1500));
  try { console.log('SIZE', n, JSON.stringify(await e.call('plugin.guiInfo', { nodeId: info.nodeId }))); } catch (err) { console.log('SIZE', n, err.message); }
  await e.call('plugin.remove', { nodeId: info.nodeId });
}
e.stop();
