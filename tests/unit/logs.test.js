const test = require('node:test');
const assert = require('node:assert');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { archive, daysToKeep, lineWriter } = require('../../App/electron/logs.js');

const DAY = 86400000;
const temp = () => fs.mkdtempSync(path.join(os.tmpdir(), 'rigorous-logs-'));
function put(file, text, ageDays = 0) {
  fs.mkdirSync(path.dirname(file), { recursive: true });
  fs.writeFileSync(file, text);
  const t = new Date(Date.now() - ageDays * DAY);
  fs.utimesSync(file, t, t);
}
const archived = (dir) => { try { return fs.readdirSync(path.join(dir, 'logs')).sort(); } catch { return []; } };

test('the last log is moved to the archive, named after when it was last written', () => {
  const dir = temp();
  put(path.join(dir, 'engine.log'), 'the gig');
  const t = new Date(2026, 11, 13, 20, 45, 17);
  fs.utimesSync(path.join(dir, 'engine.log'), t, t);
  archive(dir, 14, t.getTime() + DAY);
  assert.deepStrictEqual(archived(dir), ['engine-2026-12-13_20-45-17.log']);
  assert.strictEqual(fs.readFileSync(path.join(dir, 'logs', 'engine-2026-12-13_20-45-17.log'), 'utf8'), 'the gig');
  assert.ok(!fs.existsSync(path.join(dir, 'engine.log')));
});

test('two logs with the same time are both kept', () => {
  const dir = temp(), t = new Date(2026, 0, 2, 3, 4, 5);
  for (const s of ['one', 'two']) {
    put(path.join(dir, 'engine.log'), s);
    fs.utimesSync(path.join(dir, 'engine.log'), t, t);
    archive(dir, 14, t.getTime());
  }
  assert.strictEqual(archived(dir).length, 2);
});

test('only archived logs older than the setting are deleted, and other files never are', () => {
  const dir = temp(), logs = path.join(dir, 'logs');
  put(path.join(logs, 'engine-2020-01-01_00-00-00.log'), 'x', 8);
  put(path.join(logs, 'engine-2020-01-02_00-00-00.log'), 'x', 6);
  put(path.join(logs, 'my notes.txt'), 'x', 900);
  archive(dir, 7);
  assert.deepStrictEqual(archived(dir), ['engine-2020-01-02_00-00-00.log', 'my notes.txt']);
});

test('0 days keeps no old logs', () => {
  const dir = temp();
  put(path.join(dir, 'logs', 'engine-2020-01-01_00-00-00.log'), 'x', 1);
  put(path.join(dir, 'engine.log'), 'x');
  archive(dir, 0);
  assert.deepStrictEqual(archived(dir), []);
});

test('a first start, an empty log and a nonsense setting are fine', () => {
  const dir = temp();
  archive(dir, undefined);
  put(path.join(dir, 'engine.log'), '');
  archive(dir, 14);
  assert.deepStrictEqual(archived(dir), []);
  assert.deepStrictEqual([undefined, null, 'x', -1, NaN].map(daysToKeep), [14, 14, 14, 14, 14]);
});

test('every line gets a date and time, also when it arrives in pieces from two writers', () => {
  let text = '';
  const w = lineWriter({ write: (s) => { text += s; } }, () => new Date(2026, 11, 13, 18, 50, 5, 40));
  w.write('[engine] audio ', 'engine'); w.write('[main] hello\n'); w.write('started\r\n\nlast', 'engine'); w.flush();
  const at = '2026-12-13 18:50:05.040 ';
  assert.strictEqual(text, at + '[main] hello\n' + at + '[engine] audio started\n' + at + 'last\n');
});
