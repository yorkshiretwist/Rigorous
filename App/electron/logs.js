// The engine log: engine.log holds this run of Rigorous, and the logs of earlier runs are kept for some days in a folder next to it,
// so what happened at a gig can still be read after Rigorous has been started again.
const fs = require('node:fs');
const path = require('node:path');

const DEFAULT_DAYS = 14;
const DAY = 24 * 60 * 60 * 1000;
const ARCHIVE = /^engine-\d{4}-\d{2}-\d{2}_\d{2}-\d{2}-\d{2}(-\d+)?\.log$/;  // nothing else in the folder is ever deleted
const two = (n) => String(n).padStart(2, '0');

function stamp(d) {
  return d.getFullYear() + '-' + two(d.getMonth() + 1) + '-' + two(d.getDate()) + ' ' + two(d.getHours()) + ':' + two(d.getMinutes()) + ':' + two(d.getSeconds());
}

// How many days to keep (the "logDays" preference); anything that is not a sensible number means the default. 0 keeps none.
function daysToKeep(v) { return typeof v === 'number' && v >= 0 && Number.isFinite(v) ? v : DEFAULT_DAYS; }

// Moves the last run's log into logs/, named after the time it was last written to, and deletes archived logs older than `days`.
// A log that cannot be moved or deleted (a file in use, a full disk) must never stop Rigorous from starting.
function archive(dir, days, now = Date.now()) {
  const keep = daysToKeep(days), file = path.join(dir, 'engine.log'), folder = path.join(dir, 'logs');
  try {
    const st = fs.statSync(file);
    if (keep > 0 && st.size > 0) {
      fs.mkdirSync(folder, { recursive: true });
      const base = 'engine-' + stamp(st.mtime).replace(' ', '_').replace(/:/g, '-');
      let to = path.join(folder, base + '.log');
      for (let i = 2; fs.existsSync(to); i++) to = path.join(folder, base + '-' + i + '.log');
      fs.renameSync(file, to);
    }
  } catch { /* there is no log yet, or it cannot be moved */ }
  let names = [];
  try { names = fs.readdirSync(folder); } catch { /* nothing archived yet */ }
  for (const n of names) {
    if (!ARCHIVE.test(n)) continue;
    const f = path.join(folder, n);
    try { if (now - fs.statSync(f).mtimeMs > keep * DAY) fs.rmSync(f); } catch { /* try again next time */ }
  }
}

// Wraps a stream so that every line gets the date and time in front: that is what lets a glitch be matched with the system's own logs.
// Text arrives in pieces; `source` keeps the unfinished lines of different writers apart.
function lineWriter(out, clock = () => new Date()) {
  const rest = new Map();
  const line = (s) => { const d = clock(); out.write(stamp(d) + '.' + String(d.getMilliseconds()).padStart(3, '0') + ' ' + s + '\n'); };
  return {
    write(data, source = '') {
      const parts = ((rest.get(source) || '') + data).split(/\r?\n/);
      rest.set(source, parts.pop());
      for (const p of parts) if (p) line(p);
    },
    flush() { for (const [k, s] of rest) { if (s) line(s); rest.set(k, ''); } },
  };
}

module.exports = { archive, daysToKeep, lineWriter, stamp, DEFAULT_DAYS };
