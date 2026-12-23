import test from 'node:test';
import assert from 'node:assert/strict';
import { checkProject } from '../lib/check.mjs';
import { mkdtemp, writeFile, mkdir, rm } from 'node:fs/promises';
import path from 'node:path';
import os from 'node:os';

const BASE = {
  id: 'demo',
  entry: 'lib/a.mjs',
  files: ['lib/a.mjs'],
  evidenceLevel: 'L1',
  checks: ['node --check lib/a.mjs'],
  capabilities: { read: ['.'], write: [], exec: [], net: [] },
};
const manifest = (mod) => ({
  schema: 'mugendai.manifest/1',
  name: 'demo',
  version: '0.0.1',
  contract: 'mugendai.contract/1',
  modules: [mod],
});

async function fixture() {
  const root = await mkdtemp(path.join(os.tmpdir(), 'mgd-contract-'));
  await mkdir(path.join(root, 'lib'), { recursive: true });
  await writeFile(path.join(root, 'lib/a.mjs'), 'export const a = 1;\n');
  return root;
}

async function run(mod, lock = null) {
  const root = await fixture();
  try {
    return await checkProject({ root, manifest: manifest(mod), lock });
  } finally {
    await rm(root, { recursive: true, force: true });
  }
}

test('malformed manifest shapes become P0 issues, never an exception', async () => {
  const shapes = [
    ['non-object module', { ...manifest(BASE), modules: [null] }],
    ['numeric entry', manifest({ ...BASE, entry: 5 })],
    ['non-array modules', { ...manifest(BASE), modules: { 0: BASE } }],
    ['non-array files', manifest({ ...BASE, files: 'lib/a.mjs' })],
  ];
  for (const [label, malformed] of shapes) {
    const root = await fixture();
    try {
      const result = await checkProject({ root, manifest: malformed, lock: null });
      assert.equal(result.ok, false, label + ' must fail the check');
      assert.ok(result.issues.some((issue) => issue.code === 'manifest' && issue.level === 'P0'), label + ' must be reported as a manifest P0');
    } finally {
      await rm(root, { recursive: true, force: true });
    }
  }
});
test('baseline: valid manifest passes', async () => {
  const r = await run(BASE);
  assert.equal(r.ok, true);
  assert.deepEqual(r.issues, []);
});

test('rejects write into ~/.dsh', async () => {
  const r = await run({ ...BASE, capabilities: { read: ['.'], write: ['~/.dsh/x'], exec: [], net: [] } });
  assert.ok(r.issues.some((i) => i.code === 'capability' && i.level === 'P0'));
});

test('rejects a Windows-style write into ~/.dsh', async () => {
  const r = await run({ ...BASE, capabilities: { read: ['.'], write: ['~\\.dsh\\plugin'], exec: [], net: [] } });
  assert.ok(r.issues.some((i) => i.code === 'capability' && i.level === 'P0'), 'backslash specs must not bypass the write policy');
});

test('rejects a Windows absolute read path', async () => {
  const r = await run({ ...BASE, capabilities: { read: ['C:\\data'], write: [], exec: [], net: [] } });
  assert.ok(r.issues.some((i) => i.code === 'capability' && i.level === 'P1'), 'drive-letter read paths are absolute');
});

test('rejects path escape', async () => {
  const r = await run({ ...BASE, entry: '../evil.mjs' });
  assert.ok(r.issues.some((i) => i.code === 'manifest' && i.level === 'P0'));
});

test('a manifest that escapes the project is rejected without reading outside files', async () => {
  const root = await fixture();
  const outside = await mkdtemp(path.join(os.tmpdir(), 'mgd-outside-'));
  try {
    await writeFile(path.join(outside, 'secret.txt'), 'secret\n');
    const r = await checkProject({
      root,
      manifest: manifest({ ...BASE, files: ['lib/a.mjs', path.join('..', path.basename(outside), 'secret.txt')] }),
    });
    assert.ok(r.issues.some((i) => i.code === 'manifest' && i.level === 'P0'));
    assert.deepEqual(r.hashes, {}, 'no file outside the project may be hashed');
    assert.deepEqual(r.files, []);
  } finally {
    await rm(root, { recursive: true, force: true });
    await rm(outside, { recursive: true, force: true });
  }
});

test('reports missing files', async () => {
  const r = await run({ ...BASE, files: ['lib/a.mjs', 'lib/missing.mjs'] });
  assert.ok(r.issues.some((i) => i.code === 'missing-file' && i.level === 'P0'));
});

test('detects a hash mismatch', async () => {
  const root = await fixture();
  try {
    const r = await checkProject({
      root,
      manifest: manifest(BASE),
      lock: { schema: 'mugendai.lock/1', hashes: { 'lib/a.mjs': 'deadbeef' } },
    });
    assert.ok(r.issues.some((i) => i.code === 'hash-mismatch' && i.level === 'P0'));
  } finally {
    await rm(root, { recursive: true, force: true });
  }
});

test('reports a lock written for another version', async () => {
  const root = await fixture();
  try {
    const good = await checkProject({ root, manifest: manifest(BASE) });
    const r = await checkProject({
      root,
      manifest: { ...manifest(BASE), version: '9.9.9' },
      lock: { schema: 'mugendai.lock/1', version: '0.0.1', hashes: { 'lib/a.mjs': good.hashes['lib/a.mjs'] } },
    });
    const issue = r.issues.find((i) => i.code === 'lock-version');
    assert.ok(issue, 'lock version drift must be visible');
    assert.equal(issue.level, 'P1');
  } finally {
    await rm(root, { recursive: true, force: true });
  }
});

test('reports a stale lock entry', async () => {
  const root = await fixture();
  try {
    const good = await checkProject({ root, manifest: manifest(BASE) });
    const r = await checkProject({
      root,
      manifest: manifest(BASE),
      lock: {
        schema: 'mugendai.lock/1',
        hashes: { 'lib/a.mjs': good.hashes['lib/a.mjs'], 'lib/old.mjs': 'x' },
      },
    });
    assert.ok(r.issues.some((i) => i.code === 'lock-stale' && i.level === 'P1'));
  } finally {
    await rm(root, { recursive: true, force: true });
  }
});
