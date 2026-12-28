import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtemp, mkdir, writeFile, rm, stat, readFile } from 'node:fs/promises';
import path from 'node:path';
import os from 'node:os';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { validateReport } from '../methodology/conformance/lib.mjs';
import { createHash } from 'node:crypto';

const sha256 = (value) => createHash('sha256').update(value).digest('hex');

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const ADAPTER = path.join(ROOT, 'adapters', 'dsh', 'lib.mjs');

async function exists(file) {
  try { await stat(file); return true; } catch { return false; }
}

const hasAdapter = await exists(ADAPTER);

test('profile evidence hashes the file bytes, not a re-serialised object', async () => {
  const home = await mkdtemp(path.join(os.tmpdir(), 'mgd-evidence-'));
  try {
    const dir = path.join(home, 'profiles', 'alpha');
    await mkdir(dir, { recursive: true });
    const file = path.join(dir, 'package.json');
    const text = '{\n  "name": "alpha",\n  "dependencies": {},\n  "dsh": { "profile": { "bundles": [] } }\n}\n';
    await writeFile(file, text, 'utf8');

    const { detectDshConflicts } = await import(pathToFileURL(ADAPTER).href);
    const report = await detectDshConflicts(home, { sampledAt: '2026-12-09T00:00:00.000Z' });
    const ev = report.evidence.find((e) => e.ref === 'profiles/alpha/package.json');
    assert.ok(ev, 'profile evidence must exist');
    assert.equal(ev.kind, 'file-hash');
    assert.equal(ev.sha256, sha256(text), 'the hash must equal sha256 of the bytes on disk');

    // Reformatting the same JSON must change the file hash; the parsed value stays equal.
    const reformatted = JSON.stringify(JSON.parse(text), null, 4) + '\n';
    await writeFile(file, reformatted, 'utf8');
    const second = await detectDshConflicts(home, { sampledAt: '2026-12-09T00:00:00.000Z' });
    const ev2 = second.evidence.find((e) => e.ref === 'profiles/alpha/package.json');
    assert.equal(ev2.sha256, sha256(reformatted));
    assert.notEqual(ev2.sha256, ev.sha256, 'a byte-level change must be visible in the evidence');

    const kinds = new Set(report.evidence.map((e) => e.kind));
    for (const kind of kinds) assert.ok(['command-output', 'file-hash', 'doc', 'test'].includes(kind), 'unknown evidence kind ' + kind);
  } finally {
    await rm(home, { recursive: true, force: true });
  }
});

