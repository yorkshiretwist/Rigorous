// The scan reports the categories a plugin gives itself, and reads plugins again when the saved results are from an older scanner.
// Uses the bundled test plugins and its own data folder, so your real plugin list is not touched. Needs no audio device.
// node tests/engine-cats.mjs [engine] [folder with RigorousTest.clap and, if built, RigorousMidiTestVst3.vst3]
import assert from 'node:assert/strict';
import { cpSync, existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { startEngine, defaultEngine } from './engine-client.mjs';

const exe = path.resolve(process.argv[2] || defaultEngine());
const from = process.argv[3] ? [process.argv[3]] : ['Engine/build/Release', 'Engine/build', 'Engine/build/VST3/Release', 'Engine/build/VST3'];
const find = (name) => from.map((d) => path.resolve(d, name)).find((p) => existsSync(p));

const tmp = mkdtempSync(path.join(os.tmpdir(), 'rigorous-cats-'));
const data = path.join(tmp, 'data'), plugins = path.join(tmp, 'plugins'), cacheFile = path.join(data, 'plugin-cache.json');
mkdirSync(data); mkdirSync(plugins);
const clap = find('RigorousTest.clap'), vst3 = find('RigorousMidiTestVst3.vst3');
assert.ok(clap, 'RigorousTest.clap is not built (target test-clap-plugin)');
cpSync(clap, path.join(plugins, 'RigorousTest.clap'));
if (vst3) cpSync(vst3, path.join(plugins, 'RigorousMidiTestVst3.vst3'), { recursive: true });
else console.log('RigorousMidiTestVst3.vst3 is not built: VST3 is skipped');
writeFileSync(path.join(plugins, 'Broken.clap'), 'not a plugin');

const e = startEngine(exe, { env: { RIGOROUS_DATA_DIR: data }, log: () => {} });
const scan = async (force = false) => {
  const done = e.waitEvent('scan.done', 60000);
  await e.call('scan.start', { paths: [plugins], force });
  return done;
};
const readCache = () => JSON.parse(readFileSync(cacheFile, 'utf8'));
const entry = (cache, name) => cache[Object.keys(cache).find((k) => path.basename(k) === name)];
const byFormat = (r, f) => r.plugins.find((p) => p.format === f);
// Changes the saved results and starts the scan again. The engine reads the file when it starts, so this needs a new engine.
const withCache = async (change) => {
  const cache = readCache();
  change(cache);
  writeFileSync(cacheFile, JSON.stringify(cache));
  const e2 = startEngine(exe, { env: { RIGOROUS_DATA_DIR: data }, log: () => {} });
  try {
    const listed = await e2.call('scan.list');
    const done = e2.waitEvent('scan.done', 60000);
    await e2.call('scan.start', { paths: [plugins], force: false });
    return { listed, scanned: await done, cache: readCache() };
  } finally { e2.stop(); }
};

try {
  const first = await scan();
  assert.deepEqual(byFormat(first, 'clap').cats, ['instrument', 'stereo']);
  assert.equal(byFormat(first, 'clap').kind, 'Instrument');
  if (vst3) assert.deepEqual(byFormat(first, 'vst3').cats, ['Instrument']);
  assert.equal(first.failed.length, 1);
  console.log('ok: categories are reported');

  // as saved by Rigorous 0.2.0: no version and no categories
  const old = await withCache((c) => {
    for (const x of Object.values(c)) { delete x.v; x.plugins.forEach((p) => delete p.cats); }
    entry(c, 'Broken.clap').error = 'kept from last time';
  });
  assert.equal(byFormat(old.listed, 'clap').cats, undefined, 'the old list is still usable before a scan');
  assert.deepEqual(byFormat(old.scanned, 'clap').cats, ['instrument', 'stereo']);
  if (vst3) assert.deepEqual(byFormat(old.scanned, 'vst3').cats, ['Instrument']);
  console.log('ok: results from an older version are read again');
  assert.equal(old.scanned.failed[0].error, 'kept from last time');
  console.log('ok: a file that failed is not tried again');

  const same = await withCache((c) => { entry(c, 'RigorousTest.clap').plugins[0].cats = ['from the cache']; });
  assert.deepEqual(byFormat(same.scanned, 'clap').cats, ['from the cache']);
  console.log('ok: an up to date file is not read again');
} finally {
  e.stop();
  await new Promise((r) => setTimeout(r, 700));
  rmSync(tmp, { recursive: true, force: true });
}
