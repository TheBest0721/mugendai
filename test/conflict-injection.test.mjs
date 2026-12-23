// Five conflict classes, one home each: a fixture that triggers one detector
// must not trigger its neighbours. The point is isolation, not coverage. A
// false positive here is worse than a missing class, because this report is
// what an outside user is asked to trust.
import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtemp, mkdir, writeFile, rm } from 'node:fs/promises';
import path from 'node:path';
import os from 'node:os';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { validateReport } from '../methodology/conformance/lib.mjs';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const ADAPTER = path.join(ROOT, 'adapters', 'dsh', 'lib.mjs');
const SAMPLED_AT = '2026-12-13T00:00:00.000Z';

const CLASSES = [
  'bundle-duplicate',
  'file-dep-missing',
  'patch-duplicate-row',
  'patch-row-replaced',
  'bundle-patch-missing',
];

async function withHome(fn) {
  const home = await mkdtemp(path.join(os.tmpdir(), 'mgd-inject-'));
  try {
    return await fn(home);
  } finally {
    await rm(home, { recursive: true, force: true });
  }
}

async function makeProfile(home, name, pkg = {}) {
  const dir = path.join(home, 'profiles', name);
  await mkdir(dir, { recursive: true });
  // A declared host version suppresses host-version-unknown, so each report
  // carries only what the fixture is about.
  const hostDir = path.join(dir, 'node_modules', '@deepseek-ai', 'dsh');
  await mkdir(hostDir, { recursive: true });
  await writeFile(path.join(hostDir, 'package.json'), JSON.stringify({ name: '@deepseek-ai/dsh', version: '9.9.9' }));
  await writeFile(path.join(dir, 'package.json'), JSON.stringify({ name, ...pkg }, null, 2));
  return dir;
}

async function probe(home) {
  const { detectDshConflicts } = await import(pathToFileURL(ADAPTER).href);
  return detectDshConflicts(home, { sampledAt: SAMPLED_AT });
}

function assertIsolated(report, expected, expectedRef) {
  assert.deepEqual(validateReport(report), [], 'the report must stay schema-valid');
  const ids = report.conflicts.map((entry) => entry.id);
  assert.equal(ids.filter((id) => id === expected).length, 1, expected + ' must fire exactly once');
  for (const other of CLASSES) {
    if (other === expected) continue;
    assert.ok(!ids.includes(other), other + ' must not fire for a ' + expected + ' fixture');
  }
  const hit = report.conflicts.find((entry) => entry.id === expected);
  assert.ok(Array.isArray(hit.affected) && hit.affected.some((entry) => entry.ref === expectedRef),
    expected + ' must name ' + expectedRef + ' in its affected list');
}

test('a clean home fires none of the five conflict classes', async () => {
  await withHome(async (home) => {
    await makeProfile(home, 'clean', { dependencies: {}, dsh: { profile: { bundles: [] } } });
    const report = await probe(home);
    assert.deepEqual(validateReport(report), []);
    const ids = new Set(report.conflicts.map((entry) => entry.id));
    for (const id of CLASSES) assert.ok(!ids.has(id), id + ' must stay quiet on a clean home');
  });
});

test('bundle-duplicate fires only for a repeated bundle name', async () => {
  await withHome(async (home) => {
    await makeProfile(home, 'alpha', { dependencies: {}, dsh: { profile: { bundles: ['same', 'same'] } } });
    assertIsolated(await probe(home), 'bundle-duplicate', 'same');
  });
});

test('file-dep-missing fires only for an unresolved file: spec', async () => {
  await withHome(async (home) => {
    await makeProfile(home, 'alpha', { dependencies: { ghost: 'file:./nowhere' }, dsh: { profile: { bundles: [] } } });
    assertIsolated(await probe(home), 'file-dep-missing', 'ghost');
  });
});

test('patch-duplicate-row fires only when one layer declares a row twice', async () => {
  await withHome(async (home) => {
    const dir = await makeProfile(home, 'alpha', { dependencies: {}, dsh: { profile: { bundles: [] } } });
    await writeFile(path.join(dir, 'cordis.patch.yml'), '- id: shadow\n  config: {}\n- id: shadow\n  config: {}\n');
    assertIsolated(await probe(home), 'patch-duplicate-row', 'shadow');
  });
});

test('patch-duplicate-row still fires when the patch starts with a BOM', async () => {
  await withHome(async (home) => {
    const dir = await makeProfile(home, 'alpha', { dependencies: {}, dsh: { profile: { bundles: [] } } });
    // Windows editors add a BOM. It is encoding noise, not part of the first row's id.
    await writeFile(path.join(dir, 'cordis.patch.yml'), '\uFEFF- id: shadow\n  config: {}\n- id: other\n  config: {}\n- id: shadow\n  config: {}\n');
    assertIsolated(await probe(home), 'patch-duplicate-row', 'shadow');
  });
});

test('quoted patch ids with spaces stay whole in the adapter report', async () => {
  await withHome(async (home) => {
    const dir = await makeProfile(home, 'alpha', { dependencies: {}, dsh: { profile: { bundles: [] } } });
    const patchFile = path.join(dir, 'cordis.patch.yml');
    await writeFile(patchFile, '- id: "dup one"\n  value: 1\n- id: dup\n  value: 2\n');
    const distinct = await probe(home);
    assert.ok(!distinct.conflicts.some((entry) => entry.id === 'patch-duplicate-row'), 'a quoted id is not its first word');
    await writeFile(patchFile, '- id: "dup one"\n  value: 1\n- id: dup\n  value: 2\n- id: "dup one"\n  value: 3\n');
    const repeated = await probe(home);
    const dup = repeated.conflicts.find((entry) => entry.id === 'patch-duplicate-row');
    assert.ok(dup, 'a repeated quoted id must still be reported');
    assert.deepEqual(dup.affected.map((entry) => entry.ref), ['dup one']);
  });
});
test('patch-row-replaced fires only when a later layer redeclares a row', async () => {

  await withHome(async (home) => {
    const dir = await makeProfile(home, 'alpha', { dependencies: {}, dsh: { profile: { bundles: [] } } });
    await writeFile(path.join(dir, 'cordis.patch.yml'), '- id: shared\n  config: { a: 1 }\n');
    await writeFile(path.join(home, 'cordis.patch.yml'), '- id: shared\n  config: { a: 2 }\n');
    assertIsolated(await probe(home), 'patch-row-replaced', 'shared');
  });
});

test('bundle-patch-missing fires only for a declared patch file that is absent', async () => {
  await withHome(async (home) => {
    const dir = await makeProfile(home, 'alpha', { dependencies: {}, dsh: { profile: { bundles: ['brokenpkg'] } } });
    const bundleDir = path.join(dir, 'node_modules', 'brokenpkg');
    await mkdir(bundleDir, { recursive: true });
    await writeFile(path.join(bundleDir, 'package.json'), JSON.stringify({ name: 'brokenpkg', dsh: { bundle: { patch: ['rows.yml'] } } }));
    assertIsolated(await probe(home), 'bundle-patch-missing', 'brokenpkg');
  });
});
