import test from 'node:test';
import assert from 'node:assert/strict';
import { existsSync, mkdtempSync, mkdirSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { doctor, redact, probeDsh } from '../lib/doctor.mjs';

function sandbox() {
  const tmp = mkdtempSync(path.join(tmpdir(), 'mugendai-doctor-'));
  const dsh = path.join(tmp, 'dsh');
  const state = path.join(tmp, 'state');
  mkdirSync(dsh, { recursive: true });
  return { tmp, dsh, state };
}

test('both homes are injectable, so a probe never writes the real state dir', async () => {
  const { tmp, dsh, state } = sandbox();
  try {
    const report = await doctor({ dshHome: dsh, mugendaiHome: state });
    assert.equal(report.dsh.found, true);
    assert.equal(report.dsh.home, path.resolve(dsh));
    assert.equal(report.io.mugendaiHome, state);
    assert.ok(existsSync(state), 'the injected state directory must be the one written');
  } finally { rmSync(tmp, { recursive: true, force: true }); }
});

test('redaction keeps bundle names, because a conflict report needs them', () => {
  const base = {
    schema: 'mugendai.doctor/1',
    generatedAt: '2026-12-11T00:00:00.000Z',
    host: { platform: 'win32' },
    fingerprint: 'abc',
    dsh: {
      found: true,
      profiles: [{ name: 'main', dshVersion: '1.0.0', depCount: 1, installed: 2, bundleCount: 2, bundles: ['mugendai', '@scope/thing'], localSpecs: [], localDepsMissing: 0 }],
      sessions: { total: 0, byExt: {}, truncated: false },
      skills: 0,
      workspaceCount: 0,
    },
    io: { tmp: true, home: true, encoding: 'utf-8' },
    checks: [],
    exit: 0,
  };
  const out = redact(base);
  assert.deepEqual(out.dsh.profiles[0].bundles, ['mugendai', '@scope/thing']);
});

test('a fingerprint salt changes the value without changing the host', async () => {
  const { tmp, dsh, state } = sandbox();
  const saved = process.env.MUGENDAI_FINGERPRINT_SALT;
  try {
    const plain = await doctor({ dshHome: dsh, mugendaiHome: state });
    process.env.MUGENDAI_FINGERPRINT_SALT = 'salt-a';
    const salted = await doctor({ dshHome: dsh, mugendaiHome: state });
    process.env.MUGENDAI_FINGERPRINT_SALT = 'salt-a';
    const saltedAgain = await doctor({ dshHome: dsh, mugendaiHome: state });
    assert.notEqual(plain.fingerprint, salted.fingerprint);
    assert.equal(salted.fingerprint, saltedAgain.fingerprint);
  } finally {
    if (saved === undefined) delete process.env.MUGENDAI_FINGERPRINT_SALT;
    else process.env.MUGENDAI_FINGERPRINT_SALT = saved;
    rmSync(tmp, { recursive: true, force: true });
  }
});

test('probeDsh stops at the session cap and sets truncated instead of reporting a false total', async () => {
  const { tmp, dsh } = sandbox();
  try {
    const dir = path.join(dsh, 'sessions', 's1');
    mkdirSync(dir, { recursive: true });
    for (let index = 0; index < 5; index += 1) {
      writeFileSync(path.join(dir, String(index).padStart(2, '0') + '.jsonl.zstd'), 'zstd');
    }
    const capped = await probeDsh(tmp, { dshHome: dsh, sessionFileLimit: 3 });
    assert.equal(capped.sessions.total, 3);
    assert.equal(capped.sessions.truncated, true);
    assert.equal(capped.sessions.byExt['.jsonl.zstd'], 3);
    const full = await probeDsh(tmp, { dshHome: dsh, sessionFileLimit: 5 });
    assert.equal(full.sessions.total, 5);
    assert.equal(full.sessions.truncated, false);
  } finally { rmSync(tmp, { recursive: true, force: true }); }
});
