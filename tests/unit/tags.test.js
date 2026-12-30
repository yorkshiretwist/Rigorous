// The rules that turn what is known about a plugin into tags (UI/tags.js), and the list of known plugins they use.
const test = require('node:test');
const assert = require('node:assert');
const T = require('../../UI/tags.js');
const KNOWN = require('../../UI/known-plugins.js');

const fx = (name, vendor = '', cats = [], more = {}) => ({ format: 'vst3', uid: 'X', name, vendor, kind: 'Effect', cats, ...more });
const inst = (name, vendor = '', cats = ['Instrument']) => fx(name, vendor, cats, { kind: 'Instrument' });
const tags = (p, entry) => T.tagsFor(p, entry);

test('categories from all three formats become the same tags', () => {
  assert.deepStrictEqual(tags(fx('Zzz', '', ['Fx', 'Reverb'])), ['Reverb']);
  assert.deepStrictEqual(tags(fx('Zzz', '', ['audio-effect', 'reverb', 'stereo'])), ['Reverb']);
  assert.deepStrictEqual(tags(fx('Zzz', '', ['ReverbPlugin'])), ['Reverb']);
  assert.deepStrictEqual(tags(fx('Zzz', '', ['Fx', 'Pitch Shift'])), ['Pitch']);
  assert.deepStrictEqual(tags(fx('Zzz', '', ['pitch-shifter'])), ['Pitch']);
  assert.deepStrictEqual(tags(fx('Zzz', '', ['multi-effects'])), ['Multi-effect']);
});

test('categories that say nothing about the use give no tag', () => {
  assert.deepStrictEqual(tags(fx('Zzz', '', ['Fx', 'Stereo', 'Surround', 'OnlyRT', 'something new'])), []);
  assert.deepStrictEqual(tags(fx('Zzz', '', undefined)), [], 'a plugin from an old scan has no cats');
});

test('an LV2 amplifier is a volume control, not a guitar amp', () => {
  assert.deepStrictEqual(tags(fx('Zzz', '', ['AmplifierPlugin'])), ['Utility']);
});

test('a specific tag brings its general one', () => {
  assert.deepStrictEqual(tags(fx('Zzz', '', ['compressor'])), ['Compressor', 'Dynamics']);
  assert.deepStrictEqual(tags(fx('Zzz', '', ['chorus'])), ['Chorus', 'Modulation']);
});

test('every instrument is tagged Instrument, with its narrower tags', () => {
  assert.deepStrictEqual(tags(inst('Zzz')), ['Instrument']);
  assert.deepStrictEqual(tags(inst('Zzz', '', [])), ['Instrument']);
  assert.deepStrictEqual(tags(inst('Zzz', '', ['Instrument', 'Synth'])), ['Instrument', 'Synth']);
  assert.deepStrictEqual(tags(inst('Zzz', '', ['instrument', 'synthesizer', 'stereo'])), ['Instrument', 'Synth']);
  assert.deepStrictEqual(tags(inst('Upright Piano')), ['Instrument', 'Piano']);
  assert.deepStrictEqual(tags(inst('Delay Synth')), ['Instrument', 'Synth'], 'effect words mean nothing in the name of an instrument');
});

test('known plugins are found by name and developer', () => {
  assert.deepStrictEqual(tags(fx('Pro-Q', 'FabFilter')), ['EQ']);
  assert.deepStrictEqual(tags(fx('FabFilter Pro-Q 3', 'FabFilter', ['Fx'])), ['EQ'], 'developer in front, newer version');
  assert.deepStrictEqual(T.fromKnown(fx('Zed Pro-Q 3', 'FabFilter')), ['EQ'], 'product line in front');
  assert.deepStrictEqual(T.fromKnown(fx('Zed Guitar Rig', 'Somebody Else')), [], 'but only with the right developer');
  assert.deepStrictEqual(tags(fx('TONEX', 'IK Multimedia')), ['Amp']);
  assert.ok(tags(fx('C4 Stereo', 'Waves Audio Ltd.')).includes('Compressor'), 'Waves is Waves Audio Ltd.');
});

test('an ordinary name is only trusted with the right developer', () => {
  assert.deepStrictEqual(T.fromKnown(fx('Spark', 'Somebody Else')), []);
  assert.deepStrictEqual(T.fromKnown(fx('Spark')), []);
  assert.deepStrictEqual(T.fromKnown(fx('Cream', 'Somebody Else')), []);
  assert.deepStrictEqual(T.fromKnown(fx('Guitar Rig 7', '')), ['Amp'], 'several words are enough');
});

test('the list of known effects is not used for instruments', () => {
  assert.deepStrictEqual(tags(inst('MSoundFactory', 'MeldaProduction')), ['Instrument']);
});

