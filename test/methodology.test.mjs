import test from 'node:test';
import assert from 'node:assert/strict';
import { execFile } from 'node:child_process';
import { promisify } from 'node:util';
import { mkdtemp, cp, rm, readFile } from 'node:fs/promises';
import path from 'node:path';
import os from 'node:os';
import { fileURLToPath } from 'node:url';
import { detectConflicts, validateReport, METHODOLOGY_VERSION } from '../methodology/conformance/lib.mjs';

const execFileAsync = promisify(execFile);
const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const FIXTURE = path.join(ROOT, 'methodology', 'fixtures', 'toy-host');

test('toy host produces the expected conflict set', async () => {
  const report = await detectConflicts(FIXTURE, { sampledAt: '2026-12-09T00:00:00.000Z' });
  assert.equal(report.subject.version, METHODOLOGY_VERSION, 'the conformance report names the methodology version');
  const ids = new Set(report.conflicts.map((c) => c.id));
  for (const id of ['host-version-unknown', 'bundle-duplicate', 'file-dep-missing', 'file-dep-archive']) {
    assert.ok(ids.has(id), 'missing ' + id);
  }
  assert.equal(report.conflicts.length, 4);
  assert.deepEqual(validateReport(report), []);
});

test('methodology survives deleting adapters', async () => {
  const tmp = await mkdtemp(path.join(os.tmpdir(), 'mgd-methodology-'));
  try {
    await cp(path.join(ROOT, 'methodology'), path.join(tmp, 'methodology'), { recursive: true });
    await rm(path.join(tmp, 'adapters'), { recursive: true, force: true });
    const out = await execFileAsync(process.execPath, [
      path.join(tmp, 'methodology', 'conformance', 'run.mjs'),
      '--root', path.join(tmp, 'methodology', 'fixtures', 'toy-host'),
    ]);
    assert.ok(out.stdout.includes('"schema": "mugendai.conflict-report/1"'));
  } finally {
    await rm(tmp, { recursive: true, force: true });
  }
});

test('the methodology exports only the implemented surface', async () => {
  assert.deepEqual(Object.keys(await import('../methodology/conformance/lib.mjs')).sort(), [
    'METHODOLOGY_VERSION',
    'detectConflicts',
    'plan',
    'validateReport',
    'verify',
  ], 'adding plan/verify means updating PORTING and this test together');
});

test('methodology does not import the kernel or an adapter', async () => {
  for (const rel of ['methodology/conformance/lib.mjs', 'methodology/conformance/run.mjs']) {
    const text = await readFile(path.join(ROOT, rel), 'utf8');
    for (const forbidden of ["from '../lib", 'from "../lib', "from '../adapters", 'from "../adapters']) {
      assert.ok(!text.includes(forbidden), rel + ' imports ' + forbidden);
    }
  }
});
