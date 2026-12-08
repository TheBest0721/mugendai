import { readFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const readJson = (rel) => JSON.parse(readFileSync(path.join(ROOT, rel), 'utf8'));

const pkg = readJson('package.json');
const manifest = readJson('mugendai.json');
const lock = readJson('mugendai.lock.json');
const bin = readFileSync(path.join(ROOT, 'bin', 'mugendai.mjs'), 'utf8');

const versions = { package: pkg.version, manifest: manifest.version, lock: lock.version };
const unique = [...new Set(Object.values(versions))];
if (unique.length !== 1) {
  console.error('version mismatch: ' + JSON.stringify(versions));
  process.exit(1);
}
if (bin.includes("const VERSION = '") || bin.includes('const VERSION = "')) {
  console.error('bin/mugendai.mjs contains a hardcoded VERSION');
  process.exit(1);
}
console.log('version:check OK - ' + unique[0]);
