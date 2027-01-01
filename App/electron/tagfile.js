// The file that holds the user's plugin tags (plugin-tags.json): where it is, reading it, and saving it without losing a change made by
// another computer that shares the folder. What is inside is the page's business (UI/tags.js); here it is only text.
// Everything is asynchronous and has a time limit, because the folder can be on a network drive that is switched off.
const crypto = require('node:crypto');
const fs = require('node:fs/promises');
const path = require('node:path');

const NAME = 'plugin-tags.json';
const LIMIT_MS = 10000;
const wait = (ms) => new Promise((r) => setTimeout(r, ms));

function limited(work, ms = LIMIT_MS) {
  let t;
  return Promise.race([work, new Promise((_, no) => { t = setTimeout(() => no(new Error('the folder does not answer')), ms); })]).finally(() => clearTimeout(t));
}

// The folder the user sees Rigorous in. The Windows portable exe and the AppImage unpack themselves somewhere temporary, so they say
// in the environment where they really are; a macOS app is a folder itself. Run from source, there is no such folder.
function programDir({ packaged, platform, execPath, env, userData }) {
  if (!packaged) return userData;
  if (platform === 'win32') return env.PORTABLE_EXECUTABLE_DIR || path.win32.dirname(execPath);
  if (platform === 'darwin') { const m = execPath.match(/^(.*?)\/[^/]+\.app\//); return m ? m[1] || '/' : path.posix.dirname(execPath); }
  return path.posix.dirname(env.APPIMAGE || execPath);
}

const isDir = (d) => fs.stat(d).then((s) => s.isDirectory(), () => false);
const isFile = (f) => fs.stat(f).then((s) => s.isFile(), () => false);

// Really tries, because the permissions Windows reports are no guide.
async function canWrite(dir) {
  const probe = path.join(dir, '.rigorous-test-' + process.pid + '-' + Date.now());
  try { await fs.writeFile(probe, ''); } catch { return false; }
  await fs.rm(probe, { force: true }).catch(() => {});
  return true;
}

async function defaultDir(where) {
  const dir = programDir(where);
  // a tag file that is already there is used even if it can no longer be changed: a second one elsewhere would hide its tags
  if (dir === where.userData || await isFile(path.join(dir, NAME)) || await canWrite(dir)) return { dir, fallback: false };
  return { dir: where.userData, fallback: true };
}

const stampOf = (text) => crypto.createHash('sha256').update(text).digest('hex');

// {status, text, stamp}: status is "ok", "new" (no file yet), "missing" (no folder) or "error". stamp is '' when there is no file.
async function read(dir) {
  if (!await isDir(dir)) return { status: 'missing', stamp: '' };
  try {
    const text = await fs.readFile(path.join(dir, NAME), 'utf8');
    return { status: 'ok', text, stamp: stampOf(text) };
  } catch (e) { return e.code === 'ENOENT' ? { status: 'new', stamp: '' } : { status: 'error', error: e.message, stamp: '' }; }
}

// Writes beside the file and then takes its place, so a full disk or a crash never leaves half a file.
async function write(dir, text) {
  const file = path.join(dir, NAME), target = await fs.realpath(file).catch(() => file), temp = target + '.' + process.pid + '.tmp';
  try {
    await fs.writeFile(temp, text, 'utf8');
    for (let i = 0; ; i++) {
      try { await fs.rename(temp, target); break; } catch (e) {
        // a backup or sync program may be reading it just now
        if (i >= 5 || !['EPERM', 'EACCES', 'EBUSY'].includes(e.code)) throw e;
        await wait(100 * (i + 1));
      }
    }
  } catch (e) { await fs.rm(temp, { force: true }).catch(() => {}); throw e; }
}

const failed = (e) => ({ status: 'error', error: e.message, stamp: '' });
const place = (dir, folder, fallback) => ({ dir, file: path.join(dir, NAME), isDefault: !folder, fallback });

// folder: the one chosen in Preferences, or '' for the default. last: the tag file used last time.
async function load(where, { folder = '', last = '' } = {}) {
  const { dir, fallback } = folder ? { dir: folder, fallback: false } : await defaultDir(where);
  const at = place(dir, folder, fallback);
  let r = await limited(read(dir)).catch(failed);
  if (r.status === 'new' && last) {
    // A chosen folder that had a file and is now empty is most likely a drive that is not connected: starting again would split the tags.
    if (folder && last === at.file) r = { status: 'gone', stamp: '' };
    // Rigorous itself was moved, or updated in a new folder: bring the tags along.
    else if (!folder && last !== at.file) {
      const old = await limited(fs.readFile(last, 'utf8')).catch(() => null);
      if (old !== null) { await write(dir, old).catch(() => {}); r = await limited(read(dir)).catch(failed); }
    }
  }
  return { ...at, ...r };
}

// What is in a folder the user wants to use, and whether it can be used.
async function inspect(where, folder) {
  const { dir, fallback } = folder ? { dir: folder, fallback: false } : await defaultDir(where);
  const r = await limited(read(dir)).catch(failed);
  const writable = r.status !== 'missing' && await limited(canWrite(dir)).catch(() => false);
  return { ...place(dir, folder, fallback), ...r, writable };
}

// Saves only if the file is still the one with this stamp. If not, {conflict: true} and what is there now, so the change can be made again.
async function save(dir, stamp, text) {
  const now = await limited(read(dir)).catch(failed);
  if (now.status === 'missing' || now.status === 'error' || now.stamp !== stamp) return { conflict: true, ...now };
  try { await limited(write(dir, text)); } catch (e) { return { failed: true, error: e.message }; }
  return { stamp: stampOf(text) };
}

// ---- REAPER's plugin categories
// Where REAPER keeps its settings. A portable REAPER has them in its own folder, which only the user knows.
function reaperDirs({ platform, env, home }) {
  if (platform === 'win32') return env.APPDATA ? [path.win32.join(env.APPDATA, 'REAPER')] : [];
  if (platform === 'darwin') return [path.posix.join(home, 'Library/Application Support/REAPER')];
  return [...new Set([env.XDG_CONFIG_HOME, path.posix.join(home, '.config')].filter(Boolean).map((d) => path.posix.join(d, 'REAPER')))];
}

// {file, tags, vst, clap}: the text of reaper-fxtags.ini and of the lists that say which plugin each file holds. null if there is no such file.
async function readReaper(file) {
  const text = (f) => fs.readFile(f, 'utf8');
  try {
    const dir = path.dirname(file), tags = await text(file), names = await fs.readdir(dir);
    const all = (re) => Promise.all(names.filter((n) => re.test(n)).map((n) => text(path.join(dir, n)).catch(() => '')));
    return { file, tags, vst: await all(/^reaper-vstplugins.*\.ini$/i), clap: await all(/^reaper-clap.*\.ini$/i) };
  } catch (e) { if (e.code === 'ENOENT') return null; throw e; }
}
async function findReaper(where) {
  for (const d of reaperDirs(where)) { const r = await limited(readReaper(path.join(d, 'reaper-fxtags.ini'))); if (r) return r; }
  return null;
}

module.exports = { reaperDirs, readReaper, findReaper, NAME, programDir, defaultDir, load, inspect, save, limited, canWrite };
