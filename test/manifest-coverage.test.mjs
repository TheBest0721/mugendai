import test from 'node:test';
import assert from 'node:assert/strict';
import { readdir } from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { loadJson, moduleFiles } from '../lib/manifest.mjs';

// The manifest is what the check command hashes, so a shipped script outside it
// is a script nobody verifies. v0.7.0 shipped adapters/dsh outside the manifest:
// tampering with the code that reads the host still left check reporting OK.

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');

async function walk(dir, base) {
  const out = [];
  for (const entry of await readdir(dir, { withFileTypes: true })) {
    const rel = base ? base + '/' + entry.name : entry.name;
    if (entry.isDirectory()) out.push(...await walk(path.join(dir, entry.name), rel));
    else out.push(rel);
  }
  return out;
}

test('every shipped script and adapter descriptor is covered by the manifest', async () => {
  const manifest = await loadJson(path.join(ROOT, 'mugendai.json'));
  const covered = new Set(manifest.modules.flatMap(moduleFiles));
  const missing = [];
  for (const dir of ['bin', 'lib', 'adapters', 'scripts']) {
    for (const rel of await walk(path.join(ROOT, dir), dir)) {
      if (!rel.endsWith('.mjs') && !rel.endsWith('.json')) continue;
      if (!covered.has(rel)) missing.push(rel);
    }
  }
  assert.deepEqual(missing, [], 'shipped but unhashed: ' + missing.join(', '));
});

test('the adapter that reads the host is in the manifest', async () => {
  const manifest = await loadJson(path.join(ROOT, 'mugendai.json'));
  const covered = new Set(manifest.modules.flatMap(moduleFiles));
  assert.ok(covered.has('adapters/dsh/lib.mjs'));
  assert.ok(covered.has('adapters/dsh/probe.mjs'));
});
