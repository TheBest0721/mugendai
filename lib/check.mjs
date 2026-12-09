// Contract checks: manifest structure, file presence, lock hashes, capability policy.
import { createHash } from 'node:crypto';
import { readFile } from 'node:fs/promises';
import path from 'node:path';
import { moduleFiles, validateManifest } from './manifest.mjs';

export const LOCK_SCHEMA = 'mugendai.lock/1';
const sha = (buf) => createHash('sha256').update(buf).digest('hex');

export async function hashFiles(root, files) {
  const out = {};
  for (const rel of files) {
    try { out[rel] = sha(await readFile(path.join(root, rel))); }
    catch { out[rel] = null; }
  }
  return out;
}

// Paths in manifests may use either separator; normalise before matching or a
// Windows-style spec such as ~\.dsh\x silently slips past the policy.
const toPosix = (p) => String(p).replace(/\\/g, '/');
const isAbsolutePath = (p) => p.startsWith('/') || /^[A-Za-z]:\//.test(p);

function capPolicy(mod, issues) {
  const caps = mod.capabilities || {};
  for (const w of caps.write || []) {
    if (typeof w !== 'string') continue;
    const path = toPosix(w);
    if (path === '~/.dsh' || path.startsWith('~/.dsh/')) {
      issues.push({ level: 'P0', code: 'capability', detail: mod.id + ': must not declare write into ~/.dsh (' + w + ')' });
    }
  }
  for (const r of caps.read || []) {
    if (typeof r !== 'string') continue;
    const path = toPosix(r);
    if (isAbsolutePath(path)) {
      issues.push({ level: 'P1', code: 'capability', detail: mod.id + ': absolute read path ' + r + ' (use ~ or project-relative)' });
    }
  }
}

export async function checkProject({ root, manifest, lock = null }) {
  const issues = [];
  const manifestErrors = validateManifest(manifest);
  for (const e of manifestErrors) issues.push({ level: 'P0', code: 'manifest', detail: e });
  // A manifest that fails validation cannot be trusted to name files inside the
  // project: hashing its entries anyway would read (and fingerprint) arbitrary
  // paths such as ../secret.txt. Verify the manifest first, then the files.
  if (manifestErrors.length > 0) {
    return { ok: false, issues, hashes: {}, files: [] };
  }

  const files = new Set();
  for (const m of manifest?.modules || []) {
    for (const f of moduleFiles(m)) files.add(f);
    capPolicy(m, issues);
  }
  const hashes = await hashFiles(root, [...files].sort());
  for (const [f, h] of Object.entries(hashes)) {
    if (!h) issues.push({ level: 'P0', code: 'missing-file', detail: f });
  }

  if (lock) {
    if (lock.schema !== LOCK_SCHEMA) issues.push({ level: 'P0', code: 'lock', detail: 'lock schema must be ' + LOCK_SCHEMA });
    if (lock.version !== undefined && manifest?.version && lock.version !== manifest.version) {
      issues.push({ level: 'P1', code: 'lock-version', detail: 'lock version ' + lock.version + ' does not match manifest version ' + manifest.version });
    }
    const locked = lock.hashes || {};
    for (const [f, h] of Object.entries(hashes)) {
      if (!h) continue;
      if (!(f in locked)) issues.push({ level: 'P1', code: 'lock-missing', detail: f + ' not in lock (run check --update-lock)' });
      else if (locked[f] !== h) issues.push({ level: 'P0', code: 'hash-mismatch', detail: f + ' changed since lock' });
    }
    for (const f of Object.keys(locked)) {
      if (!(f in hashes)) issues.push({ level: 'P1', code: 'lock-stale', detail: f + ' in lock but not in manifest' });
    }
  }

  const p0 = issues.filter((i) => i.level === 'P0');
  return { ok: p0.length === 0, issues, hashes, files: [...files].sort() };
}

export function makeLock(manifest, hashes) {
  return {
    schema: LOCK_SCHEMA,
    manifestSchema: manifest.schema,
    name: manifest.name,
    version: manifest.version,
    hashes,
  };
}
