// The creative themes (UI/themes) and the code that lists them (App/electron/themes.js).
const test = require('node:test');
const assert = require('node:assert');
const { execFileSync } = require('node:child_process');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const themes = require('../../App/electron/themes.js');
const dir = path.join(__dirname, '../../UI/themes');

function make(t, folders) {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'rigorous-themes-'));
  t.after(() => fs.rmSync(root, { recursive: true, force: true }));
  for (const [id, files] of Object.entries(folders)) {
    fs.mkdirSync(path.join(root, id));
    for (const [f, text] of Object.entries(files)) fs.writeFileSync(path.join(root, id, f), text);
  }
  return root;
}

test('themes are listed by name, and one that cannot be used is left out with the reason', (t) => {
  const css = { 'theme.css': '' };
  const root = make(t, {
    zed: { 'theme.json': '{"name":"A theme","base":"light"}', ...css },
    alpha: { 'theme.json': '\uFEFF{"name":" Bee ","base":"dark"}', ...css },
    broken: { 'theme.json': '{"name":', ...css },
    noname: { 'theme.json': '{"base":"dark"}', ...css },
    nobase: { 'theme.json': '{"name":"X","base":"blue"}', ...css },
    nocss: { 'theme.json': '{"name":"X","base":"dark"}' },
    empty: {},
    'Bad name': { 'theme.json': '{"name":"X","base":"dark"}', ...css },
  });
  fs.writeFileSync(path.join(root, 'base.css'), '');
  const bad = {};
  assert.deepStrictEqual(themes.list(root, (id, why) => { bad[id] = why; }), [{ id: 'zed', name: 'A theme', base: 'light' }, { id: 'alpha', name: 'Bee', base: 'dark' }]);
  assert.deepStrictEqual(Object.keys(bad).sort(), ['Bad name', 'broken', 'empty', 'nobase', 'nocss', 'noname']);
  assert.match(bad.nobase, /dark/);
});

test('a missing themes folder gives no themes', () => {
  let why = '';
  assert.deepStrictEqual(themes.list(path.join(os.tmpdir(), 'rigorous-no-such-folder'), (id, w) => { why = w; }), []);
  assert.ok(why);
});

test('the colour of a new window is the saved one, if it is a colour', () => {
  assert.strictEqual(themes.windowColour({ windowBg: '#06070f' }), '#06070f');
  for (const windowBg of [undefined, null, 'red', '#fff', 5, '#06070f;x']) assert.strictEqual(themes.windowColour({ windowBg }), '#101216');
});

test('custom themes: any folder name, faults named, other folders ignored', async (t) => {
  const css = { 'theme.css': '' }, json = '{"name":"Zed","base":"dark"}';
  const root = make(t, { 'My (1) th\u00E9me': { 'theme.json': json, ...css }, b: { 'theme.json': '{"name":"Alpha","base":"light"}', ...css }, broken: { 'theme.json': '{', ...css }, nojson: css, nocss: { 'theme.json': json }, holiday: { 'a.txt': '' }, '.git': { 'theme.json': json, ...css } });
  const r = await themes.listCustom(root);
  assert.deepStrictEqual(r.themes, [{ folder: 'b', name: 'Alpha', base: 'light' }, { folder: 'My (1) th\u00E9me', name: 'Zed', base: 'dark' }]);
  assert.deepStrictEqual(r.bad.map((x) => x.folder), ['broken', 'nocss', 'nojson']);
  assert.match(r.bad[0].why, /theme\.json has a mistake/);
  assert.match((await themes.listCustom(path.join(root, 'gone'))).why, /not there/);
  assert.deepStrictEqual((await themes.custom('')).themes, []);
});

test('only stylesheets, pictures and fonts inside the folder are served', async (t) => {
  const root = make(t, { 'a b': { 'theme.css': 'x{}', 'p.PNG': 'png', 'run.js': '', 'page.html': '', '.hidden.css': '' } });
  const away = make(t, { out: { 'theme.css': 'secret' } });
  fs.mkdirSync(path.join(root, 'a b', 'img'));
  fs.writeFileSync(path.join(root, 'a b', 'img', 'x.webp'), 'webp');
  fs.writeFileSync(path.join(root, 'top.css'), '');
  fs.symlinkSync(path.join(away, 'out'), path.join(root, 'link'), 'junction');
  const get = (p) => themes.serve(root, 'rigorous-theme://custom/1/' + p);
  assert.deepStrictEqual(await get('a%20b/theme.css'), { type: 'text/css', data: Buffer.from('x{}') });
  assert.strictEqual((await get('a%20b/p.PNG')).type, 'image/png');
  assert.strictEqual((await get('a%20b/img/x.webp')).type, 'image/webp');
  const up = '..%2F..%2F' + path.basename(away) + '%2Fout%2Ftheme.css';
  for (const p of ['a%20b/run.js', 'a%20b/page.html', 'a%20b/.hidden.css', 'a%20b/none.css', 'a%20b', 'top.css', '', 'link/theme.css', 'a%20b/' + up, 'a%20b/..%5C..%5Cx.css', 'a%20b/theme.css%00', 'a%20b/theme.css:x.css', '../../x/theme.css', '%E0%A4%A/theme.css']) assert.strictEqual(await get(p), null, p);
  assert.strictEqual(await themes.serve(root, 'rigorous-theme://other/1/a%20b/theme.css'), null);
  assert.strictEqual(await themes.serve('', 'rigorous-theme://custom/1/a%20b/theme.css'), null);
});

