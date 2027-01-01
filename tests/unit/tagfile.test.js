// The tag file: choosing its folder and saving it safely (App/electron/tagfile.js), and changing what is in it (UI/tags.js).
const test = require('node:test');
const assert = require('node:assert');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const F = require('../../App/electron/tagfile.js');
const T = require('../../UI/tags.js');

const temp = () => fs.mkdtempSync(path.join(os.tmpdir(), 'rigorous-tagfile-'));
const put = (dir, text) => fs.writeFileSync(path.join(dir, F.NAME), text);
const get = (dir) => fs.readFileSync(path.join(dir, F.NAME), 'utf8');
const plugin = (name, vendor, cats = [], format = 'vst3') => ({ format, uid: name + format, name, vendor, kind: 'Effect', cats });
// Rigorous installed in `dir`, on this system
const installed = (dir, userData) => ({ packaged: true, platform: process.platform, env: { PORTABLE_EXECUTABLE_DIR: dir, APPIMAGE: path.join(dir, 'R.AppImage') }, execPath: path.join(dir, 'R.app', 'x'), userData });

test('the default folder is the one the user sees Rigorous in', () => {
  const at = (platform, execPath, env = {}, packaged = true) => F.programDir({ packaged, platform, execPath, env, userData: '/data' });
  assert.strictEqual(at('win32', 'C:\\Temp\\abc\\Rigorous.exe', { PORTABLE_EXECUTABLE_DIR: 'D:\\Music' }), 'D:\\Music');
  assert.strictEqual(at('win32', 'D:\\Apps\\Rigorous\\Rigorous.exe'), 'D:\\Apps\\Rigorous');
  assert.strictEqual(at('linux', '/tmp/.mount_x/rigorous', { APPIMAGE: '/home/me/apps/Rigorous.AppImage' }), '/home/me/apps');
  assert.strictEqual(at('linux', '/opt/rigorous/rigorous'), '/opt/rigorous');
  assert.strictEqual(at('darwin', '/Applications/Rigorous.app/Contents/MacOS/Rigorous'), '/Applications');
  assert.strictEqual(at('win32', 'C:\\electron.exe', {}, false), '/data', 'run from source');
});

test('the data folder is used when the default folder cannot be written to', async () => {
  const data = temp(), none = path.join(data, 'not there');
  const r = await F.load(installed(none, data));
  assert.strictEqual(r.dir, data);
  assert.strictEqual(r.fallback, true);
  assert.strictEqual(r.status, 'new');
});

test('the default folder is used when it can be written to, and left clean', async () => {
  const dir = temp(), r = await F.load(installed(dir, temp()));
  assert.strictEqual(r.dir, dir);
  assert.strictEqual(r.isDefault, true);
  assert.deepStrictEqual(fs.readdirSync(dir), []);
});

test('tags come along when Rigorous itself is moved', async () => {
  const old = temp(), now = temp(); put(old, 'mine');
  const r = await F.load(installed(now, temp()), { last: path.join(old, F.NAME) });
  assert.strictEqual(r.text, 'mine');
  assert.strictEqual(get(now), 'mine');
  assert.strictEqual(get(old), 'mine', 'the old one stays');
});

test('a chosen folder that is missing, or has lost its file, is not started again', async () => {
  const dir = temp(), data = temp(), file = path.join(dir, F.NAME);
  assert.strictEqual((await F.load(installed(data, data), { folder: path.join(dir, 'nas') })).status, 'missing');
  assert.strictEqual((await F.load(installed(data, data), { folder: dir, last: file })).status, 'gone');
  assert.strictEqual((await F.load(installed(data, data), { folder: dir })).status, 'new');
  assert.deepStrictEqual(fs.readdirSync(data), []);
});

test('saving, and finding out that someone else saved first', async () => {
  const dir = temp();
  const one = await F.save(dir, '', 'one');
  assert.strictEqual(get(dir), 'one');
  put(dir, 'theirs');
  const r = await F.save(dir, one.stamp, 'two');
  assert.strictEqual(r.conflict, true);
  assert.strictEqual(r.text, 'theirs');
  assert.strictEqual(get(dir), 'theirs', 'nothing was overwritten');
  assert.ok((await F.save(dir, r.stamp, 'three')).stamp);
  assert.deepStrictEqual(fs.readdirSync(dir), [F.NAME], 'no temporary files left');
});

test('a folder that goes away is not made again by a save', async () => {
  const dir = path.join(temp(), 'nas');
  const r = await F.save(dir, '', 'x');
  assert.strictEqual(r.status, 'missing');
  assert.strictEqual(fs.existsSync(dir), false);
});

test('looking at a folder before using it', async () => {
  const dir = temp(), data = temp();
  assert.deepStrictEqual((({ status, writable }) => ({ status, writable }))(await F.inspect(installed(data, data), dir)), { status: 'new', writable: true });
  put(dir, 'x');
  assert.strictEqual((await F.inspect(installed(data, data), dir)).text, 'x');
  assert.strictEqual((await F.inspect(installed(data, data), path.join(dir, 'no'))).writable, false);
});

