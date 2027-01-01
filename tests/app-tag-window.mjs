// The Plugin tags window in the running app: new, renamed, merged and deleted tags, export and import, and the imports from REAPER and
// OwlPlug. Uses made-up plugins and its own folders; the file dialogs are answered by the test.
// node tests/app-tag-window.mjs <app executable, or Electron> [App folder, with Electron] [folder for screenshots]   (on Linux under xvfb-run)
import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { connect, wait } from '../docs/screenshots/lib.mjs';

const [exe, ...rest] = process.argv.slice(2);
const appDir = rest[0] && existsSync(path.join(rest[0], 'package.json')) ? path.resolve(rest.shift()) : null;
const shots = rest[0] ? path.resolve(rest[0]) : null;
const port = 9447, mainPort = 9448;
const tmp = mkdtempSync(path.join(os.tmpdir(), 'rigorous-tagwin-')), data = path.join(tmp, 'data'), config = path.join(tmp, 'config');
mkdirSync(data); mkdirSync(path.join(config, 'REAPER'), { recursive: true });
const at = (name) => path.join(tmp, name), out = at('export.json');
const P = (name, vendor, cats, kind = 'Effect') => ({ format: 'vst3', uid: name, name, vendor, kind, cats, path: path.join(tmp, 'gone', name + '.vst3') });
const plugins = [P('Zed Verb', 'Acme', ['Fx', 'Reverb']), P('Zed Thing', 'Acme', ['Fx']), P('Zed Other', 'Bolt', ['Fx']), P('Zed Keys', 'Bolt', ['Instrument'], 'Instrument')];
writeFileSync(path.join(data, 'settings.json'), JSON.stringify({ scanned: true, autoStartAudio: false, pluginTab: 'tag', tagFolder: data, removedDefaults: ['C:\\Program Files\\Common Files\\VST3', 'C:\\Program Files\\Common Files\\CLAP'] }));
writeFileSync(path.join(data, 'plugin-cache.json'), JSON.stringify(Object.fromEntries(plugins.map((p) => [p.path, { v: 2, stamp: 'x', failed: false, plugins: [p] }]))));
writeFileSync(path.join(config, 'REAPER', 'reaper-fxtags.ini'), '[category]\r\nZed_Thing.vst3=Delay\r\nZed_Verb.vst3=EQ\r\nZed_Keys.vst3=Synth|My Stuff\r\nreacomp.dll=Dynamics\r\n');
const owl = (p, labels) => ({ name: 'x', path: p.path.replace(/\\/g, '/'), format: 'VST3', components: [{ name: p.name, manufacturerName: p.vendor }], footprint: { labels: labels.map((name) => ({ name })) } });
writeFileSync(at('owl.json'), JSON.stringify([owl(plugins[0], ['Favorite', 'Hall']), owl(plugins[2], ['Phaser', 'Trial']), owl(plugins[3], [])]));
writeFileSync(at('wrong.json'), '{"a":1}');

const app = spawn(exe, ['--inspect=' + mainPort, ...(appDir ? [appDir] : []), '--remote-debugging-port=' + port, '--user-data-dir=' + data, '--no-sandbox'],
  { stdio: 'ignore', detached: process.platform !== 'win32', env: { ...process.env, RIGOROUS_DATA_DIR: data, APPDATA: config, XDG_CONFIG_HOME: config } });
const gone = new Promise((r) => app.on('exit', r));
let c, main, lastId = 0;
// what the next file dialog answers
async function answer(file) {
  const id = ++lastId;
  const r = new Promise((ok) => { main.onmessage = (e) => { const m = JSON.parse(e.data); if (m.id === id) ok(m); }; });
  main.send(JSON.stringify({ id, method: 'Runtime.evaluate', params: { includeCommandLineAPI: true, expression: `{const d=require('electron').dialog,f=${JSON.stringify(file)};d.showOpenDialog=async()=>({canceled:!f,filePaths:f?[f]:[]});d.showSaveDialog=async()=>({canceled:!f,filePath:f||''});1}` } }));
  const m = await r;
  assert.ok(!m.result.exceptionDetails, JSON.stringify(m.result.exceptionDetails));
}
const saved = () => JSON.parse(readFileSync(path.join(data, 'plugin-tags.json'), 'utf8'));
const entry = (name) => saved().plugins.find((p) => p.name === name);
const shot = async (n) => { if (shots) await c.shot(path.join(shots, n + '.png'), null); };
const settle = () => wait(300);
const top = (js) => c.ev(`(()=>{const m=[...document.querySelectorAll('.modal.on')].pop();return ${js}})()`);
const press = async (text) => { await top(`(()=>{const b=[...m.querySelectorAll('button')].find(b=>b.textContent===${JSON.stringify(text)});if(!b)throw new Error('no button '+${JSON.stringify(text)}+' in '+m.textContent);if(b.disabled)throw new Error('disabled: '+b.textContent);b.click()})()`); await settle(); };
const act = async (tag, what) => { await c.ev(`document.querySelector('.ttable [aria-label=${JSON.stringify(what + ' ' + tag)}]').click()`); await settle(); };
const enter = async (text, key = 'Enter') => { await c.ev(`(()=>{const i=document.querySelector('.ttable input');i.value=${JSON.stringify(text)};i.dispatchEvent(new KeyboardEvent('keydown',{key:'${key}',bubbles:true}))})()`); await settle(); };
const row = (tag) => c.ev(`(()=>{const r=[...document.querySelectorAll('.ttable tbody tr')].find(r=>r.firstChild.textContent===${JSON.stringify(tag)});return r&&[...r.children].slice(1,3).map(x=>x.textContent)})()`);
const said = () => c.ev("document.querySelector('.twsay').textContent");
const windows = () => c.ev("document.querySelectorAll('.modal.on').length");