test('copies get names of their own, and hold everything', async (t) => {
  const root = make(t, { 'forest copy 3': {} });
  const names = [];
  for (let i = 0; i < 3; i++) names.push((await themes.copy(path.join(dir, 'forest'), root)).folder);
  assert.deepStrictEqual(names, ['Forest copy', 'Forest copy 2', 'Forest copy 4']);
  const made = path.join(root, 'Forest copy');
  assert.deepStrictEqual(fs.readdirSync(made).sort(), fs.readdirSync(path.join(dir, 'forest')).sort());
  assert.deepStrictEqual(fs.readFileSync(path.join(made, 'forest.webp')), fs.readFileSync(path.join(dir, 'forest', 'forest.webp')));
  assert.deepStrictEqual(JSON.parse(fs.readFileSync(path.join(made, 'theme.json'), 'utf8')), { name: 'Forest copy', base: 'dark' });
  assert.strictEqual((await themes.copy(made, root)).name, 'Forest copy 5', 'a copy of a copy');
  const odd = make(t, { x: { 'theme.json': '{"name":"../What? A/B:C","base":"dark","by":"me"}', 'theme.css': '' } });
  const c = await themes.copy(path.join(odd, 'x'), root);
  assert.deepStrictEqual(c, { folder: 'What ABC copy', name: '../What? A/B:C copy' });
  assert.strictEqual(JSON.parse(fs.readFileSync(path.join(root, c.folder, 'theme.json'), 'utf8')).by, 'me');
  await assert.rejects(themes.copy(path.join(odd, 'nothing'), root));
});

const help = fs.readFileSync(path.join(dir, 'how-to-make-a-theme.txt'), 'utf8');
test('the help file: written once, brought up to date, and left alone if the user changed it', async (t) => {
  const root = make(t, {}), file = path.join(root, themes.HELP), now = () => fs.readFileSync(file, 'utf8').replace(/\r\n/g, '\n');
  assert.strictEqual(await themes.writeHelp(root, help, false), false);
  assert.ok(!fs.existsSync(file));
  assert.strictEqual(await themes.writeHelp(root, help, true), true);
  assert.strictEqual(now(), help);
  assert.strictEqual(await themes.writeHelp(root, help, true), false, 'nothing to do');
  assert.strictEqual(await themes.writeHelp(root, 'newer', false), true);
  assert.strictEqual(now(), 'newer');
  fs.writeFileSync(file, help + 'my notes');
  assert.strictEqual(await themes.writeHelp(root, help, true), false);
  assert.strictEqual(now(), help + 'my notes');
});

test('a folder that cannot be written to: its themes work, and nothing is put in it', async (t) => {
  const root = make(t, { mine: { 'theme.json': '{"name":"Mine","base":"dark"}', 'theme.css': '' } });
  const win = process.platform === 'win32', lock = (on) => (win ? execFileSync('icacls', [root, ...(on ? ['/deny', '*S-1-1-0:(WD,AD)'] : ['/remove:d', '*S-1-1-0'])], { stdio: 'ignore' }) : fs.chmodSync(root, on ? 0o555 : 0o755));
  lock(true);
  try {
    // root, and the account on GitHub's Windows machines, can write to a locked folder
    try { fs.writeFileSync(path.join(root, 'probe'), ''); fs.rmSync(path.join(root, 'probe')); return t.skip('this account can write anywhere'); } catch { /* as it should be */ }
    const r = await themes.custom(root, { check: true, create: true, help });
    assert.deepStrictEqual([r.themes.map((x) => x.name), r.why, r.writable, r.helped], [['Mine'], '', false, false]);
    await assert.rejects(themes.copy(path.join(dir, 'forest'), root), /EPERM|EACCES/);
  } finally { lock(false); }
  assert.deepStrictEqual(fs.readdirSync(root), ['mine']);
});

