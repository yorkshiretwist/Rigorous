// Linux plugin windows: opens the test plugins' windows through the engine on an X11 display (run it under xvfb-run) and checks
// that the host window exists with the plugin's size, that the plugin's own window sits inside it, that the host drives the
// plugin's timer and file descriptor while it is open, and that closing removes the window.
//   xvfb-run -a node tests/engine-gui-x11.mjs <engine> <folder with the test plugins>
import { startEngine } from './engine-client.mjs';
import { spawnSync } from 'node:child_process';
import { readFileSync, existsSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';

const exe = process.argv[2];
const folder = path.resolve(process.argv[3]);
const base = path.join(tmpdir(), 'rigorous-ticks-' + process.pid);
process.env.RIGOROUS_TEST_TICKS = base;
const wait = (ms) => new Promise((r) => setTimeout(r, ms));
let ok = true;
const check = (name, cond, detail = '') => { console.log((cond ? 'ok   ' : 'FAIL ') + name + (cond ? '' : ' ' + detail)); if (!cond) ok = false; };
const tree = () => spawnSync('xwininfo', ['-root', '-tree'], { encoding: 'utf8' }).stdout || '';

const e = startEngine(exe);
const closed = [];
e.on((ev, p) => { if (ev === 'gui.closed') closed.push(p); });
const done = e.waitEvent('scan.done');
await e.call('scan.start', { paths: [folder] });
const plugins = (await done).plugins;
check('both test plugins found', plugins.length === 2, JSON.stringify(plugins.map((p) => p.format)));

const sizes = { clap: '320x200', vst3: '300x180' };
for (const d of plugins) {
  const fmt = d.format;
  console.log('--- ' + fmt);
  const info = await e.call('plugin.add', d);
  check('the plugin reports a window', info.hasGui === true, JSON.stringify(info));
  const title = 'Rigorous GUI test ' + fmt;
  try {
    const r = await e.call('plugin.guiOpen', { nodeId: info.nodeId, title });
    check('plugin.guiOpen succeeds', r.ok === true);
  } catch (err) { check('plugin.guiOpen succeeds', false, err.message); continue; }
  await wait(1200);
  let t = tree();
  const hostLine = t.split('\n').find((l) => l.includes('"' + title + '"')) || '';
  check('the host window exists', !!hostLine, t.slice(0, 600));
  check('the host window has the size the plugin asked for', hostLine.includes(sizes[fmt]), hostLine);
  const childName = 'rigorous-test-' + fmt + '-view';
  check('the plugin window is inside it', t.includes('"' + childName + '"'));
  const file = base + '.' + fmt;
  const readTicks = () => {
    try {
      const n = readFileSync(file, 'utf8').trim().split(/\s+/).map(Number);
      return n.length === 2 && n.every(Number.isFinite) ? n : [0, 0];
    } catch { return [0, 0]; }
  };
  let ticks = readTicks();
  for (let i = 0; i < 20 && (ticks[0] < 5 || ticks[1] < 3); i++) { await wait(200); ticks = readTicks(); }
  console.log('timer ticks, descriptor events:', ticks.join(', '));
  check('the host ran the plugin timer', ticks[0] >= 5);
  check('the host called the plugin for its descriptor', ticks[1] >= 3);
  await e.call('plugin.guiClose', { nodeId: info.nodeId });
  await wait(400);
  t = tree();
  check('closing removes the window', !t.includes('"' + title + '"') && !t.includes('"' + childName + '"'));
  await e.call('plugin.remove', { nodeId: info.nodeId });
}
e.stop();
console.log(ok ? 'PASS' : 'FAIL');
process.exitCode = ok ? 0 : 1;