test('adding a tag, and taking it away again leaves nothing behind', () => {
  const p = plugin('Zed', 'Acme'), a = T.setTag(T.emptyFile(), [p], ' live   rig ', true);
  assert.deepStrictEqual(a.plugins, [{ name: 'Zed', vendor: 'Acme', ids: ['vst3|Zedvst3'], add: ['live rig'] }]);
  assert.deepStrictEqual(a.tags, ['live rig']);
  const b = T.setTag(a, [p], 'LIVE RIG', false);
  assert.deepStrictEqual(b.plugins, []);
  assert.deepStrictEqual(b.tags, ['live rig'], 'the tag itself can still be chosen');
  assert.strictEqual(a.plugins.length, 1, 'the data given is not changed');
});

test('removing an automatic tag is remembered, and can be put back', () => {
  const p = plugin('Zed', 'Acme', ['Fx', 'Reverb', 'Delay']), tags = (d) => T.tagsFor(p, T.entryFinder(d.plugins)(p));
  const a = T.setTag(T.emptyFile(), [p], 'Delay', false);
  assert.deepStrictEqual(a.plugins[0].remove, ['Delay']);
  assert.deepStrictEqual(tags(a), ['Reverb']);
  const b = T.setTag(a, [p], 'delay', true);
  assert.deepStrictEqual(b.plugins, [], 'automatic again, so nothing needs saving');
  assert.deepStrictEqual(T.setTag(b, [p], 'Reverb', true).plugins, [], 'a tag it has already');
});

test('the VST3 and CLAP versions of a plugin share an entry', () => {
  const a = T.setTag(T.emptyFile(), [plugin('Zed', 'Acme Ltd'), plugin('Zed', 'Acme', [], 'clap')], 'Mine', true);
  assert.strictEqual(a.plugins.length, 1);
  assert.deepStrictEqual(a.plugins[0].ids, ['vst3|Zedvst3', 'clap|Zedclap']);
});

test('names that cannot be tags', () => {
  for (const t of ['', '  ', 'untagged', '|']) assert.strictEqual(T.cleanTag(t), '');
  assert.strictEqual(T.cleanTag('reverb'), 'Reverb');
  assert.strictEqual(T.cleanTag('x'.repeat(99)).length, 40);
});

test('a file survives being written and read, with what this version does not know', () => {
  const d = T.setTag(T.emptyFile(), [plugin('B', 'V'), plugin('A', 'V')], 'Mine', true);
  d.later = { a: 1 }; d.plugins[0].note = 'keep';
  const r = T.parseFile('\ufeff' + T.fileText(d)).data;
  assert.deepStrictEqual(r.plugins.map((p) => p.name), ['A', 'B']);
  assert.deepStrictEqual(r.later, { a: 1 });
  assert.strictEqual(r.plugins[1].note, 'keep');
});

test('damaged and newer files are recognised, and odd content is left out', () => {
  assert.strictEqual(T.parseFile('{"format":').error, 'damaged');
  assert.strictEqual(T.parseFile('{}').error, 'damaged');
  assert.strictEqual(T.parseFile('null').error, 'damaged');
  assert.strictEqual(T.parseFile(JSON.stringify({ ...T.emptyFile(), version: 2 })).error, 'newer');
  const d = T.parseFile(JSON.stringify({ format: 'rigorous-plugin-tags', version: 1, tags: ['Live rig', 5], plugins: [null, 'x', { add: 'no', ids: [1, 'a'] }, { name: 'Z', add: ['LIVE RIG', ''] }] })).data;
  assert.deepStrictEqual(d.tags, ['Live rig']);
  assert.deepStrictEqual(d.plugins, [{ name: '', vendor: '', ids: ['a'] }, { name: 'Z', vendor: '', ids: [], add: ['Live rig'] }]);
});

test('merging keeps both, and the second wins where they disagree', () => {
  const zed = plugin('Zed', 'Acme', ['Reverb']), bee = plugin('Bee', 'Bolt');
  let a = T.setTag(T.setTag(T.emptyFile(), [zed], 'Mine', true), [zed], 'Reverb', false);
  let b = T.setTag(T.setTag(T.emptyFile(), [zed, bee], 'mine', true), [zed], 'Other', true);
  b.plugins.find((p) => p.name === 'Zed').add.push('Reverb');
  const m = T.merge(a, b), of = (n) => m.plugins.find((p) => p.name === n);
  assert.deepStrictEqual(of('Zed').add, ['Mine', 'Other', 'Reverb']);
  assert.strictEqual(of('Zed').remove, undefined);
  assert.deepStrictEqual(of('Bee').add, ['Mine'], 'one spelling');
  assert.deepStrictEqual(m.tags, ['Mine', 'Other']);
});
