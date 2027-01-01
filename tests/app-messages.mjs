// The message bar along the bottom of the app: labels, how long a message stays, and the list of recent ones.
// Uses its own settings folder, and never opens an audio device or scans your plugin folders.
// node tests/app-messages.mjs <app executable, or Electron> [App folder, with Electron] [folder for screenshots]   (on Linux under xvfb-run)
import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { existsSync, mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { connect, wait } from '../docs/screenshots/lib.mjs';

const [exe, ...rest] = process.argv.slice(2);
const appDir = rest[0] && existsSync(path.join(rest[0], 'package.json')) ? path.resolve(rest.shift()) : null;
const shots = rest[0] ? path.resolve(rest[0]) : null;
if (shots) mkdirSync(shots, { recursive: true });
const port = 9448;
const dir = mkdtempSync(path.join(os.tmpdir(), 'rigorous-messages-'));
writeFileSync(path.join(dir, 'settings.json'), JSON.stringify({ scanned: true, autoStartAudio: false, removedDefaults: ['C:\\Program Files\\Common Files\\VST3', 'C:\\Program Files\\Common Files\\CLAP'] }));
const gone = path.join(dir, 'gone', 'Zed.vst3');
writeFileSync(path.join(dir, 'plugin-cache.json'), JSON.stringify({ [gone]: { v: 2, stamp: 'x', failed: false, plugins: [{ format: 'vst3', uid: 'Zed', name: 'Zed', vendor: 'Acme', kind: 'Effect', cats: ['Fx'], path: gone }] } }));

const app = spawn(exe, [...(appDir ? [appDir] : []), '--remote-debugging-port=' + port, '--user-data-dir=' + dir, '--no-sandbox'],
  { stdio: 'ignore', detached: process.platform !== 'win32', env: { ...process.env, RIGOROUS_DATA_DIR: dir } });
const exited = new Promise((r) => app.on('exit', r));
let c;
const bar = () => c.ev("(()=>{const l=document.getElementById('msglabel');return {label:l.hidden?'':l.textContent,level:(l.className.match(/lv-(\\w+)/)||[])[1]||'',text:document.getElementById('msgtext').textContent}})()");
const list = () => c.ev("[...document.querySelectorAll('#msglist li')].map(l=>l.lastElementChild.textContent)");
const js = (s) => c.ev(`void window.__rigorous.${s}`);
const click = (id) => c.ev(`document.getElementById('${id}').click()`);
const shot = async (n) => { if (shots) await c.shot(path.join(shots, n + '.png'), null); };
try {
  for (let i = 0; i < 80 && !c; i++) { await wait(250); try { c = await connect(port); } catch { /* not up yet */ } }
  assert.ok(c, 'the app window never appeared');
  for (let i = 0; i < 100 && !(await c.ev("/^Ready/.test((document.getElementById('msgtext')||{}).textContent)")); i++) await wait(100);
  assert.deepEqual(await bar(), { label: '', level: '', text: 'Ready. 1 plugins known.' });
  console.log('ok: a routine message has no label');

  await js("note('warn','Audio glitch','Zed was slow')");
  assert.deepEqual(await bar(), { label: 'Audio glitch', level: 'warn', text: 'Zed was slow' });
  assert.equal(await c.ev("getComputedStyle(document.getElementById('msglabel')).animationName"), 'mbpulse');
  await shot('warning');
  await js("say('Wire created')");
  assert.equal((await bar()).text, 'Zed was slow', 'a routine message waits');
  await js("note('bad','Error','<b>It</b> failed')");
  assert.deepEqual(await bar(), { label: 'Error', level: 'bad', text: '<b>It</b> failed' });
  await js("say('Wire deleted')");
  await wait(8300);
  assert.deepEqual(await bar(), { label: '', level: '', text: 'Wire deleted' }, 'then it is shown');
  console.log('ok: a labelled message stays up for a while');

  await js("note('warn','Disconnected','Waiting for Zed',{keep:true})");
  await wait(8300);
  await js("say('Saved')");
  assert.equal((await bar()).text, 'Saved');
  await wait(8300);
  assert.equal((await bar()).text, 'Waiting for Zed', 'it comes back while it is still going on');
  await js('msgOver()');
  assert.deepEqual(await bar(), { label: '', level: '', text: '' });
  console.log('ok: a problem that is still going on comes back');

  for (const n of [1, 2, 3]) await js(`say('Scanning ${n} of 3',{key:'scan',quiet:true})`);
  await click('msgmore');
  assert.deepEqual(await list(), ['Scanning 3 of 3', 'Saved', 'Disconnected Waiting for Zed', 'Wire deleted', 'Error <b>It</b> failed', 'Wire created', 'Audio glitch Zed was slow', 'Ready. 1 plugins known.', ...(await list()).slice(8)]);
  await shot('list');
  await js("note('good','Connected','Zed is back')");
  assert.equal((await list())[0], 'Connected Zed is back', 'an open list is kept up to date');
  for (const type of ['keyDown', 'keyUp']) await c.send('Input.dispatchKeyEvent', { type, key: 'Escape', code: 'Escape', windowsVirtualKeyCode: 27 });
  assert.equal(await c.ev("document.getElementById('msglist').hidden"), true);
  await click('msgmore');
  await c.ev("document.getElementById('canvas').dispatchEvent(new PointerEvent('pointerdown',{bubbles:true}))");
  assert.equal(await c.ev("document.getElementById('msglist').hidden"), true);
  for (let i = 0; i < 60; i++) await js(`say('Message ${i}')`);
  await click('msgmore');
  assert.equal((await list()).length, 50);
  console.log('ok: the list of recent messages');

  await click('msgmore');
  await c.ev("document.documentElement.dataset.motion='reduce'");
  await js("note('bad','Error','" + 'A long message about something that failed. '.repeat(12) + "')");
  assert.equal(await c.ev("getComputedStyle(document.getElementById('msglabel')).animationName"), 'none');
  assert.equal(await c.ev("document.getElementById('msgbar').offsetHeight+' '+(document.documentElement.scrollWidth<=innerWidth)"), '31 true', 'a long message stays on one line');
  await c.ev("document.documentElement.dataset.theme='light'");
  await shot('light-long');
  console.log('PASS');
} finally {
  if (c) c.close();
  try { if (process.platform === 'win32') app.kill(); else process.kill(-app.pid, 'SIGKILL'); } catch { /* already gone */ }
  await Promise.race([exited, wait(5000)]);
  await wait(500);
  rmSync(dir, { recursive: true, force: true, maxRetries: 5, retryDelay: 500 });
}
