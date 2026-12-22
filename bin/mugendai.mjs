#!/usr/bin/env node
// mugendai — minimal kernel: probe + manifest/check + evidence + privacy-safe export.
// v0.2 scope: no plugin, no network, no profile writes.

import { doctor, redact } from '../lib/doctor.mjs';
import { loadJson } from '../lib/manifest.mjs';
import { checkProject, makeLock } from '../lib/check.mjs';
import { normalizeDigest, verifyArtifact } from '../lib/artifact.mjs';
import { assembleL4, humanL4 } from '../lib/l4.mjs';
import { validateReport } from '../methodology/conformance/lib.mjs';
import { existsSync, readFileSync } from 'node:fs';
import { appendFile, mkdir, mkdtemp, rm, writeFile } from 'node:fs/promises';
import { execFile } from 'node:child_process';
import { promisify } from 'node:util';
import path from 'node:path';
import os from 'node:os';
import crypto from 'node:crypto';
import { fileURLToPath } from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const argv = process.argv.slice(2);
const cmd = argv[0] || 'doctor';
const flag = (n) => argv.includes('--' + n);
// A flag parsed as a value is how "--manifest --json" ended up looking for a
// file named --json. A following token that is itself a flag means "no value".
const opt = (n, d = null) => {
  const i = argv.indexOf('--' + n);
  const value = i >= 0 ? argv[i + 1] : undefined;
  return value === undefined || value.startsWith('--') ? d : value;
};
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

async function runCheck({ silent = false } = {}) {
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
  if (!silent) {
    if (flag('json')) {
      console.log(JSON.stringify({ ok: r.ok, manifest: file, files: r.files, hashes: r.hashes, issues: r.issues, lockEnforced: !flag('update-lock') }, null, 2));
    } else {
      for (const i of r.issues) console.log((i.level === 'P0' ? 'FAIL' : 'WARN') + ' [' + i.code + '] ' + i.detail);
      console.log((r.ok ? 'OK' : 'FAILED') + ' — ' + r.files.length + ' file(s), ' + r.issues.length + ' issue(s)' + (flag('update-lock') ? ', lock updated' : ''));
    }
  }
  return r;
}

// --- L4: what an outside user runs to hand back evidence ----------------------
// Four steps, each reduced to a verdict and a redacted one-line detail. The
// report is the only artifact that leaves the machine, and the adapter stays
// optional: contract R2 makes adapters disposable.

const execFileAsync = promisify(execFile);

function l4Detail(checks) {
  const list = Array.isArray(checks) ? checks : [];
  const p0 = list.filter((c) => !c.ok && c.level === 'P0');
  const warnings = list.filter((c) => !c.ok && c.level !== 'P0');
  return { p0: p0.length, warnings: warnings.length, firstP0: p0.length ? p0[0].id + ': ' + p0[0].detail : null };
}

async function l4Integrity() {
  try {
    const r = await runCheck({ silent: true });
    const p0 = r.issues.filter((i) => i.level === 'P0');
    return {
      id: 'package-integrity',
      verdict: r.ok ? 'pass' : 'fail',
      exit: r.ok ? 0 : 1,
      detail: r.issues.length + ' issue(s) over ' + r.files.length + ' file(s)' + (p0.length ? ' — ' + p0[0].detail : ''),
      data: { issues: r.issues.length, p0: p0.length, files: r.files.length },
    };
  } catch (e) {
    return { id: 'package-integrity', verdict: 'fail', exit: null, detail: 'check could not run: ' + (e && e.message ? e.message : e), data: {} };
  }
}

async function l4EmptyHost() {
  let dir;
  try {
    dir = await mkdtemp(path.join(os.tmpdir(), 'mugendai-l4-'));
    // Inject both homes instead of rewriting the environment: the real state
    // directory must not be touched by a step that exists to test an empty host.
    const r = await doctor({ dshHome: dir, mugendaiHome: path.join(dir, 'state') });
    const d = l4Detail(r.checks);
    // An empty host must warn, not block: a P0 here means the tool punishes a
    // clean machine, which is a defect in the tool rather than in the host.
    const ok = d.p0 === 0 && (r.exit === 0 || r.exit === 2);
    return {
      id: 'empty-host',
      verdict: ok ? 'pass' : 'fail',
      exit: r.exit,
      detail: 'exit ' + r.exit + ', ' + d.p0 + ' P0, ' + d.warnings + ' warning(s)' + (d.firstP0 ? ' — ' + d.firstP0 : ''),
      data: { p0: d.p0, warnings: d.warnings },
    };
  } catch (e) {
    return { id: 'empty-host', verdict: 'fail', exit: null, detail: 'doctor could not run: ' + (e && e.message ? e.message : e), data: {} };
  } finally {
    if (dir) { try { await rm(dir, { recursive: true, force: true }); } catch {} }
  }
}

