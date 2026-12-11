import test from 'node:test';
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const bin = path.join(ROOT, 'bin', 'mugendai.mjs');

test('a flag after --manifest is not read as its value', () => {
  // Before this guard, "check --manifest --json" looked for a manifest file
  // named "--json" and exited 70.
  const out = execFileSync(process.execPath, [bin, 'check', '--manifest', '--json'], { cwd: ROOT, encoding: 'utf8' });
  const doc = JSON.parse(out);
  assert.equal(doc.ok, true);
  assert.ok(Array.isArray(doc.files));
  assert.equal(doc.lockEnforced, true);
});

test('check --json names the lock switch for what it is', () => {
  const doc = JSON.parse(execFileSync(process.execPath, [bin, 'check', '--json'], { cwd: ROOT, encoding: 'utf8' }));
  assert.equal(doc.lockEnforced, true);
  assert.equal(Object.hasOwn(doc, 'lock'), false);
});
