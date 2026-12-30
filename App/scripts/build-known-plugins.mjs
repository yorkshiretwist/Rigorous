// Makes UI/known-plugins.js, the list of well-known effect plugins and their tags, from the MIT-licensed renoise-fx-vst-selector.
// Run by hand when the list or the tag names change; the result is committed, so building Rigorous downloads nothing.
// node App/scripts/build-known-plugins.mjs [a local copy of tag_plugins.lua]
import { createHash } from 'node:crypto';
import { readFileSync, writeFileSync } from 'node:fs';
import { createRequire } from 'node:module';

const { STANDARD } = createRequire(import.meta.url)('../../UI/tags.js');
const REPO = 'glitch191/renoise-fx-vst-selector';
const COMMIT = '60cc8d95914a6cab9edb51ac9d23ebd2dbd9a6ee';
const SHA256 = '770d1515420b82dd77b42fd36c06d751cfa90245eb394cc577b813c29d2332f5';

// Their detailed tags -> our standard ones. General tags (Dynamics for a compressor) are added by UI/tags.js.
// null: we have no fitting tag, and a wrong one is worse than none.
const MAP = {
  EQ: ['parametric eq', 'dynamic eq', 'graphic eq', 'linear phase eq', 'passive eq', 'console eq', 'vintage eq', 'tilt eq', 'matching eq',
    'resonance suppressor', 'air eq', 'low end tool'],
  'EQ, Mastering': ['mastering eq'],
  Compressor: ['fet compressor', 'opto compressor', 'vca compressor', 'vari-mu compressor', 'diode compressor', 'bus compressor',
    'multiband compressor', 'parallel compressor', 'spectral compressor', 'clean compressor', 'character compressor', 'vintage compressor', 'leveler'],
  Dynamics: ['ducker', 'transient shaper'],
  'Dynamics, Vocal': ['de-esser'],
  Limiter: ['limiter', 'multiband limiter', 'clipper'],
  Gate: ['gate', 'expander'],
  Distortion: ['tube saturation', 'tape saturation', 'console saturation', 'saturation', 'preamp', 'distortion', 'overdrive', 'fuzz',
    'multiband distortion', 'waveshaper', 'exciter', 'bass enhancer', 'bitcrusher', 'tape machine', 'cassette', 'vinyl', 'lo-fi', 'vintage sampler'],
  Amp: ['amp sim', 'cabinet sim'],
  Guitar: ['guitar pedal', 'guitar processor'],
  Spatial: ['stereo widener', 'panner', 'mid/side tool', 'stereo tool', 'spatial audio'],
  'Modulation, Spatial': ['auto-pan'],
  Filter: ['filter', 'synth filter', 'envelope filter', 'creative filter', 'resonator'],
  'Channel strip': ['channel strip', 'console emulation', 'bass processor'],
  'Channel strip, Vocal': ['vocal chain'],
  Drums: ['drum processor'],
  Mastering: ['mix bus processor', 'mastering suite'],
  Chorus: ['chorus', 'ensemble', 'doubler'],
  Modulation: ['flanger', 'phaser', 'tremolo', 'vibrato', 'rotary speaker', 'ring modulator', 'frequency shifter', 'volume shaper', 'modulation', 'wow and flutter'],
  Delay: ['tape delay', 'analog delay', 'digital delay', 'multi-tap delay', 'granular delay', 'dub delay', 'creative delay', 'delay'],
  Reverb: ['algorithmic reverb', 'convolution reverb', 'plate reverb', 'spring reverb', 'hall reverb', 'room reverb', 'chamber reverb',
    'shimmer reverb', 'ambient reverb', 'vintage digital reverb', 'creative reverb'],
  Restoration: ['de-reverb', 'noise reduction', 'de-clicker', 'audio repair', 'de-breath'],
  'Restoration, Vocal': ['voice isolation'],
  Pitch: ['pitch correction', 'pitch shifter', 'harmonizer'],
  'Pitch, Vocal': ['voice changer'],
  Vocal: ['vocoder'],
  'Utility, Vocal': ['vocal alignment'],
  'Multi-effect': ['sequenced multi-fx', 'modular effects', 'multi-fx', 'transition effect'],
  Analyzer: ['spectrum analyzer', 'loudness meter', 'vu meter', 'oscilloscope', 'stereo meter', 'metering suite', 'reference tool', 'mix checker', 'tuner'],
  Utility: ['gain', 'phase rotator', 'phase alignment', 'room correction', 'headphone monitoring', 'monitor control', 'plugin host', 'routing tool', 'dither',
    'mic modeling', 'test tool', 'noise generator'],
  null: ['granular', 'glitch', 'stutter', 'half-time', 'tape stop', 'spectral effect', 'speaker simulation'],
};
const ours = new Map();
for (const [to, from] of Object.entries(MAP)) {
  if (to !== 'null') for (const t of to.split(', ')) if (!STANDARD.includes(t)) throw new Error('not a standard tag: ' + t);
  for (const f of from) ours.set(f, to === 'null' ? null : to);
}

