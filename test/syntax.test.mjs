import test from 'node:test';
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { readdirSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');

function mjsFiles(dir) {
  const out = [];
  for (const entry of readdirSync(path.join(ROOT, dir), { withFileTypes: true })) {
    const rel = path.posix.join(dir, entry.name);
    if (entry.isDirectory()) out.push(...mjsFiles(rel));
    else if (entry.name.endsWith('.mjs')) out.push(rel);
  }
  return out;
}

test('every shipped .mjs file parses with node --check, including the apply pilot', () => {
  const files = ['bin', 'lib', 'adapters', 'methodology', 'scripts'].flatMap(mjsFiles);
  assert.ok(files.includes('methodology/conformance/apply.mjs'), 'the apply pilot must be scanned');
  for (const rel of files) {
    execFileSync(process.execPath, ['--check', path.join(ROOT, rel)], { encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'] });
  }
  assert.ok(files.length >= 10, 'expected the shipped source tree, got ' + files.length);
});