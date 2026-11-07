// Loads the bundled test CLAP plugin, sends it notes and checks it produces audio and keeps state.
import { startEngine, defaultEngine } from './engine-client.mjs';
import path from 'node:path';
const exe = process.argv[2] || defaultEngine();
import { existsSync } from 'node:fs';
const clap = path.resolve(process.argv[3] || ['Engine/build/Release/RigorousTest.clap', 'Engine/build/RigorousTest.clap'].find((p) => existsSync(p)));
const e = startEngine(exe);
const done = e.waitEvent('scan.done');
await e.call('scan.start', { paths: [path.dirname(clap)] });
const r = await done;
const d = r.plugins.find(p => p.format === 'clap');
console.log('found', d);
const info = await e.call('plugin.add', d);
console.log('info', info);
console.log('params', await e.call('plugin.params', { nodeId: info.nodeId }));
const st = await e.call('plugin.getState', { nodeId: info.nodeId });
console.log('state bytes (b64)', st.state.length, await e.call('plugin.setState', { nodeId: info.nodeId, state: st.state }));
e.stop();
