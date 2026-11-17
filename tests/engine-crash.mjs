// Crash reporting: a plugin that crashes takes the engine down, but the engine first writes a file saying which plugin it was running.
//   node tests/engine-crash.mjs <engine> <folder or file with RigorousCrashTest.clap>
// Needs no audio device. Two cases: a crash in a request about a node (loading a saved state), and a crash while a plugin loads.
import { startEngine, defaultEngine } from './engine-client.mjs';
import { existsSync, readFileSync, rmSync, statSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';

const exe = process.argv[2] || defaultEngine();
const arg = process.argv[3];
if (!arg) { console.error('usage: node tests/engine-crash.mjs <engine> <folder with RigorousCrashTest.clap>'); process.exit(2); }
const plugin = statSync(arg).isDirectory() ? path.join(arg, 'RigorousCrashTest.clap') : arg;
const crashFile = path.join(tmpdir(), 'rigorous-crash-test-' + process.pid + '.json');
let ok = true;
const check = (name, cond, detail = '') => { console.log((cond ? 'ok   ' : 'FAIL ') + name + (cond ? '' : ' ' + detail)); if (!cond) ok = false; };
const exited = (e) => new Promise((r) => e.child.on('exit', (code) => r(code)));
const report = () => (existsSync(crashFile) ? JSON.parse(readFileSync(crashFile, 'utf8')) : null);

process.env.RIGOROUS_CRASH_FILE = crashFile;

// 1. a crash inside a request about one node
rmSync(crashFile, { force: true });
let e = startEngine(exe);
await e.waitEvent('ready');
const info = await e.call('plugin.add', { format: 'clap', path: plugin, uid: 'rigorous.test.crash' });
check('plugin loads', info && typeof info.nodeId === 'number');
const gone = exited(e);
e.call('plugin.setState', { nodeId: info.nodeId, state: Buffer.from('crash').toString('base64') }).catch(() => {});
const code = await gone;
check('engine ends when the plugin crashes', code !== 0, 'exit code ' + code);
let r = report();
check('report written', !!r);
check('report names the node', r && r.node === info.nodeId, JSON.stringify(r));
check('report says main thread', r && r.where === 'main', JSON.stringify(r));

// 2. a crash while the plugin loads: no node yet, so the report names the file
rmSync(crashFile, { force: true });
process.env.RIGOROUS_TEST_CRASH_INIT = '1';
e = startEngine(exe);
await e.waitEvent('ready');
const gone2 = exited(e);
e.call('plugin.add', { format: 'clap', path: plugin, uid: 'rigorous.test.crash' }).catch(() => {});
await gone2;
r = report();
check('load crash reported', !!r && r.where === 'load', JSON.stringify(r));
check('load crash names the file', r && r.path === plugin, JSON.stringify(r));
delete process.env.RIGOROUS_TEST_CRASH_INIT;

rmSync(crashFile, { force: true });
console.log(ok ? 'PASS' : 'FAIL');
process.exit(ok ? 0 : 1);
