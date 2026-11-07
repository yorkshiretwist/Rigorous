// Copies the renderer (../UI) into App/ui so electron-builder can package it.
import { cpSync, rmSync, mkdirSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import path from 'node:path';
const here = path.dirname(fileURLToPath(import.meta.url));
const from = path.join(here, '..', '..', 'UI');
const to = path.join(here, '..', 'ui');
rmSync(to, { recursive: true, force: true });
mkdirSync(to, { recursive: true });
cpSync(from, to, { recursive: true, filter: (p) => !p.includes('node_modules') });
console.log('UI copied to', to);
