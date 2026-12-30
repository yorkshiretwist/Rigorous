// Plugin tags in the running app: tabs, the Tag tab, search, the tag filter, changing tags, the folder of the tag file, and the scan
// after updating from a version without categories. Uses made-up plugins and its own settings folder, and never opens an audio device or scans your plugin folders.
// node tests/app-tags.mjs <app executable, or Electron> [App folder, with Electron] [folder for screenshots]   (on Linux under xvfb-run)
import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { cpSync, existsSync, mkdirSync, mkdtempSync, readFileSync, readdirSync, renameSync, rmSync, writeFileSync } from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { connect, wait } from '../docs/screenshots/lib.mjs';

const [exe, ...rest] = process.argv.slice(2);
const appDir = rest[0] && existsSync(path.join(rest[0], 'package.json')) ? path.resolve(rest.shift()) : null;
const shots = rest[0] ? path.resolve(rest[0]) : null;
const port = 9446;
const tmp = mkdtempSync(path.join(os.tmpdir(), 'rigorous-tags-'));

const P = (name, vendor, cats, kind = 'Effect', format = 'vst3', dir = 'one') => ({ format, uid: name, name, vendor, kind, cats, path: path.join(tmp, 'gone', dir, name + '.' + format) });
const plugins = [
  P('Zed Verb', 'Acme', ['Fx', 'Reverb']), P('Zed Space', 'Acme', ['Fx', 'Reverb', 'Delay']), P('Zed Echo', 'Bolt', ['Fx', 'Delay']),
  P('Zed Squash', 'Bolt', ['compressor'], 'Effect', 'clap', 'two'), P('Zed Keys', 'Bolt', ['Instrument', 'Synth'], 'Instrument'), P('Zed Thing', '', ['Fx']),
];
const noDefaults = ['C:\\Program Files\\Common Files\\VST3', 'C:\\Program Files\\Common Files\\CLAP'];

async function run(name, { settings, cache }, fn) {
  const dir = path.join(tmp, name);
  mkdirSync(dir, { recursive: true });
  if (settings) writeFileSync(path.join(dir, 'settings.json'), JSON.stringify({ scanned: true, autoStartAudio: false, removedDefaults: noDefaults, ...settings }));
  if (cache) writeFileSync(path.join(dir, 'plugin-cache.json'), JSON.stringify(cache));
  const app = spawn(exe, [...(appDir ? [appDir] : []), '--remote-debugging-port=' + port, '--user-data-dir=' + dir, '--no-sandbox'],
    { stdio: 'ignore', detached: process.platform !== 'win32', env: { ...process.env, RIGOROUS_DATA_DIR: dir } });
  const gone = new Promise((r) => app.on('exit', r));
  let c;
  try {
    for (let i = 0; i < 80 && !c; i++) { await wait(250); try { c = await connect(port); } catch { /* not up yet */ } }
    assert.ok(c, 'the app window never appeared');
    await until(c, "!!document.querySelector('#plist .grp:not(.noop)')", 'the plugin list');
    await wait(400);
    await fn(c, dir);
  } finally {
    if (c) c.close();
    try { if (process.platform === 'win32') app.kill(); else process.kill(-app.pid, 'SIGKILL'); } catch { /* already gone */ }
    await Promise.race([gone, wait(5000)]);
    await wait(500);
  }
}
async function until(c, expr, what, ms = 20000) {
  for (let t = 0; t < ms; t += 100) { if (await c.ev(expr)) return; await wait(100); }
  throw new Error('timed out waiting for ' + what);
}
// {group: [plugins]} as shown
const listed = (c) => c.ev(`(()=>{const o={};let g;document.querySelectorAll('#plist li').forEach(l=>{if(l.classList.contains('noop'))o.message=l.textContent;else if(l.classList.contains('grp')){g=l.querySelector('.gname').textContent;o[g]=[]}else o[g].push(l.querySelector('.nm').textContent)});return o})()`);
const type = (c, sel, text) => c.ev(`(()=>{const q=document.querySelector(${JSON.stringify(sel)});q.value=${JSON.stringify(text)};q.dispatchEvent(new Event('input',{bubbles:true}))})()`);
const options = (c) => c.ev("[...document.querySelectorAll('.tagopts li')].map(l=>(l.getAttribute('aria-selected')==='true'?'*':'')+l.querySelector('.nm').textContent+' '+l.querySelector('.ct').textContent)");
const key = async (c, k) => { for (const t of ['keyDown', 'keyUp']) await c.send('Input.dispatchKeyEvent', { type: t, key: k, code: k, windowsVirtualKeyCode: { ArrowDown: 40, ArrowUp: 38, Enter: 13, Escape: 27, Tab: 9 }[k] }); await wait(80); };
const chips = (c) => c.ev("[...document.querySelectorAll('.chip.tagf')].map(b=>b.textContent)");
const shot = async (c, n) => { if (shots) await c.shot(path.join(shots, n + '.png'), null); };
const cacheOf = (list, more = {}) => Object.fromEntries(list.map((p) => [p.path, { v: 2, stamp: 'x', failed: false, plugins: [p], ...more }]));

