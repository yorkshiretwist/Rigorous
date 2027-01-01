// The creative themes: one folder each, holding theme.json {name, base}, theme.css, and the pictures and fonts it uses.
// The built-in ones are in UI/themes. Custom ones are in a folder the user chose, and reach the page through rigorous-theme:// (see serve).
const crypto = require('node:crypto');
const fs = require('node:fs');
const fsp = require('node:fs/promises');
const path = require('node:path');
const { limited, canWrite } = require('./tagfile.js');

const ID = /^[a-z0-9]+(-[a-z0-9]+)*$/;  // the folder's name; it becomes part of an address

// What theme.json says, checked. Throws, saying what is wrong, if it cannot be used.
function read(folder) {
  const t = parse(fs.readFileSync(path.join(folder, 'theme.json'), 'utf8'));
  if (!fs.existsSync(path.join(folder, 'theme.css'))) throw new Error('there is no theme.css');
  return { name: t.name.trim(), base: t.base };
}

function parse(text) {
  let t;
  try { t = JSON.parse(text.replace(/^\uFEFF/, '')); } catch (e) { throw new Error('theme.json has a mistake in it: ' + e.message); }
  if (!t || typeof t.name !== 'string' || !t.name.trim()) throw new Error('theme.json has no name');
  if (t.base !== 'dark' && t.base !== 'light') throw new Error('base in theme.json must be "dark" or "light"');
  return t;
}

// [{id, name, base}], by name. A folder that cannot be used is left out, and passed to `bad` with the reason.
function list(dir, bad = () => {}) {
  let folders = [];
  try { folders = fs.readdirSync(dir, { withFileTypes: true }).filter((d) => d.isDirectory()).map((d) => d.name); } catch (e) { bad(dir, e.message); }
  const out = [];
  for (const id of folders) {
    try {
      if (!ID.test(id)) throw new Error('the folder name can only have small letters, digits and hyphens');
      out.push({ id, ...read(path.join(dir, id)) });
    } catch (e) { bad(id, e.message); }
  }
  return out.sort((a, b) => a.name.localeCompare(b.name));
}

