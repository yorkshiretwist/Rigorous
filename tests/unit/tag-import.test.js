// Bringing in tags from REAPER and OwlPlug (UI/tag-import.js), and renaming and deleting tags (UI/tags.js).
const test = require('node:test');
const assert = require('node:assert');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const I = require('../../UI/tag-import.js');
const T = require('../../UI/tags.js');
const F = require('../../App/electron/tagfile.js');

const ID = 'A'.repeat(32), ID2 = 'B'.repeat(32);
const plugin = (name, vendor, file, more = {}) => ({ format: 'vst3', uid: name, name, vendor, kind: 'Effect', cats: [], path: 'C:\\VST3\\' + file, ...more });
const words = (r) => Object.fromEntries(r.hits.map((h) => [h.p.name, h.words.map((w) => w.t)]));
const all = { bareOnly: false, skip: [] };

const reaper = {
  tags: '[developer]\r\nTDR_Qq__x64_.dll=Tokyo Qq\r\n[category]\r\nZed_One__x64_.vst3=Reverb|Tape Things|Acme\r\nTDR_Qq__x64_.dll=Compression\r\nShell.vst3<11=Delay\r\nShell.vst3<12=EQ\r\nreacomp.dll=Dynamics\r\nEmpty.vst3=\r\n',
  vst: [`[vstcache]\r\nZed_One__x64_.vst3=00AA,123{${ID},Zed One (Acme, LLC)!!!VSTi\r\nShell.vst3<11=00AA,11{${ID2},Shell Delay Mono (Waves)\r\nreacomp.dll=00A5,1919247213,ReaComp (Cockos)\r\n`],
  clap: [],
};

test('REAPER categories are matched by ID, file, and name with developer', () => {
  const r = I.match(I.readReaper(reaper), [
    plugin('Renamed', 'Someone', 'elsewhere.vst3', { uid: ID.toLowerCase() }),
    plugin('Qq', 'Tokyo Qq', 'TDR Qq (x64).vst3'), plugin('Shell Delay Mono', 'Waves', 'Shell.vst3', { uid: ID2 }), plugin('Shell Verb', 'Waves', 'Shell.vst3'),
  ]);
  assert.deepStrictEqual(words(r), { Renamed: ['Reverb', 'Tape Things'], Qq: ['Compressor'], 'Shell Delay Mono': ['Delay'] });
  assert.strictEqual(r.skipped, 2, 'the EQ in the shell, and ReaComp');
  assert.deepStrictEqual(I.tagList(r.hits).filter((t) => t.odd).map((t) => t.t), ['Tape Things'], 'not a standard tag; the developer is left out');
});

test('the VST2 version of another developer is not taken for the plugin', () => {
  assert.strictEqual(I.match(I.readReaper(reaper), [plugin('Qq', 'Someone Else', 'TDR Qq (x64).vst3')]).hits.length, 0);
});

test('CLAP plugins in REAPER', () => {
  const e = I.readReaper({ tags: '[category]\nZed.clap=Reverb\n', clap: ['[Zed.clap]\n_=1\ncom.acme.zed=0|Zed (Acme)\n'] });
  assert.deepStrictEqual(words(I.match(e, [plugin('Zed', 'Acme', 'x.clap', { format: 'clap', uid: 'com.acme.zed' })])), { Zed: ['Reverb'] });
});

test('a REAPER without categories', () => {
  assert.strictEqual(I.readReaper({ tags: '[developer]\nx.dll=Y\n' }), null);
});

test('REAPER is found in its settings folder', async () => {
  const at = (platform, env) => F.reaperDirs({ platform, env, home: '/home/me' });
  assert.deepStrictEqual(at('win32', { APPDATA: 'C:\\R' }), ['C:\\R\\REAPER']);
  assert.deepStrictEqual(at('darwin', {}), ['/home/me/Library/Application Support/REAPER']);
  assert.deepStrictEqual(at('linux', {}), ['/home/me/.config/REAPER']);
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'rigorous-reaper-')), file = path.join(dir, 'reaper-fxtags.ini');
  assert.strictEqual(await F.readReaper(file), null);
  fs.writeFileSync(file, 'x'); fs.writeFileSync(path.join(dir, 'reaper-vstplugins64.ini'), 'y'); fs.writeFileSync(path.join(dir, 'reaper.ini'), 'z');
  assert.deepStrictEqual(await F.readReaper(file), { file, tags: 'x', vst: ['y'], clap: [] });
});

const owl = (name, file, labels, inside = [name], maker = 'Acme') => ({ name: file, path: 'D:/VST3/' + file, format: 'VST3', manufacturerName: maker,
  footprint: { labels: labels.map((n, id) => ({ id, name: n, color: '#fff' })) }, components: inside.map((n) => ({ name: n, manufacturerName: maker })) });

