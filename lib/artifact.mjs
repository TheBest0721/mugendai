// Artifact identity: a package must be checkable against the bytes that were
// released, not only against the lock it carries. Zero dependencies.

import { createHash } from 'node:crypto';
import { createReadStream } from 'node:fs';

export async function sha256File(file) {
  return new Promise((resolve, reject) => {
    const hash = createHash('sha256');
    const stream = createReadStream(file);
    stream.on('error', reject);
    stream.on('data', (chunk) => hash.update(chunk));
    stream.on('end', () => resolve(hash.digest('hex')));
  });
}

// Accept a digest with either case and surrounding whitespace; anything else is
// a usage error rather than a mismatch, so a typo is not reported as tampering.
export function normalizeDigest(value) {
  if (typeof value !== 'string') return null;
  const text = value.trim().toLowerCase();
  return /^[0-9a-f]{64}$/.test(text) ? text : null;
}

export async function verifyArtifact({ file, expect }) {
  const expected = normalizeDigest(expect);
  if (!expected) throw new Error('expect must be a 64-character hex sha256 digest');
  const actual = await sha256File(file);
  return { ok: actual === expected, actual, expected };
}