// The colour to give a window before its page has drawn, so it does not flash dark (or light) first.
const windowColour = (settings) => (/^#[0-9a-f]{6}$/i.test(settings.windowBg) ? settings.windowBg : '#101216');

// ---------- the user's own themes ----------
// All of this is asynchronous and has a time limit, because the folder can be on a network drive that is switched off.
const LIMIT_MS = 5000;
const HELP = 'How to make a theme.txt';
// Every version of the help file that has been released, so that one the user has changed is never replaced. When the text changes
// after a release, add the new one at the end (the unit test says what it is).
const HELP_SEEN = ['57deac79482110c464f1e4b1072e77b0453361d9ec8a33c09b52505153e1ee45'];
const hash = (text) => crypto.createHash('sha256').update(text.replace(/\r\n/g, '\n')).digest('hex');

// {themes: [{folder, name, base}], bad: [{folder, why}], why}. why is set if the folder itself cannot be read.
async function listCustom(dir) {
  const themes = [], bad = [];
  let folders;
  try { folders = (await limited(fsp.readdir(dir, { withFileTypes: true }), LIMIT_MS)).filter((d) => d.isDirectory() && !d.name.startsWith('.')); } catch (e) {
    return { themes, bad, why: e.code === 'ENOENT' || e.code === 'ENOTDIR' ? 'The folder for your themes is not there.' : 'The folder for your themes cannot be read: ' + e.message + '.' };
  }
  const one = async (folder) => {
    try {
      const [json, css] = await Promise.all(['theme.json', 'theme.css'].map((f) => fsp.stat(path.join(dir, folder, f)).then((s) => s.isFile(), () => false)));
      if (!json && !css) return;  // some other folder
      if (!json) throw new Error('there is no theme.json');
      if (!css) throw new Error('there is no theme.css');
      const t = parse(await fsp.readFile(path.join(dir, folder, 'theme.json'), 'utf8'));
      themes.push({ folder, name: t.name.trim(), base: t.base });
    } catch (e) { bad.push({ folder, why: e.message }); }
  };
  try { await limited(Promise.all(folders.map((d) => one(d.name))), LIMIT_MS); } catch (e) { return { themes: [], bad: [], why: 'The folder for your themes cannot be read: ' + e.message + '.' }; }
  themes.sort((a, b) => a.name.localeCompare(b.name));
  bad.sort((a, b) => a.folder.localeCompare(b.folder));
  return { themes, bad, why: '' };
}

const TYPES = { css: 'text/css', webp: 'image/webp', png: 'image/png', jpg: 'image/jpeg', jpeg: 'image/jpeg', svg: 'image/svg+xml', woff2: 'font/woff2', woff: 'font/woff', ttf: 'font/ttf', otf: 'font/otf' };
const typeOf = (file) => TYPES[path.extname(file).slice(1).toLowerCase()];

// Answers rigorous-theme://custom/<number>/<theme's folder>/<file>. The number only makes the address new, so that Reload shows an edit.
// Gives {type, data}, or null for anything that is not a stylesheet, picture or font inside the folder, also through a link.
async function serve(dir, address) {
  try {
    const u = new URL(address), parts = u.pathname.split('/').slice(2).map(decodeURIComponent);
    if (!dir || u.host !== 'custom' || parts.length < 2 || parts.some((p) => !p || p.startsWith('.') || /[\\/:\0]/.test(p))) return null;
    return await limited((async () => {
      const root = await fsp.realpath(dir), file = await fsp.realpath(path.join(root, ...parts)), type = typeOf(file);
      if (!type || !typeOf(parts[parts.length - 1]) || !file.startsWith(root.endsWith(path.sep) ? root : root + path.sep) || !(await fsp.stat(file)).isFile()) return null;
      return { type, data: await fsp.readFile(file) };
    })(), LIMIT_MS);
  } catch { return null; }
}

// Copies a theme's folder into dir as "<name> copy", "<name> copy 2"... Gives {folder, name}.
async function copy(from, dir) {
  const t = parse(await fsp.readFile(path.join(from, 'theme.json'), 'utf8'));
  const base = t.name.trim().replace(/ copy( \d+)?$/, '') + ' copy';
  const there = new Set([...await fsp.readdir(dir), ...(await listCustom(dir)).themes.map((x) => x.name)].map((x) => x.toLowerCase()));
  let name, folder;
  for (let n = 1; ; n++) {
    name = base + (n > 1 ? ' ' + n : '');
    // without what a file name cannot have
    folder = name.replace(/[<>:"/\\|?*\x00-\x1f]/g, '').replace(/^[. ]+/, '').slice(-100).trim();
    if (!there.has(name.toLowerCase()) && !there.has(folder.toLowerCase())) break;
  }
  const to = path.join(dir, folder);
  await fsp.mkdir(to);
  try {
    // read and written one by one: the built-in themes are inside the app's archive, which cannot be copied from directly
    const walk = async (a, b) => {
      for (const d of await fsp.readdir(a, { withFileTypes: true })) {
        if (d.name.startsWith('.')) continue;
        if (d.isDirectory()) { await fsp.mkdir(path.join(b, d.name)); await walk(path.join(a, d.name), path.join(b, d.name)); }
        else if (d.isFile()) await fsp.writeFile(path.join(b, d.name), await fsp.readFile(path.join(a, d.name)));
      }
    };
    await walk(from, to);
    await fsp.writeFile(path.join(to, 'theme.json'), JSON.stringify({ ...t, name }, null, 2) + '\n');
  } catch (e) { await fsp.rm(to, { recursive: true, force: true }).catch(() => {}); throw e; }
  return { folder, name };
}

// Puts the help file in the folder if `create` is set, and brings one from an older Rigorous up to date. One the user has changed is left alone.
async function writeHelp(dir, text, create, seen = HELP_SEEN) {
  const file = path.join(dir, HELP);
  let old = null;
  try { old = await fsp.readFile(file, 'utf8'); } catch (e) { if (e.code !== 'ENOENT') return false; }
  if (old === null ? !create : hash(old) === hash(text) || !seen.includes(hash(old))) return false;
  try { await fsp.writeFile(file, process.platform === 'win32' ? text.replace(/\r?\n/g, '\r\n') : text); return true; } catch { return false; }
}

// What the page needs to know about the folder. With `check`, also whether it can be written to, and the help file is seen to.
async function custom(dir, { check = false, create = false, help = '' } = {}) {
  const r = { dir, themes: [], bad: [], why: '', writable: true, helped: false };
  if (!dir) return r;
  Object.assign(r, await listCustom(dir));
  if (check && !r.why) {
    r.writable = await limited(canWrite(dir), LIMIT_MS).catch(() => false);
    if (r.writable) r.helped = await limited(writeHelp(dir, help, create), LIMIT_MS).catch(() => false);
  }
  return r;
}

module.exports = { list, read, windowColour, custom, listCustom, serve, copy, writeHelp, hash, HELP, HELP_SEEN };