const file = process.argv[2];
let bytes;
if (file) bytes = readFileSync(file);
else {
  const r = await fetch(`https://raw.githubusercontent.com/${REPO}/${COMMIT}/tool/data/tag_plugins.lua`);
  if (!r.ok) throw new Error('download failed: ' + r.status);
  bytes = Buffer.from(await r.arrayBuffer());
}
const sum = createHash('sha256').update(bytes).digest('hex');
if (sum !== SHA256) throw new Error('tag_plugins.lua is not the expected version: ' + sum);

const lua = bytes.toString('utf8').replace(/\r\n/g, '\n');
const body = lua.slice(lua.indexOf(']=]'));  // after the opening comment, which has an example in it
const vendors = [];
let kept = 0, left = 0;
for (const [, vendor, list, strict] of body.matchAll(/^v\("([^"]+)", \[\[\n([\s\S]*?)^\]\](, true)?\)/gm)) {
  const byTags = {};
  for (const line of list.split('\n').filter((l) => l.trim())) {
    const m = line.match(/^\s*([^:]+):\s*(.+)$/);
    if (!m || !ours.has(m[1])) throw new Error(`cannot read a line of ${vendor}: ${line}`);
    const names = m[2].split(';').map((n) => n.trim()).filter(Boolean), tags = ours.get(m[1]);
    if (!tags) { left += names.length; continue; }
    kept += names.length;
    (byTags[tags] ||= []).push(...names);
  }
  if (Object.keys(byTags).length) vendors.push({ vendor, ...(strict ? { strict: true } : {}), tags: byTags });
}
if (vendors.length < 150 || kept < 3000) throw new Error(`only ${kept} plugins from ${vendors.length} developers: has the layout changed?`);

const lines = vendors.map((v) => `  { vendor: ${JSON.stringify(v.vendor)},${v.strict ? ' strict: true,' : ''} tags: {\n`
  + Object.entries(v.tags).map(([t, n]) => `    ${JSON.stringify(t)}: ${JSON.stringify(n.join('; '))},\n`).join('') + '  } },');
writeFileSync(new URL('../../UI/known-plugins.js', import.meta.url), `// Well-known effect plugins and their tags. Made by App/scripts/build-known-plugins.mjs: do not edit by hand.
// ${kept} names from ${vendors.length} developers. strict: ordinary names, which only count when the developer matches too.
//
// The names and their classification come from https://github.com/${REPO}
// (commit ${COMMIT}), changed to use Rigorous's tags, under this licence:
//
// MIT License
//
// Copyright (c) 2026 glitch191
//
// Permission is hereby granted, free of charge, to any person obtaining a copy
// of this software and associated documentation files (the "Software"), to deal
// in the Software without restriction, including without limitation the rights
// to use, copy, modify, merge, publish, distribute, sublicense, and/or sell
// copies of the Software, and to permit persons to whom the Software is
// furnished to do so, subject to the following conditions:
//
// The above copyright notice and this permission notice shall be included in all
// copies or substantial portions of the Software.
//
// THE SOFTWARE IS PROVIDED "AS IS", WITHOUT WARRANTY OF ANY KIND, EXPRESS OR
// IMPLIED, INCLUDING BUT NOT LIMITED TO THE WARRANTIES OF MERCHANTABILITY,
// FITNESS FOR A PARTICULAR PURPOSE AND NONINFRINGEMENT. IN NO EVENT SHALL THE
// AUTHORS OR COPYRIGHT HOLDERS BE LIABLE FOR ANY CLAIM, DAMAGES OR OTHER
// LIABILITY, WHETHER IN AN ACTION OF CONTRACT, TORT OR OTHERWISE, ARISING FROM,
// OUT OF OR IN CONNECTION WITH THE SOFTWARE OR THE USE OR OTHER DEALINGS IN THE
// SOFTWARE.
//
// Plugin and developer names belong to their owners.
(function (list) {
  if (typeof module === 'object' && module.exports) module.exports = list; else window.KNOWN_PLUGINS = list;
})([
${lines.join('\n')}
]);
`);
console.log(`UI/known-plugins.js: ${kept} names from ${vendors.length} developers; ${left} names left out (no fitting tag)`);