test('OwlPlug labels are matched by path, or by the names of the plugins in the file', () => {
  const e = I.readOwlPlug(JSON.stringify([owl('Zed One', 'One.vst3', ['reverb', 'Favorite', 'Trial']), owl('', 'Shell.vst3', ['Mixing'], ['A', 'B']), owl('None', 'n.vst3', [])]));
  assert.strictEqual(e.length, 2, 'plugins without labels are left out');
  const r = I.match(e, [plugin('Zed Other', '', 'x', { path: 'd:\\vst3\\ONE.vst3' }), plugin('Zed One', 'Acme Ltd', 'else.clap', { format: 'clap' }), plugin('B', 'Acme', 'q.vst3'), plugin('C', 'Acme', 'r.vst3')]);
  assert.deepStrictEqual(words(r), { 'Zed Other': ['Reverb', 'Trial'], 'Zed One': ['Reverb', 'Trial'], B: ['Mixing'] });
  assert.deepStrictEqual(r.hits.map((h) => h.fav), [true, true, false]);
  assert.deepStrictEqual(I.tagList(r.hits), [{ t: 'Mixing', n: 1, odd: false }, { t: 'Reverb', n: 2, odd: false }, { t: 'Trial', n: 2, odd: true }]);
});

test('files that are not from OwlPlug', () => {
  for (const x of ['', 'name;uid;', '{}', '[]', '[1]', T.fileText(T.emptyFile())]) assert.strictEqual(I.readOwlPlug(x), null, x);
  assert.deepStrictEqual(I.readOwlPlug('[{"path":"a","format":"VST3","footprint":null,"components":null}]'), []);
});

test('importing adds only what is new, and respects removed tags', () => {
  const verb = plugin('Verb', 'Acme', 'v', { cats: ['Reverb'] }), bare = plugin('Zz', 'Acme', 'z'), inst = plugin('Ii', 'Acme', 'i', { kind: 'Instrument' });
  const hits = [verb, bare, inst].map((p) => ({ p, words: [{ t: 'Reverb' }, { t: 'Synth' }] }));
  const mine = T.setTag(T.setTag(T.emptyFile(), [verb], 'Synth', true), [verb], 'Synth', false);
  assert.strictEqual(I.apply(mine, hits, all).count, 3);
  const r = I.apply(T.emptyFile(), hits, { bareOnly: true, skip: ['reverb'] });
  assert.strictEqual(r.count, 2, 'being an instrument is not a tag to go by');
  assert.deepStrictEqual(r.data.plugins.map((p) => [p.name, p.imported]), [['Zz', ['Synth']], ['Ii', ['Synth']]]);
  assert.strictEqual(I.apply(r.data, hits, { bareOnly: true, skip: [] }).count, 0, 'the second time there is nothing new');
  const off = { ...T.emptyFile(), plugins: [{ name: 'Zz', vendor: 'Acme', ids: ['vst3|Zz'], remove: ['Reverb'] }] };
  assert.deepStrictEqual(I.apply(off, [hits[1]], all).data.plugins[0], { name: 'Zz', vendor: 'Acme', ids: ['vst3|Zz'], remove: ['Reverb'], imported: ['Synth'] });
});

test('importing a tag of your own, in the spelling there is', () => {
  const a = T.addTag(T.emptyFile(), 'Live Rig');
  const r = I.apply(a, [{ p: plugin('Zz', 'Acme', 'z'), words: [{ t: 'live rig' }, { t: 'mixing' }] }], all).data;
  assert.deepStrictEqual(r.plugins[0].imported, ['Live Rig', 'mixing']);
  assert.deepStrictEqual(r.tags, ['Live Rig', 'mixing']);
});

const file = (tags, ...plugins) => ({ ...T.emptyFile(), tags, plugins: plugins.map((p, i) => ({ name: 'P' + i, vendor: 'V', ids: ['x|' + i], ...p })) });
const lists = (d) => d.plugins.map(({ add, remove, imported }) => JSON.parse(JSON.stringify({ add, remove, imported })));

test('renaming a tag', () => {
  const d = file(['Rig'], { add: ['Rig'] }, { imported: ['Rig'], remove: ['Rig'] });
  const r = T.renameTag(d, 'rig', 'Stage');
  assert.deepStrictEqual(r.tags, ['Stage']);
  assert.deepStrictEqual(lists(r), [{ add: ['Stage'] }, { remove: ['Stage'], imported: ['Stage'] }]);
  assert.deepStrictEqual(T.renameTag(d, 'Rig', 'RIG').plugins[0].add, ['RIG'], 'only the capitals');
  assert.deepStrictEqual(T.renameTag(d, 'Rig', ' ').tags, ['Rig'], 'not without a name');
  assert.deepStrictEqual(d.tags, ['Rig'], 'the data given is not changed');
});

test('merging one tag into another', () => {
  const d = file(['Comp', 'Warm'], { add: ['Comp', 'Warm'] }, { add: ['Comp'], remove: ['Compressor'] }, { imported: ['Comp'], remove: ['Comp'], add: ['Warm'] });
  const r = T.renameTag(d, 'Comp', 'compressor');
  assert.deepStrictEqual(r.tags, ['Warm']);
  assert.deepStrictEqual(lists(r), [{ add: ['Warm', 'Compressor'] }, { add: ['Compressor'] }, { add: ['Warm'] }]);
});

test('deleting a tag, and adding an empty one', () => {
  const r = T.deleteTag(file(['Rig', 'Warm'], { add: ['Rig'] }, { add: ['Rig', 'Warm'] }), 'rig');
  assert.deepStrictEqual([r.tags, lists(r)], [['Warm'], [{ add: ['Warm'] }]]);
  assert.deepStrictEqual(T.addTag(r, 'warm').tags, ['Warm']);
  assert.deepStrictEqual(T.addTag(r, 'REVERB').tags, ['Warm'], 'a built-in tag');
  assert.deepStrictEqual(T.addTag(r, 'Dirt').tags, ['Warm', 'Dirt']);
});
