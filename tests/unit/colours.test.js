// The colours the app draws with come from CSS variables (UI/styles.css), so that a theme can change them.
const test = require('node:test');
const assert = require('node:assert');
const fs = require('node:fs');
const path = require('node:path');
const read = (f) => fs.readFileSync(path.join(__dirname, '../../UI', f), 'utf8');
const js = read('app.js'), css = read('styles.css');

test('every drawing colour the app asks for is defined', () => {
  const used = [...new Set(js.match(/--draw-[a-z-]+[a-z]/g))];
  assert.ok(used.length >= 11, used.join());
  const root = css.slice(css.indexOf(':root{'), css.indexOf('}', css.indexOf(':root{')));
  for (const v of used) assert.ok(root.includes(v + ':'), v + ' is missing from :root in styles.css');
});

test('no colours are written in app.js, apart from the logo in the About window', () => {
  const found = js.split('\n').filter((l) => !l.includes("dialog('About Rigorous'"))
    .flatMap((l) => l.match(/(?<!&)#(?:[0-9a-f]{8}|[0-9a-f]{6}|[0-9a-f]{3,4})(?=['"; ])|\b(?:rgb|hsl)a?\(/gi) || []);
  assert.deepStrictEqual(found, []);
});