test('a folder that never answers is given up on after 5 seconds', async (t) => {
  t.mock.timers.enable({ apis: ['setTimeout'] });
  for (const f of ['readdir', 'realpath']) t.mock.method(fs.promises, f, () => new Promise(() => {}));
  const all = Promise.all([themes.custom('Z:/away', { check: true, create: true, help }), themes.serve('Z:/away', 'rigorous-theme://custom/1/a/theme.css')]);
  t.mock.timers.tick(5000);
  const [r, file] = await all;
  assert.match(r.why, /cannot be read: the folder does not answer/);
  assert.strictEqual(file, null);
});

test('the help file is known, and every name in it still exists', () => {
  assert.ok(themes.HELP_SEEN.at(-1) === themes.hash(help), 'the help text changed: in App/electron/themes.js, put ' + themes.hash(help) + ' at the end of HELP_SEEN (or in place of the last one if that was never released)');
  assert.match(help, /^[\n\x20-\x7e]*$/, 'plain letters only, so that any editor shows it properly');
  const styles = fs.readFileSync(path.join(dir, '../styles.css'), 'utf8') + fs.readFileSync(path.join(dir, 'base.css'), 'utf8');
  const page = fs.readFileSync(path.join(dir, '../index.html'), 'utf8') + fs.readFileSync(path.join(dir, '../app.js'), 'utf8');
  const vars = new Set(help.match(/--[a-z]\w*/g)), classes = new Set([...help.matchAll(/(?<![\w"])\.([a-z]\w*)(?=[\s,){.])/g)].map((m) => m[1]).filter((c) => !/^(webp|png|jpg|svg|woff2?|ttf|otf)$/.test(c)));
  assert.ok(vars.size > 15 && classes.size > 8, [...vars, ...classes].join());
  for (const v of vars) assert.ok(styles.includes('var(' + v + ')') || styles.includes('var(' + v + ','), v);
  for (const c of classes) { assert.match(styles, new RegExp('\\.' + c + '(?![\\w-])'), c); assert.match(page, new RegExp('\\b' + c + '\\b'), c); }
  for (const s of ['.node .hd', '.node.sel', 'svg.wires path.audio', 'svg.wires path.midi']) assert.ok(styles.includes(s), s);
});

const bad = [], built = themes.list(dir, (id, why) => bad.push(id + ': ' + why));
test('every built-in theme can be used', () => {
  assert.deepStrictEqual(bad, []);
  assert.ok(built.length);
});

for (const t of built) test('built-in theme: ' + t.name, () => {
  const folder = path.join(dir, t.id), css = fs.readFileSync(path.join(folder, 'theme.css'), 'utf8').replace(/url\("data:image[^"]*"\)/g, 'none');
  const used = [...css.matchAll(/url\(\s*['"]?([^'")]+)/g)].map((m) => m[1]);
  for (const f of used) assert.ok(/^[\w-]+\.\w+$/.test(f) && fs.existsSync(path.join(folder, f)), f + ' is not a file in the theme\'s folder');
  assert.ok(!/@import|https?:/.test(css), 'it must not load anything from elsewhere');
  assert.ok(!/data-skin\s*[~|^$*]?=|data-theme/.test(css), 'it must not name itself, so that a copy works');
  // rules start with :root[data-skin], so nothing in a theme can touch Dark and Light
  for (const m of css.replace(/\/\*[^]*?\*\//g, '').matchAll(/(?:^|\})\s*([^{}@]+)\{/g)) assert.ok(m[1].trim().startsWith(':root[data-skin]'), m[1]);
  const sources = fs.readFileSync(path.join(dir, 'SOURCES.md'), 'utf8').match(/`[^`]+`/g).map((s) => new RegExp('^' + s.slice(1, -1).replace(/\./g, '\\.').replace('*', '.*') + '$'));
  const extra = fs.readdirSync(folder).filter((f) => !['theme.css', 'theme.json'].includes(f));
  for (const f of extra) {
    if (/-(OFL|LICENSE)\.txt$/.test(f)) continue;
    assert.ok(used.includes(f), f + ' is not used');
    assert.ok(sources.some((r) => r.test(t.id + '/' + f)), f + ' is not in SOURCES.md');
  }
  const licences = extra.filter((f) => f.endsWith('.txt')).map((f) => f.replace(/(OFL|LICENSE)\.txt$/, ''));
  for (const f of extra.filter((x) => /\.(woff2?|ttf|otf)$/.test(x))) assert.ok(licences.some((l) => f.startsWith(l)), 'the licence of ' + f + ' is missing');
});