async function l4RealHost() {
  try {
    const r = await doctor();
    const red = redact(r);
    const d = l4Detail(red.checks);
    return {
      id: 'real-host',
      verdict: 'observe',
      exit: r.exit,
      detail: 'exit ' + r.exit + ', ' + d.p0 + ' P0, ' + d.warnings + ' warning(s)' + (d.firstP0 ? ' — ' + d.firstP0 : ''),
      data: { p0: d.p0, warnings: d.warnings, profiles: (red.dsh.profiles || []).length, fingerprint: red.fingerprint },
    };
  } catch (e) {
    return { id: 'real-host', verdict: 'observe', exit: null, detail: 'doctor could not run: ' + (e && e.message ? e.message : e), data: {} };
  }
}

async function l4Probe() {
  const adapter = path.join(ROOT, 'adapters', 'dsh', 'probe.mjs');
  // The adapter is disposable by contract: its absence is a gap the report can
  // show, not a failure of the install.
  if (!existsSync(adapter)) {
    return { id: 'adapter-probe', verdict: 'skipped', exit: null, detail: 'adapters/dsh is not installed', data: { adapter: false } };
  }
  const home = process.env.DSH_HOME || path.join(os.homedir(), '.dsh');
  try {
    const { stdout } = await execFileAsync(process.execPath, [adapter, '--home', home, '--redact'], {
      cwd: ROOT, timeout: 120000, maxBuffer: 64 * 1024 * 1024, windowsHide: true,
    });
    const doc = JSON.parse(stdout);
    // The whole report must satisfy the same validator the methodology uses, not
    // just the schema string: a conflict with drifted fields used to read as one
    // valid conflict and pass. Shape errors fail the step instead of being guessed.
    const errors = validateReport(doc);
    if (errors.length) {
      return {
        id: 'adapter-probe',
        verdict: 'fail',
        exit: null,
        detail: 'probe output does not match mugendai.conflict-report/1: ' + errors.slice(0, 3).join('; '),
        data: { schema: doc.schema || null, errors: errors.length },
      };
    }
    const conflicts = doc.conflicts.length;
    return { id: 'adapter-probe', verdict: 'pass', exit: 0, detail: conflicts + ' conflict(s), schema ' + (doc.schema || 'unknown'), data: { conflicts, schema: doc.schema || null } };
  } catch (e) {
    return { id: 'adapter-probe', verdict: 'fail', exit: null, detail: 'probe failed: ' + (e && e.message ? e.message : e), data: {} };
  }
}

async function runL4() {
  const steps = [await l4Integrity(), await l4EmptyHost(), await l4RealHost(), await l4Probe()];
  const report = assembleL4({
    version: VERSION,
    host: { platform: process.platform, arch: process.arch, node: process.version, cpus: os.cpus().length },
    steps,
  });
  console.log(flag('json') ? JSON.stringify(report, null, 2) : humanL4(report));
  return report;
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
  } else if (cmd === 'l4') {
    const report = await runL4();
    // 0 tool and host pass, 3 tool passes but the host has a P0, 1 a step failed.
    process.exitCode = report.summary.ok ? (report.summary.hostP0 > 0 ? 3 : 0) : 1;
  } else if (cmd === 'verify-artifact') {
    const file = opt('file');
    const expect = opt('expect');
    if (!file || !expect) {
      console.error('verify-artifact: --file <artifact> and --expect <sha256> are required');
      process.exitCode = 64;
    } else if (!normalizeDigest(expect)) {
      console.error('verify-artifact: --expect must be a 64-character hex sha256 digest');
      process.exitCode = 64;
    } else {
      try {
        const r = await verifyArtifact({ file: path.resolve(file), expect });
        console.log((r.ok ? 'OK' : 'MISMATCH') + ' — sha256 ' + r.actual);
        if (!r.ok) { console.error('expected ' + r.expected); process.exitCode = 1; }
      } catch (e) {
        console.error('verify-artifact: ' + (e && e.message ? e.message : e));
        // A missing/unreadable artifact is an I/O failure, not a digest mismatch.
        // Keep exit 1 meaning "the bytes are not the expected release".
        process.exitCode = 70;
      }
    }
  } else {
    console.error('usage: mugendai <doctor|check|evidence|feedback|l4|verify-artifact|version> [--json] [--redact] [--log] [--update-lock] [--manifest <file>]');
    process.exitCode = 64;
  }
} catch (e) {
  console.error('mugendai: ' + (e && e.message ? e.message : e));
  process.exitCode = 70;
}