test('patch evidence hashes raw bytes even when the file is not valid UTF-8', async () => {
  const home = await mkdtemp(path.join(os.tmpdir(), 'mgd-evidence-raw-'));
  try {
    const dir = path.join(home, 'profiles', 'alpha');
    await mkdir(dir, { recursive: true });
    await writeFile(path.join(dir, 'package.json'), JSON.stringify({ name: 'alpha', dependencies: {}, dsh: { profile: { bundles: [] } } }));
    const raw = Buffer.concat([
      Buffer.from('- id: shadow\n  note: '),
      Buffer.from([0xff, 0xfe]),
      Buffer.from('\n- id: shadow\n  note: second\n'),
    ]);
    await writeFile(path.join(dir, 'cordis.patch.yml'), raw);

    const { detectDshConflicts } = await import(pathToFileURL(ADAPTER).href);
    const report = await detectDshConflicts(home, { sampledAt: '2026-12-09T00:00:00.000Z' });
    const ev = report.evidence.find((e) => e.ref === 'profiles/alpha/cordis.patch.yml');
    assert.ok(ev, 'patch evidence must exist');
    assert.equal(ev.kind, 'file-hash');
    assert.equal(ev.sha256, sha256(raw), 'file-hash must equal sha256 of the bytes on disk, not a UTF-8 re-encoding');
    assert.ok(report.conflicts.some((c) => c.id === 'patch-duplicate-row'), 'decoding must not stop row detection');
    assert.deepEqual(validateReport(report), []);
  } finally {
    await rm(home, { recursive: true, force: true });
  }
});
test('dsh adapter detects read-only conflicts', { skip: !hasAdapter }, async () => {
  const home = await mkdtemp(path.join(os.tmpdir(), 'mgd-dsh-adapter-'));
  try {
    const alpha = path.join(home, 'profiles', 'alpha');
    const beta = path.join(home, 'profiles', 'beta');
    await mkdir(alpha, { recursive: true });
    await mkdir(beta, { recursive: true });
    await mkdir(path.join(home, 'sessions', 's1'), { recursive: true });
    await writeFile(path.join(alpha, 'package.json'), JSON.stringify({
      name: 'alpha',
      dependencies: { 'pkg-missing': 'file:./missing-pkg' },
      dsh: { profile: { bundles: ['core', 'core', 'shared'] } },
    }, null, 2));
    await writeFile(path.join(beta, 'package.json'), JSON.stringify({
      name: 'beta',
      dependencies: {},
      dsh: { profile: { bundles: ['core'] } },
    }, null, 2));
    await writeFile(path.join(alpha, 'cordis.patch.yml.bak-1'), 'backup');
    await writeFile(path.join(home, 'sessions', 's1', 'session.v4.jsonl.zstd'), 'zstd');

    const { detectDshConflicts } = await import(pathToFileURL(ADAPTER).href);
    const report = await detectDshConflicts(home, { sampledAt: '2026-12-09T00:00:00.000Z' });
    const pkg = JSON.parse(await readFile(path.join(ROOT, 'package.json'), 'utf8'));
    assert.equal(report.subject.version, pkg.version, 'adapter reports the packaged version');
    const ids = new Set(report.conflicts.map((c) => c.id));
    for (const id of ['host-version-unknown', 'bundle-duplicate', 'file-dep-missing', 'session-compressed', 'profile-backup']) {
      assert.ok(ids.has(id), 'missing ' + id);
    }
    assert.deepEqual(validateReport(report), []);
    assert.equal(report.host.version, 'unknown');
  } finally {
    await rm(home, { recursive: true, force: true });
  }
});

test('adapter caps the session walk and marks the observed count as a lower bound', async () => {
  const home = await mkdtemp(path.join(os.tmpdir(), 'mgd-session-cap-'));
  try {
    const dir = path.join(home, 'sessions', 's1');
    await mkdir(dir, { recursive: true });
    for (const name of ['00.jsonl.zstd', '01.jsonl.zstd', '02.jsonl.zstd', '03.jsonl.zstd']) {
      await writeFile(path.join(dir, name), 'zstd');
    }
    const { detectDshConflicts } = await import(pathToFileURL(ADAPTER).href);
    const capped = await detectDshConflicts(home, { sampledAt: '2026-12-09T00:00:00.000Z', sessionFileLimit: 2 });
    const truncated = capped.conflicts.find((conflict) => conflict.id === 'session-scan-truncated');
    assert.ok(truncated, 'a capped scan must be visible as its own observation');
    assert.match(truncated.summary, /2-file cap/);
    const compressed = capped.conflicts.find((conflict) => conflict.id === 'session-compressed');
    assert.match(compressed.summary, /lower bound/);
    assert.match(compressed.mugendaiCapability.claim, /marks a capped scan/);
    assert.equal(capped.evidence.find((entry) => entry.id === 'E-sessions').sha256.length, 64);
    assert.deepEqual(validateReport(capped), []);

    const full = await detectDshConflicts(home, { sampledAt: '2026-12-09T00:00:00.000Z', sessionFileLimit: 4 });
    assert.equal(full.conflicts.some((conflict) => conflict.id === 'session-scan-truncated'), false);
    assert.equal(full.conflicts.find((conflict) => conflict.id === 'session-compressed').summary, 'Session files are zstd-compressed: 4 observed');
  } finally {
    await rm(home, { recursive: true, force: true });
  }
});