try {
  for (let i = 0; i < 80 && !c; i++) { await wait(250); try { c = await connect(port); } catch { /* not up yet */ } }
  assert.ok(c, 'the app window never appeared');
  const target = (await (await fetch(`http://127.0.0.1:${mainPort}/json`)).json())[0];
  main = new WebSocket(target.webSocketDebuggerUrl);
  await new Promise((r) => (main.onopen = r));
  for (let i = 0; i < 100 && !(await c.ev("!!document.querySelector('#plist .grp:not(.noop)')")); i++) await wait(100);
  await wait(400);

  await c.clickText('View'); await c.clickText('Plugin tags...');
  assert.equal(await windows(), 1);
  assert.deepEqual([await row('Reverb'), await row('Instrument')], [['1', '\u2013'], ['1', '\u2013']]);
  assert.match(await c.ev("document.querySelector('.twnote').textContent"), /^2 plugins have no tag\. .*plugin-tags\.json$/);
  assert.equal(await c.ev(`!!document.querySelector('[aria-label="Delete Reverb"]')`), false, 'built-in tags stay');

  await press('New tag'); await enter('Stage');
  assert.deepEqual([await row('Stage'), saved().tags], [['0', '\u2013'], ['Stage']]);
  await press('New tag'); await enter('stage');
  assert.equal(await said(), 'There is already a tag called Stage.');
  await enter('x', 'Escape');
  assert.equal(await windows(), 1, 'Escape leaves the name, not the window');
  await act('Stage', 'Rename'); await enter('Live rig');
  assert.deepEqual(saved().tags, ['Live rig']);
  console.log('ok: new and renamed tags');

  await press('Import from REAPER...');
  assert.deepEqual(await top("[...m.querySelectorAll('.sum b')].map(b=>b.textContent)"), ['3', '2', '1']);
  assert.deepEqual(await top("[...m.querySelectorAll('.titags input')].map(i=>i.dataset.t+(i.checked?'':' off'))"), ['Delay', 'EQ', 'My Stuff off', 'Synth']);
  await shot('tagwin-reaper');
  await c.ev("document.getElementById('tiBare').click()");
  assert.equal(await top("m.querySelector('.foot').lastChild.textContent"), 'Import tags for 3 plugins');
  await c.ev("document.getElementById('tiBare').click()");
  await press('Import tags for 2 plugins');
  assert.equal(await said(), 'Added tags to 2 plugins.');
  assert.deepEqual([entry('Zed Thing').imported, entry('Zed Keys').imported, entry('Zed Verb')], [['Delay'], ['Synth'], undefined]);
  console.log('ok: import from REAPER');

  await answer(at('owl.json'));
  await press('Import from OwlPlug...'); await shot('tagwin-owl-how'); await press('Choose file...');
  assert.deepEqual(await top("[...m.querySelectorAll('.titags input')].map(i=>i.dataset.t+(i.checked?'':' off'))"), ['Hall', 'Phaser', 'Trial off']);
  await shot('tagwin-owl');
  await press('Import tags for 2 plugins');
  assert.deepEqual([entry('Zed Verb').imported, entry('Zed Other').imported], [['Hall'], ['Phaser']]);
  assert.deepEqual(JSON.parse(readFileSync(path.join(data, 'settings.json'), 'utf8')).favourites, ['vst3|Zed Verb']);
  assert.deepEqual(await row('Phaser'), ['1', '1']);
  await shot('tagwin');
  console.log('ok: import from OwlPlug');

  await answer(out);
  await press('Export...');
  assert.deepEqual(JSON.parse(readFileSync(out, 'utf8')), saved());
  await act('Hall', 'Merge into');
  await top("(m.querySelector('select').value='Reverb')"); await press('Merge');
  assert.deepEqual([await row('Hall'), entry('Zed Verb').imported], [undefined, ['Reverb']]);
  await act('Phaser', 'Rename'); await enter('modulation'); await press('Merge');
  assert.deepEqual(entry('Zed Other').imported, ['Modulation']);
  await act('Live rig', 'Delete');
  assert.deepEqual([await windows(), saved().tags], [1, []], 'an unused tag goes without asking');
  console.log('ok: merged and deleted tags');

  await press('Import...'); await press('Import tags');
  assert.deepEqual([entry('Zed Other').imported, saved().tags.includes('Live rig')], [['Modulation', 'Phaser'], true]);
  await act('Phaser', 'Delete');
  assert.match(await top('m.textContent'), /takes Phaser off 1 plugin/);
  await press('Delete');
  assert.deepEqual(entry('Zed Other').imported, ['Modulation']);
  await answer(at('wrong.json')); await press('Import...');
  assert.match(await said(), /^This is not a tag file/);
  await answer(null); await press('Export...'); await press('Import...');
  assert.equal(await windows(), 1, 'cancelled dialogs do nothing');
  console.log('ok: export and import');
  console.log('PASS');
} finally {
  if (c) c.close();
  if (main) main.close();
  try { if (process.platform === 'win32') app.kill(); else process.kill(-app.pid, 'SIGKILL'); } catch { /* already gone */ }
  await Promise.race([gone, wait(5000)]); await wait(500);
  rmSync(tmp, { recursive: true, force: true, maxRetries: 5, retryDelay: 500 });
}
