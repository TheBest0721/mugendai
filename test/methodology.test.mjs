import test from 'node:test';
import assert from 'node:assert/strict';
import { execFile } from 'node:child_process';
import { promisify } from 'node:util';
import { mkdtemp, cp, rm, readFile, writeFile, mkdir } from 'node:fs/promises';
import { createHash } from 'node:crypto';
import path from 'node:path';
import os from 'node:os';
import { fileURLToPath } from 'node:url';
import { detectConflicts, validateReport, METHODOLOGY_VERSION, patchRowId } from '../methodology/conformance/lib.mjs';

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

test('toy-host file-hash evidence hashes raw bytes and notices whitespace', async () => {
  const digest = (bytes) => createHash('sha256').update(bytes).digest('hex');
  const report = await detectConflicts(FIXTURE, { sampledAt: '2026-12-09T00:00:00.000Z' });
  const fileEvidence = report.evidence.filter((entry) => entry.kind === 'file-hash');
  assert.equal(fileEvidence.length, 3);
  for (const entry of fileEvidence) {
    const raw = await readFile(path.join(FIXTURE, entry.ref));
    assert.equal(entry.sha256, digest(raw), entry.ref + ' must match sha256 of the bytes on disk');
  }
  const tmp = await mkdtemp(path.join(os.tmpdir(), 'mgd-methodology-bytes-'));
  try {
    await cp(FIXTURE, tmp, { recursive: true });
    const hostFile = path.join(tmp, 'host.json');
    const before = await detectConflicts(tmp, { sampledAt: '2026-12-09T00:00:00.000Z' });
    const original = await readFile(hostFile);
    await writeFile(hostFile, original.toString('utf8') + '\n');
    const changed = await detectConflicts(tmp, { sampledAt: '2026-12-09T00:00:00.000Z' });
    const beforeHash = before.evidence.find((entry) => entry.ref === 'host.json').sha256;
    const afterHash = changed.evidence.find((entry) => entry.ref === 'host.json').sha256;
    assert.notEqual(afterHash, beforeHash, 'a byte-level JSON formatting change must move the file hash');
    assert.equal(afterHash, digest(await readFile(hostFile)));
  } finally {
    await rm(tmp, { recursive: true, force: true });
  }
});

test('patchRowId reads plain, quoted and commented row ids', () => {
  assert.equal(patchRowId('- id: dup'), 'dup');
  assert.equal(patchRowId('- id: "dup one"'), 'dup one');
  assert.equal(patchRowId("- id: 'it''s'"), "it's");
  assert.equal(patchRowId('- id: "a\\"b"'), 'a"b');
  assert.equal(patchRowId('- id: dup # trailing comment'), 'dup');
  assert.equal(patchRowId('- id: dup#tag'), 'dup#tag');
  assert.equal(patchRowId('- id: "unterminated'), null);
  assert.equal(patchRowId('- config: x'), null);
});
test('detectConflicts ignores a leading BOM when counting top-level patch rows', async () => {
  const tmp = await mkdtemp(path.join(os.tmpdir(), 'mgd-methodology-bom-'));
  try {
    await mkdir(path.join(tmp, 'profiles', 'alpha'), { recursive: true });
    await writeFile(path.join(tmp, 'host.json'), JSON.stringify({ version: 'test-host/1' }));
    await writeFile(path.join(tmp, 'profiles', 'alpha', 'package.json'), JSON.stringify({ name: 'alpha', dsh: { profile: { bundles: [] } } }));
    const patch = '\uFEFF- id: dup\n  value: 1\n- id: keep\n  value: 2\n- id: dup\n  value: 3\n';
    await writeFile(path.join(tmp, 'profiles', 'alpha', 'cordis.patch.yml'), patch);
    const report = await detectConflicts(tmp, { sampledAt: '2026-12-09T00:00:00.000Z' });
    const dup = report.conflicts.find((entry) => entry.id === 'patch-duplicate-row');
    assert.ok(dup, 'the first row after a BOM is still a top-level row');
    assert.deepEqual(dup.affected.map((entry) => entry.ref), ['dup']);
    assert.deepEqual(validateReport(report), []);
  } finally {
    await rm(tmp, { recursive: true, force: true });
  }
});

test('detectConflicts keeps quoted row ids with spaces whole', async () => {
  const tmp = await mkdtemp(path.join(os.tmpdir(), 'mgd-methodology-quoted-'));
  try {
    await mkdir(path.join(tmp, 'profiles', 'alpha'), { recursive: true });
    await writeFile(path.join(tmp, 'host.json'), JSON.stringify({ version: 'test-host/1' }));
    await writeFile(path.join(tmp, 'profiles', 'alpha', 'package.json'), JSON.stringify({ name: 'alpha', dsh: { profile: { bundles: [] } } }));
    const patchFile = path.join(tmp, 'profiles', 'alpha', 'cordis.patch.yml');
    await writeFile(patchFile, '- id: "dup one"\n  value: 1\n- id: dup\n  value: 2\n');
    const distinct = await detectConflicts(tmp, { sampledAt: '2026-12-09T00:00:00.000Z' });
    assert.equal(distinct.conflicts.some((entry) => entry.id === 'patch-duplicate-row'), false, 'a quoted id is not its first word');
    await writeFile(patchFile, '- id: "dup one"\n  value: 1\n- id: dup\n  value: 2\n- id: "dup one"\n  value: 3\n');
    const repeated = await detectConflicts(tmp, { sampledAt: '2026-12-09T00:00:00.000Z' });
    const dup = repeated.conflicts.find((entry) => entry.id === 'patch-duplicate-row');
    assert.ok(dup, 'a repeated quoted id must still be reported');
    assert.deepEqual(dup.affected.map((entry) => entry.ref), ['dup one']);
  } finally {
    await rm(tmp, { recursive: true, force: true });
  }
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
    'journalIdFor',
    'patchRowId',
    'plan',
    'rollbackCommandFor',
    'validateReport',
    'verify',
  ], 'adding plan/verify means updating PORTING and this test together');
});

test('methodology does not import the kernel or an adapter', async () => {
  for (const rel of ['methodology/conformance/lib.mjs', 'methodology/conformance/run.mjs', 'methodology/conformance/apply.mjs']) {
    const text = await readFile(path.join(ROOT, rel), 'utf8');
    for (const forbidden of ["from '../lib", 'from "../lib', "from '../adapters", 'from "../adapters']) {
      assert.ok(!text.includes(forbidden), rel + ' imports ' + forbidden);
    }
  }
});
