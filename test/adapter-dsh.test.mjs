import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtemp, mkdir, writeFile, rm, stat, readFile } from 'node:fs/promises';
import path from 'node:path';
import os from 'node:os';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { validateReport } from '../methodology/conformance/lib.mjs';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const ADAPTER = path.join(ROOT, 'adapters', 'dsh', 'lib.mjs');

async function exists(file) {
  try { await stat(file); return true; } catch { return false; }
}

const hasAdapter = await exists(ADAPTER);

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
