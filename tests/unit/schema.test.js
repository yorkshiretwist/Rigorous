const test = require('node:test');
const assert = require('node:assert');
const fs = require('node:fs');
const path = require('node:path');

const schema = JSON.parse(fs.readFileSync(path.join(__dirname, '..', '..', 'schemas', 'project.schema.json'), 'utf8'));

// A tiny structural check (the app itself does not need a schema library).
function missing(obj, req) { return (req || []).filter((k) => !(k in obj)); }

test('the schema is valid JSON with the expected top level', () => {
  assert.strictEqual(schema.title, 'Rigorous project');
  assert.deepStrictEqual(schema.required, ['format', 'version', 'nodes', 'connections']);
});

test('an example project has the required keys', () => {
  const p = {
    format: 'rigorous-project', version: 1, tempo: 120,
    nodes: [{ id: 'n1', kind: 'plugin', x: 10, y: 20, format: 'vst3', path: 'C:/x.vst3', uid: 'ABC' }, { id: 'aout', kind: 'audio-out', x: 500, y: 40 }],
    connections: [{ id: 1, a: 'n1', pa: ['o0', 'o1'], b: 'aout', pb: ['i0', 'i1'], type: 'audio', en: true }],
  };
  assert.deepStrictEqual(missing(p, schema.required), []);
  p.nodes.forEach((n) => assert.deepStrictEqual(missing(n, schema.properties.nodes.items.required), []));
  p.connections.forEach((c) => assert.deepStrictEqual(missing(c, schema.properties.connections.items.required), []));
});
