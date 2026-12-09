#!/usr/bin/env node
// mugendai — minimal kernel: probe + manifest/check + evidence + privacy-safe export.
// v0.2 scope: no plugin, no network, no profile writes.

import { doctor, redact } from '../lib/doctor.mjs';
import { loadJson } from '../lib/manifest.mjs';
import { checkProject, makeLock } from '../lib/check.mjs';
import { readFileSync } from 'node:fs';
import { appendFile, mkdir, writeFile } from 'node:fs/promises';
import path from 'node:path';
import os from 'node:os';
import crypto from 'node:crypto';
import { fileURLToPath } from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const argv = process.argv.slice(2);
const cmd = argv[0] || 'doctor';
const flag = (n) => argv.includes('--' + n);
const opt = (n, d = null) => { const i = argv.indexOf('--' + n); return i >= 0 ? argv[i + 1] : d; };
const VERSION = JSON.parse(readFileSync(new URL('../package.json', import.meta.url), 'utf8')).version;

function human(r) {
  const mark = (c) => (c.ok ? 'OK  ' : (c.level === 'P0' ? 'FAIL' : 'WARN'));
  const lines = [];
  lines.push('Mugendai doctor ' + VERSION + '  (' + r.schema + ')');
  lines.push('host   : ' + r.host.platform + ' ' + r.host.arch + ' | node ' + r.host.node + ' | ' + r.host.cpus + ' cpu');
  lines.push('dsh    : ' + (r.dsh.found ? r.dsh.home : 'NOT FOUND'));
  for (const p of r.dsh.profiles) lines.push('profile: ' + p.name + ' | dsh ' + (p.dshVersion || 'unknown') + ' | deps ' + p.depCount + ' | bundles ' + p.bundleCount);
  lines.push('sessions: ' + r.dsh.sessions.total + ' files / ' + r.dsh.sessions.dirs + ' dirs' + (r.dsh.sessions.byExt['.jsonl.zstd'] ? ' (zstd)' : ''));
  lines.push('fingerprint: ' + r.fingerprint);
  lines.push('');
  for (const c of r.checks) lines.push(mark(c) + ' [' + c.level + '] ' + c.id + ' — ' + c.detail);
  lines.push('');
  lines.push(r.exit === 0 ? 'PASS' : (r.exit === 1 ? 'BLOCKED' : 'PASS with warnings'));
  return lines.join('\n');
}

async function runCheck() {
  const file = path.resolve(opt('manifest') || path.join(ROOT, 'mugendai.json'));
  const manifest = await loadJson(file);
  if (!manifest) throw new Error('manifest not found or not JSON: ' + file);
  // A manifest brings its own project: hashes and the lock resolve next to it,
  // not next to the installed CLI.
  const root = path.dirname(file);
  const lockPath = path.join(root, 'mugendai.lock.json');
  const lock = flag('update-lock') ? null : await loadJson(lockPath);
  const r = await checkProject({ root, manifest, lock });
  if (flag('update-lock')) {
    // Never rewrite the lock from a failed check: a malformed manifest would
    // replace real hashes with an empty set.
    if (r.ok) await writeFile(lockPath, JSON.stringify(makeLock(manifest, r.hashes), null, 2) + '\n', 'utf8');
    else console.error('lock not updated: check has blocking issues');
  }
  if (flag('json')) {
    console.log(JSON.stringify({ ok: r.ok, manifest: file, files: r.files, hashes: r.hashes, issues: r.issues, lock: !flag('update-lock') }, null, 2));
  } else {
    for (const i of r.issues) console.log((i.level === 'P0' ? 'FAIL' : 'WARN') + ' [' + i.code + '] ' + i.detail);
    console.log((r.ok ? 'OK' : 'FAILED') + ' — ' + r.files.length + ' file(s), ' + r.issues.length + ' issue(s)' + (flag('update-lock') ? ', lock updated' : ''));
  }
  return r;
}

try {
  if (cmd === 'version' || flag('version')) {
    console.log(VERSION);
  } else if (cmd === 'doctor') {
    const r = await doctor();
    const out = flag('redact') ? redact(r) : r;
    if (flag('log')) {
      // Logging is auxiliary: a blocked or read-only state directory must not
      // swallow the report the user asked for.
      try {
        const dir = path.join(os.homedir(), '.mugendai', 'logs');
        await mkdir(dir, { recursive: true });
        await appendFile(path.join(dir, 'doctor.jsonl'), JSON.stringify({ ts: new Date().toISOString(), fingerprint: out.fingerprint, exit: out.exit, checks: out.checks }) + '\n', 'utf8');
      } catch (e) {
        console.error('mugendai: log not written: ' + (e && e.message ? e.message : e));
      }
    }
    console.log(flag('json') ? JSON.stringify(out, null, 2) : human(out));
    process.exitCode = r.exit;
  } else if (cmd === 'check') {
    const r = await runCheck();
    process.exitCode = r.ok ? 0 : 1;
  } else if (cmd === 'evidence') {
    const r = await runCheck();
    const manifest = await loadJson(opt('manifest') || path.join(ROOT, 'mugendai.json'));
    const mh = crypto.createHash('sha256').update(JSON.stringify(manifest)).digest('hex');
    const dir = path.join(os.homedir(), '.mugendai', 'evidence');
    await mkdir(dir, { recursive: true });
    const rec = { schema: 'mugendai.evidence/1', ts: new Date().toISOString(), manifestHash: mh, ok: r.ok, files: r.files.length, issues: r.issues, node: process.version };
    await appendFile(path.join(dir, 'evidence.jsonl'), JSON.stringify(rec) + '\n', 'utf8');
    console.log('evidence written: ' + path.join(dir, 'evidence.jsonl') + (r.ok ? ' (ok)' : ' (has P0)'));
    process.exitCode = r.ok ? 0 : 1;
  } else if (cmd === 'feedback') {
    const r = await doctor();
    if (!flag('export')) { console.error('feedback: only --export is implemented (no network).'); process.exitCode = 2; }
    else { console.log(JSON.stringify(redact(r), null, 2)); }
  } else {
    console.error('usage: mugendai <doctor|check|evidence|feedback|version> [--json] [--redact] [--log] [--update-lock] [--manifest <file>]');
    process.exitCode = 64;
  }
} catch (e) {
  console.error('mugendai: ' + (e && e.message ? e.message : e));
  process.exitCode = 70;
}
