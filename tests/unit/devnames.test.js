// The part of the UI that renames MIDI devices in a loaded project (mapDevNames in UI/app.js): a project saved when the keyboard
// was called "Oxygen 25 2" must end up pointing at "Oxygen 25" everywhere: node ids, wires, MIDI learn sources, the device lists.
const test = require('node:test');
const assert = require('node:assert');
const fs = require('node:fs');
const path = require('node:path');

const src = fs.readFileSync(path.join(__dirname, '..', '..', 'UI', 'app.js'), 'utf8');
const a = src.indexOf('function mapDevNames'), b = src.indexOf('function resolveDevNames');
assert.ok(a > 0 && b > a, 'mapDevNames not found in UI/app.js');
const mapDevNames = new Function(src.slice(a, b) + '; return mapDevNames;')();

const project = () => ({
  engine: { midiInputs: ['Oxygen 25 2', 'Oxygen 25'], midiOutputs: ['Synth 1'] },
  nodes: [
    { id: 'midi:Oxygen 25 2', kind: 'midi-in', device: 'Oxygen 25 2', learn: { a: [{ dev: 'Oxygen 25 2', ch: 1 }, { dev: 'any' }] } },
    { id: 'midiout:Synth 1', kind: 'midi-out', device: 'Synth 1' },
    { id: 'p1', kind: 'plugin', title: 'midi: Oxygen 25 2', name: 'Oxygen 25 2' },
  ],
  connections: [{ a: 'midi:Oxygen 25 2', b: 'p1', pa: ['m0'], pb: ['m0'], learn: { x: [{ dev: 'Oxygen 25 2' }] } }],
});

test('every reference to the device is renamed', () => {
  const p = project();
  mapDevNames(p, (kind, n) => (n === 'Oxygen 25 2' ? 'Oxygen 25' : n));
  assert.deepStrictEqual(p.engine.midiInputs, ['Oxygen 25']);  // the two entries became one
  assert.strictEqual(p.nodes[0].id, 'midi:Oxygen 25');
  assert.strictEqual(p.nodes[0].device, 'Oxygen 25');
  assert.strictEqual(p.nodes[0].learn.a[0].dev, 'Oxygen 25');
  assert.strictEqual(p.nodes[0].learn.a[1].dev, 'any');
  assert.strictEqual(p.connections[0].a, 'midi:Oxygen 25');
  assert.strictEqual(p.connections[0].learn.x[0].dev, 'Oxygen 25');
});

test('plugin titles and names are left alone', () => {
  const p = project();
  mapDevNames(p, (kind, n) => (n === 'Oxygen 25 2' ? 'Oxygen 25' : n));
  assert.strictEqual(p.nodes[2].title, 'midi: Oxygen 25 2');
  assert.strictEqual(p.nodes[2].name, 'Oxygen 25 2');
});

test('inputs and outputs are told apart', () => {
  const seen = [];
  mapDevNames(project(), (kind, n) => { seen.push(kind + ':' + n); return n; });
  assert.ok(seen.includes('out:Synth 1'));
  assert.ok(seen.includes('in:Oxygen 25 2'));
  assert.ok(!seen.includes('in:Synth 1'));
});