try {
  // someone who was on the Type tab, which is gone
  await run('browse', { settings: { pluginTab: 'type', recentPlugins: ['vst3|Zed Echo'] }, cache: cacheOf(plugins) }, async (c) => {
    assert.deepEqual(await c.ev("[...document.querySelectorAll('#ptabs button')].map(b=>b.textContent)"), ['Recent', 'Tag', 'Developer', 'Folder']);
    assert.equal(await c.ev("document.querySelector('#ptabs [aria-selected=true]').textContent"), 'Tag');
    assert.equal(await c.ev("document.getElementById('q').placeholder"), 'Search names or tags');
    const all = await listed(c);
    assert.deepEqual(Object.keys(all), ['Compressor', 'Delay', 'Dynamics', 'Instrument', 'Reverb', 'Synth', 'Untagged']);
    assert.deepEqual(all.Reverb, ['Zed Space', 'Zed Verb']);
    assert.deepEqual(all.Delay, ['Zed Echo', 'Zed Space']);
    assert.deepEqual(all.Untagged, ['Zed Thing']);
    console.log('ok: tab order, and plugins grouped by tag');
    await shot(c, 'tag-tab');

    await type(c, '#q', 'REVERB');
    assert.deepEqual(await listed(c), { Delay: ['Zed Space'], Reverb: ['Zed Space', 'Zed Verb'] });
    await type(c, '#q', 'bolt');
    assert.deepEqual(Object.keys(await listed(c)), ['Compressor', 'Delay', 'Dynamics', 'Instrument', 'Synth'], 'developers are still searched');
    await type(c, '#q', 'zed v');
    assert.deepEqual(await listed(c), { Reverb: ['Zed Verb'] });
    await type(c, '#q', '');
    console.log('ok: search by tag, developer and name');

    await c.click('#ptabs [data-t="developer"]');
    assert.deepEqual(Object.keys(await listed(c)), ['Acme', 'Bolt', 'Unknown developer']);
    await c.mouse('#addTag'); await wait(100);
    assert.deepEqual(await options(c), ['Compressor 1', 'Delay 2', 'Dynamics 1', 'Instrument 1', 'Reverb 2', 'Synth 1']);
    await key(c, 'ArrowDown'); await key(c, 'Enter');
    assert.deepEqual(await chips(c), ['Delay \u00d7']);
    assert.deepEqual(await options(c), ['*Delay 2', 'Reverb 1'], 'only tags that would still show something');
    await c.mouse('.tagopts li:nth-child(2)'); await wait(100);
    assert.deepEqual(await listed(c), { Acme: ['Zed Space'] }, 'two tags mean both');
    await shot(c, 'tag-filter');
    await type(c, '.tagpop input', 'zzz');
    assert.deepEqual(await options(c), []);
    await key(c, 'Escape');
    assert.equal(await c.ev("!!document.querySelector('.tagpop')||document.activeElement.id"), 'addTag', 'Escape closes it and goes back to the button');
    console.log('ok: tag filter, with mouse and keyboard');

    await c.click('#ptabs [data-t="recent"]');
    assert.deepEqual((await listed(c)).message, 'No plugins match', 'the filter works on every tab');
    await c.mouse('.chip.tagf:nth-child(2)'); await wait(100);
    assert.deepEqual(await listed(c), { 'Recently used': ['Zed Echo'] });
    await c.click('#chips [data-f="clap"]');
    assert.deepEqual(await chips(c), ['Delay \u00d7'], 'the format chips leave the tags alone');
    await c.click('#chips [data-f="all"]');
    await c.mouse('.chip.tagf'); await wait(100);
    assert.deepEqual(await chips(c), []);
    await c.mouse('#addTag'); await wait(100); await c.mouse('#canvas', { dy: 150 }); await wait(100);
    assert.equal(await c.ev("!!document.querySelector('.tagpop')"), false, 'a click elsewhere closes it');
    console.log('ok: removing filters, and together with the other filters');
  });

  // ---------- changing tags
  const shared = path.join(tmp, 'shared'), other = path.join(tmp, 'other');
  mkdirSync(shared); mkdirSync(other);
  const NAME = 'plugin-tags.json', file = (d) => JSON.parse(readFileSync(path.join(d, NAME), 'utf8'));
  const entry = (d, name) => file(d).plugins.find((p) => p.name === name);
  const row = (name) => `(()=>{const l=[...document.querySelectorAll('#plist li[data-k]')].find(l=>l.querySelector('.nm').textContent===${JSON.stringify(name)});l.scrollIntoView({block:'nearest'});const b=l.querySelector('.nm').getBoundingClientRect();return {x:b.left+20,y:b.top+b.height/2}})()`;
  // a real mouse click on a row; mod: 2 Ctrl, 8 Shift
  const clickRow = async (c, name, { button = 'left', mod = 0 } = {}) => {
    const at = await c.ev(row(name));
    await c.send('Input.dispatchMouseEvent', { type: 'mouseMoved', ...at });
    for (const t of ['mousePressed', 'mouseReleased']) await c.send('Input.dispatchMouseEvent', { type: t, ...at, button, buttons: button === 'left' ? 1 : 2, clickCount: 1, modifiers: mod });
    await wait(120);
  };
  const tagsShown = (c) => c.ev("[...document.querySelectorAll('.tagset .tg')].map(t=>t.firstChild.textContent+(t.classList.contains('auto')?'':'!'))");  // ! = added by the user
  const picked = (c) => c.ev("[...new Set([...document.querySelectorAll('#plist li.picked .nm')].map(n=>n.textContent))]");
  const settle = () => wait(300);

  await run('edit', { settings: { pluginTab: 'developer', tagFolder: shared }, cache: cacheOf(plugins) }, async (c, dir) => {
    await clickRow(c, 'Zed Space', { button: 'right' });
    assert.deepEqual(await tagsShown(c), ['Delay', 'Reverb']);
    assert.equal(existsSync(path.join(shared, NAME)), false, 'looking does not make a file');
    await type(c, '.tagpop input', 'live rig');
    assert.deepEqual(await c.ev("[...document.querySelectorAll('.tagopts li')].map(l=>l.textContent)"), ['Create \u201clive rig\u201d']);
    await key(c, 'Enter'); await settle();
    assert.deepEqual(await tagsShown(c), ['Delay', 'live rig!', 'Reverb']);
    await c.click('.tagset .tg:first-child button'); await settle();
    assert.deepEqual(await tagsShown(c), ['live rig!', 'Reverb']);
    assert.deepEqual([entry(shared, 'Zed Space').add, entry(shared, 'Zed Space').remove], [['live rig'], ['Delay']]);
    assert.equal(JSON.stringify(file(shared)).includes('gone'), false, 'no paths in the file');
    await shot(c, 'tag-edit');
    await c.click('.tgone button'); await settle();
    assert.deepEqual(await tagsShown(c), ['Delay', 'live rig!', 'Reverb']);
    await c.click('.tagset .tg:first-child button'); await settle();
    await key(c, 'Escape');
    assert.equal(await c.ev("document.activeElement.className"), 'tagbtn', 'the focus goes back to the row');
    console.log('ok: adding, removing and putting back tags of one plugin');

    await clickRow(c, 'Zed Space'); await clickRow(c, 'Zed Echo', { mod: 2 });
    assert.deepEqual(await picked(c), ['Zed Space', 'Zed Echo']);
    await clickRow(c, 'Zed Echo', { mod: 2 }); await clickRow(c, 'Zed Space'); await clickRow(c, 'Zed Keys', { mod: 8 });
    assert.deepEqual(await picked(c), ['Zed Space', 'Zed Verb', 'Zed Echo', 'Zed Keys']);
    await clickRow(c, 'Zed Echo', { button: 'right' });
    assert.equal(await c.ev("document.querySelector('.tagpop h4').textContent"), '4 plugins selected');
    await shot(c, 'tag-bulk');
    await type(c, '.tagpop input', 'live');
    assert.equal(await c.ev("document.querySelector('.tagopts input').indeterminate"), true);
    await key(c, 'Enter'); await settle();
    assert.equal(await c.ev("document.querySelector('.tagopts input').checked"), true);
    for (const n of ['Zed Space', 'Zed Verb', 'Zed Echo', 'Zed Keys']) assert.deepEqual(entry(shared, n).add, ['live rig'], n);
    await key(c, 'Enter'); await settle();
    assert.equal(entry(shared, 'Zed Verb'), undefined, 'a second time takes it from all of them');
    await key(c, 'Enter'); await settle(); await key(c, 'Escape');
    await type(c, '#q', 'zed v');
    assert.deepEqual(await picked(c), ['Zed Verb'], 'plugins that are hidden are no longer selected');
    await type(c, '#q', '');
    console.log('ok: tagging several plugins');

    // another computer saves in the same folder
    const theirs = file(shared); theirs.plugins.push({ name: 'Zed Thing', vendor: '', ids: ['vst3|Zed Thing'], add: ['Theirs'] });
    writeFileSync(path.join(shared, NAME), JSON.stringify(theirs));
    await clickRow(c, 'Zed Squash', { button: 'right' }); await type(c, '.tagpop input', 'guitar'); await key(c, 'Enter'); await settle();
    assert.deepEqual([entry(shared, 'Zed Thing').add, entry(shared, 'Zed Squash').add], [['Theirs'], ['Guitar']]);
    await key(c, 'Escape');
    await c.click('#ptabs [data-t="tag"]');
    const all = await listed(c);
    assert.deepEqual([all.Theirs, all.Guitar, all['live rig']], [['Zed Thing'], ['Zed Squash'], ['Zed Echo', 'Zed Keys', 'Zed Space', 'Zed Verb']]);
    assert.equal('Untagged' in all, false);
    assert.deepEqual(readdirSync(shared), [NAME]);
    assert.equal(existsSync(path.join(dir, NAME)), false);
    console.log('ok: a change made by another computer is kept');
  });

  await run('edit', {}, async (c) => {
    assert.deepEqual((await listed(c)).Theirs, ['Zed Thing']);
    console.log('ok: the tags are there after a restart');

    // the drive goes away, and comes back
    renameSync(shared, shared + '-off');
    await c.ev("window.dispatchEvent(new Event('focus'))"); await settle();
    assert.deepEqual((await listed(c)).Theirs, ['Zed Thing'], 'the tags stay in view');
    await clickRow(c, 'Zed Thing', { button: 'right' });
    assert.equal(await c.ev("document.querySelector('.tagpop input').disabled&&/not available/.test(document.querySelector('.tnote').textContent)"), true);
    await key(c, 'Escape');
    assert.equal(existsSync(shared), false, 'the folder is not made again');
    renameSync(shared + '-off', shared);
    await c.ev("window.dispatchEvent(new Event('focus'))"); await settle();
    await clickRow(c, 'Zed Thing', { button: 'right' }); await type(c, '.tagpop input', 'Pitch'); await key(c, 'Enter'); await settle(); await key(c, 'Escape');
    assert.deepEqual(entry(shared, 'Zed Thing').add, ['Theirs', 'Pitch']);
    console.log('ok: a folder that goes away and comes back');

    // another folder, without and with a tag file in it
    assert.equal(await c.ev(`window.__rigorous.setTagFolder(${JSON.stringify(other)})`), true);
    assert.deepEqual(file(other), file(shared), 'the tags are copied, and the old file stays');
    const there = file(shared); there.plugins = [{ name: 'Zed Verb', vendor: 'Acme', ids: [], add: ['Old'] }];
    writeFileSync(path.join(shared, NAME), JSON.stringify(there));
    await c.ev(`void window.__rigorous.setTagFolder(${JSON.stringify(shared)})`); await settle();
    await shot(c, 'tag-folder-merge');
    await c.clickText('Merge', '.modal.on'); await settle();
    assert.deepEqual(entry(shared, 'Zed Verb').add, ['Old', 'live rig']);
    assert.deepEqual(entry(shared, 'Zed Thing').add, ['Theirs', 'Pitch']);
    await c.ev('window.__rigorous.openPrefs()'); await wait(200);
    assert.equal(await c.ev("document.getElementById('pf_tagFolder').value"), shared);
    assert.equal(await c.ev("document.getElementById('tdDef').disabled"), false);
    await c.ev("document.getElementById('pf_tagFolder').scrollIntoView({block:'center'})"); await shot(c, 'tag-prefs');
    await c.ev(`window.__rigorous.setTagFolder(${JSON.stringify(path.join(tmp, 'nowhere'))})`);
    assert.match(await c.ev("[...document.querySelectorAll('.modal.on')].pop().textContent"), /cannot save files in this folder/);
    console.log('ok: choosing another folder');
  });

  // a file this version must not touch
  const newer = JSON.stringify({ format: 'rigorous-plugin-tags', version: 9, plugins: [] });
  writeFileSync(path.join(other, NAME), newer);
  await run('newer', { settings: { tagFolder: other }, cache: cacheOf(plugins) }, async (c) => {
    assert.match(await c.ev("document.getElementById('notice').textContent"), /newer version/);
    assert.deepEqual((await listed(c)).Reverb, ['Zed Space', 'Zed Verb'], 'automatic tags still work');
    assert.equal(readFileSync(path.join(other, NAME), 'utf8'), newer);
    console.log('ok: a file from a newer version is left alone');
  });

  // saved by a version that did not read categories
  const clap = ['Engine/build/Release/RigorousTest.clap', 'Engine/build/RigorousTest.clap'].find((p) => existsSync(p));
  if (!clap) console.log('RigorousTest.clap is not built: the scan after updating is skipped');
  else {
    const dir = path.join(tmp, 'plugins'), at = path.join(dir, 'RigorousTest.clap');
    mkdirSync(dir); cpSync(clap, at);
    const old = { format: 'clap', uid: 'old', name: 'Old Entry', vendor: 'Rigorous', kind: 'Effect', path: at };
    await run('update', { settings: { scanPaths: [dir] }, cache: { [at]: { stamp: 'x', failed: false, plugins: [old] } } }, async (c) => {
      await until(c, "document.querySelector('#plist').textContent.includes('Instrument')", 'the scan after updating');
      assert.equal(await c.ev("document.getElementById('notice').hidden||document.getElementById('notice').textContent"), 'Your plugins now have tags', 'it says what the scan was for');
      assert.equal('Untagged' in (await listed(c)), false);
      console.log('ok: old results are scanned again by themselves');
    });
  }
  console.log('PASS');
} finally {
  await wait(500);
  rmSync(tmp, { recursive: true, force: true, maxRetries: 5, retryDelay: 500 });
}
