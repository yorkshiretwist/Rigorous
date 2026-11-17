// Builds the C++ engine with CMake and copies it to App/engine (where electron-builder picks it up).
// Environment: RIGOROUS_MAC_UNIVERSAL=1 builds a macOS engine for both Apple silicon and Intel.
import { execFileSync } from 'node:child_process';
import { chmodSync, cpSync, existsSync, mkdirSync, rmSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import path from 'node:path';

const here = path.dirname(fileURLToPath(import.meta.url));
const engine = path.join(here, '..', '..', 'Engine');
const build = path.join(engine, 'build');
const win = process.platform === 'win32';
const run = (cmd, args) => execFileSync(cmd, args, { stdio: 'inherit' });

const configure = ['-S', engine, '-B', build, '-DCMAKE_BUILD_TYPE=Release'];
if (win) configure.push('-A', 'x64');
if (process.platform === 'darwin' && process.env.RIGOROUS_MAC_UNIVERSAL) configure.push('-DCMAKE_OSX_ARCHITECTURES=arm64;x86_64');
run('cmake', configure);
run('cmake', ['--build', build, '--config', 'Release', '--target', 'rigorous-engine']);

const exe = 'rigorous-engine' + (win ? '.exe' : '');
const built = [path.join(build, 'Release', exe), path.join(build, exe)].find((p) => existsSync(p));
if (!built) throw new Error('The engine was built but ' + exe + ' was not found under ' + build);
const out = path.join(here, '..', 'engine');
rmSync(out, { recursive: true, force: true });
mkdirSync(out, { recursive: true });
cpSync(built, path.join(out, exe));
if (!win) chmodSync(path.join(out, exe), 0o755);
// the helper programs that show the GTK windows of LV2 plugins (Linux), if they were built, go next to the engine
for (const name of ['rigorous-lv2-ui-gtk3', 'rigorous-lv2-ui-gtk2']) {
  const helper = path.join(path.dirname(built), name);
  if (existsSync(helper)) { cpSync(helper, path.join(out, name)); chmodSync(path.join(out, name), 0o755); }
}
console.log('Engine copied to', out);