test('a word in the name is used when nothing else gave a tag', () => {
  assert.deepStrictEqual(tags(fx('Zed Delay')), ['Delay']);
  assert.deepStrictEqual(tags(fx('UFX-DELAY')), ['Delay']);
  assert.deepStrictEqual(tags(fx('NeuralAmpModeler')), ['Amp']);
  assert.deepStrictEqual(tags(fx('Zed Delay', '', ['Fx', 'Filter'])), ['Filter']);
});

test('a word in the name makes a general category more precise', () => {
  assert.deepStrictEqual(tags(fx('Zed Tube Compressor', '', ['Fx', 'Dynamics'])), ['Compressor', 'Dynamics']);
  assert.deepStrictEqual(tags(fx('ZedGate', '', ['Fx', 'Dynamics - Multiband'])), ['Dynamics', 'Gate']);
  assert.deepStrictEqual(tags(fx('Zed Tube Amp', '', ['Fx', 'Guitar'])), ['Amp', 'Guitar']);
  assert.deepStrictEqual(tags(fx('Zed Tube Amp', '', ['Fx', 'Distortion'])), ['Distortion'], 'a tube amp for mixing is not a guitar amp');
});

test('words in names are not mistaken for others', () => {
  assert.deepStrictEqual(tags(fx('Zed Reverb Remover')), ['Restoration']);
  assert.deepStrictEqual(tags(fx('Zed DeNoise')), ['Restoration']);
  assert.deepStrictEqual(tags(fx('Zed PreAmp')), ['Distortion']);
  assert.deepStrictEqual(tags(fx('Example Champion Sequence')), []);
});

test('what the user did wins', () => {
  const p = fx('Zzz', '', ['compressor']);
  assert.deepStrictEqual(tags(p, { add: ['Live rig'] }), ['Compressor', 'Dynamics', 'Live rig']);
  assert.deepStrictEqual(tags(p, { remove: ['Dynamics'] }), ['Compressor']);
  assert.deepStrictEqual(tags(p, { remove: ['compressor'] }), [], 'Dynamics goes with the tag that brought it');
  assert.deepStrictEqual(tags(p, { imported: ['EQ', 'Mine'], remove: ['Mine'] }), ['Compressor', 'Dynamics', 'EQ']);
  assert.deepStrictEqual(tags(p, { add: ['COMPRESSOR', ' live  rig ', 'Live Rig'] }), ['Compressor', 'Dynamics', 'live rig'], 'capitals do not make a new tag');
});

test('removing a tag does not bring a guess from the name', () => {
  assert.deepStrictEqual(tags(fx('Zed Delay', '', ['Fx', 'Filter']), { remove: ['Filter'] }), []);
});

test('the entry of the tag file is found by ID, then by name and developer', () => {
  const byId = { name: 'Old name', vendor: 'V', ids: ['vst3|AA'] }, byName = { name: 'Space-Modulator', vendor: 'Valhalla DSP, LLC', ids: ['vst3|BB'] };
  const find = T.entryFinder([byId, byName, { name: 'Nobody', vendor: '', ids: [] }]);
  assert.strictEqual(find({ format: 'vst3', uid: 'AA', name: 'New name', vendor: 'V' }), byId);
  assert.strictEqual(find({ format: 'clap', uid: 'com.valhalla', name: 'space modulator', vendor: 'Valhalla DSP' }), byName);
  assert.strictEqual(find({ format: 'clap', uid: 'AA', name: 'x', vendor: 'V' }), null, 'the format is part of the ID');
  assert.strictEqual(find({ format: 'vst3', uid: 'CC', name: 'Space-Modulator', vendor: 'Other' }), null);
  assert.strictEqual(find({ format: 'vst3', uid: 'CC', name: 'Nobody', vendor: '' }), null, 'without a developer a name proves nothing');
  assert.strictEqual(T.entryFinder(undefined)({ format: 'vst3', uid: 'AA', name: 'x', vendor: '' }), null);
});

test('version numbers and channel words are left out of a name, model numbers are not', () => {
  assert.strictEqual(T.baseName('Chorus 4 (Stereo)'), 'Chorus');
  assert.strictEqual(T.baseName('Thing v2.1 x64'), 'Thing');
  assert.strictEqual(T.baseName('API 2500 Stereo'), 'API 2500');
  assert.strictEqual(T.baseName('1973'), '1973');
});

test('the known plugins list uses standard tags and finds every plugin in it', () => {
  let n = 0;
  for (const v of KNOWN) {
    for (const [key, names] of Object.entries(v.tags)) {
      for (const t of key.split(', ')) assert.ok(T.STANDARD.includes(t), t);
      for (const name of names.split('; ')) {
        const got = T.fromKnown(fx(name, v.vendor));
        for (const t of key.split(', ')) assert.ok(got.includes(t), `${v.vendor} ${name}: ${got}`);
        n++;
      }
    }
  }
  assert.ok(n > 3000, String(n));
});
