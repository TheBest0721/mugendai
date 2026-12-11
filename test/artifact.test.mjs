import test from 'node:test';
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { normalizeDigest, verifyArtifact } from '../lib/artifact.mjs';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const digest = (buf) => createHash('sha256').update(buf).digest('hex');

function fixture(bytes) {
  const dir = mkdtempSync(path.join(tmpdir(), 'mugendai-artifact-'));
  const file = path.join(dir, 'artifact.tgz');
  writeFileSync(file, bytes);
  return { dir, file };
}

test('a matching digest passes', async () => {
  const { dir, file } = fixture('release bytes');
  try {
    const r = await verifyArtifact({ file, expect: digest(Buffer.from('release bytes')) });
    assert.equal(r.ok, true);
    assert.equal(r.actual, r.expected);
  } finally { rmSync(dir, { recursive: true, force: true }); }
});

test('one changed byte is a mismatch, not a pass', async () => {
  const { dir, file } = fixture('release bytes');
  try {
    const r = await verifyArtifact({ file, expect: digest(Buffer.from('release bytes!')) });
    assert.equal(r.ok, false);
    assert.notEqual(r.actual, r.expected);
  } finally { rmSync(dir, { recursive: true, force: true }); }
});

test('a malformed digest is rejected instead of compared', async () => {
  const { dir, file } = fixture('x');
  try {
    await assert.rejects(() => verifyArtifact({ file, expect: 'abc' }), /64-character hex/);
    assert.equal(normalizeDigest(' ABCD '), null);
    assert.equal(normalizeDigest('A'.repeat(64)), 'a'.repeat(64));
  } finally { rmSync(dir, { recursive: true, force: true }); }
});

test('the CLI exits 0 on a match, 1 on a mismatch and 64 without arguments', async () => {
  const { dir, file } = fixture('release bytes');
  const bin = path.join(ROOT, 'bin', 'mugendai.mjs');
  try {
    const okOut = execFileSync(process.execPath, [bin, 'verify-artifact', '--file', file, '--expect', digest(Buffer.from('release bytes'))], { encoding: 'utf8' });
    assert.match(okOut, /^OK/);
    assert.throws(
      () => execFileSync(process.execPath, [bin, 'verify-artifact', '--file', file, '--expect', '0'.repeat(64)], { encoding: 'utf8', stdio: 'pipe' }),
      (e) => e.status === 1,
    );
    assert.throws(
      () => execFileSync(process.execPath, [bin, 'verify-artifact'], { encoding: 'utf8', stdio: 'pipe' }),
      (e) => e.status === 64,
    );
  } finally { rmSync(dir, { recursive: true, force: true }); }
});
