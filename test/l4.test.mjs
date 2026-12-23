import test from 'node:test';
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { mkdirSync, mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { assembleL4, humanL4, scrub, SCHEMA } from '../lib/l4.mjs';

// The report is the only artifact that leaves an outside user's machine, so the
// tests guard both halves: what a verdict means, and what must never appear.

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');

const step = (id, verdict, detail = '', extra = {}) => ({ id, verdict, detail, ...extra });
const four = (overrides = {}) => [
  step('package-integrity', 'pass', '0 issue(s) over 16 file(s)', { exit: 0 }),
  step('empty-host', 'pass', 'exit 2, 0 P0, 2 warning(s)', { exit: 2, data: { p0: 0, warnings: 2 } }),
  step('real-host', 'observe', 'exit 2, 0 P0, 2 warning(s)', { exit: 2, data: { p0: 0, warnings: 2 } }),
  step('adapter-probe', 'pass', '1 conflict(s)', { exit: 0, data: { conflicts: 1 } }),
].map((s) => (overrides[s.id] ? { ...s, ...overrides[s.id] } : s));

test('a clean run passes and keeps the steps in a fixed order', () => {
  const report = assembleL4({ version: '9.9.9', host: { platform: 'win32' }, steps: four() });
  assert.equal(report.schema, SCHEMA);
  assert.deepEqual(report.steps.map((s) => s.id), ['package-integrity', 'empty-host', 'real-host', 'adapter-probe']);
  assert.equal(report.summary.ok, true);
  assert.deepEqual(report.summary.failed, []);
  assert.deepEqual(report.summary.observed, ['real-host']);
});

test('a host with a P0 is a qualified pass, not a plain one', () => {
  const report = assembleL4({ version: '9.9.9', steps: four({ 'real-host': { data: { p0: 2 } } }) });
  assert.equal(report.summary.ok, true);
  assert.equal(report.summary.status, 'pass-with-host-p0');
  assert.equal(report.summary.hostP0, 2);
  assert.match(humanL4(report), /PASS \(host: 2 P0\)/);
  assert.match(humanL4(report), /Exit code is 3/);
});

test('a failed step outranks a host P0', () => {
  const report = assembleL4({
    version: '9.9.9',
    steps: four({ 'real-host': { data: { p0: 1 } }, 'package-integrity': { verdict: 'fail', exit: 1 } }),
  });
  assert.equal(report.summary.status, 'fail');
  assert.equal(report.summary.ok, false);
});

test('a failed step blocks the report', () => {
  const report = assembleL4({ version: '9.9.9', steps: four({ 'package-integrity': { verdict: 'fail', exit: 1 } }) });
  assert.equal(report.summary.ok, false);
  assert.deepEqual(report.summary.failed, ['package-integrity']);
});

test('a missing adapter is a gap, not a failure', () => {
  const report = assembleL4({ version: '9.9.9', steps: four({ 'adapter-probe': { verdict: 'skipped', detail: 'adapters/dsh is not installed' } }) });
  assert.equal(report.summary.ok, true);
  assert.deepEqual(report.summary.skipped, ['adapter-probe']);
});

test('a step that never reported is a gap, never a pass', () => {
  const report = assembleL4({ version: '9.9.9', steps: [step('package-integrity', 'pass'), step('empty-host', 'pass')] });
  assert.deepEqual(report.summary.skipped, ['real-host', 'adapter-probe']);
  assert.equal(report.steps.find((s) => s.id === 'real-host').detail, 'step not reported');
});

test('an unknown step or verdict is rejected instead of silently reported', () => {
  assert.throws(() => assembleL4({ version: '9.9.9', steps: [step('invented', 'pass')] }), /unknown step id/);
  assert.throws(() => assembleL4({ version: '9.9.9', steps: [step('real-host', 'fine')] }), /no valid verdict/);
  assert.throws(() => assembleL4({ version: '9.9.9', steps: [step('real-host', 'pass'), step('real-host', 'pass')] }), /duplicate step id/);
  assert.throws(() => assembleL4({ steps: four() }), /version is required/);
});

test('scrub removes home paths and drive-letter paths', () => {
  const text = scrub('failed at C:\\Users\\alice\\proj and /home/alice/x, then /Users/alice/y');
  assert.equal(text.includes('alice'), false);
  assert.equal(text.includes('C:\\Users'), false);
  assert.ok(text.includes('<path>'));
});

test('scrub keeps a long detail bounded', () => {
  const text = scrub('x'.repeat(400), { max: 40 });
  assert.equal(text.length, 40);
  assert.ok(text.endsWith('\u2026'));
});

test('the human view states the result and the next step', () => {
  const out = humanL4(assembleL4({ version: '9.9.9', host: { platform: 'win32', node: 'v22.0.0' }, steps: four() }));
  assert.match(out, /RESULT: PASS/);
  assert.match(out, /--json/);
});

test('the CLI produces a clean, redacted report in an isolated home', () => {
  const tmp = mkdtempSync(path.join(tmpdir(), 'mugendai-l4-test-'));
  try {
    const dsh = path.join(tmp, 'dsh');
    const home = path.join(tmp, 'home');
    mkdirSync(dsh, { recursive: true });
    mkdirSync(home, { recursive: true });
    // USERPROFILE/HOME keep the state-dir probe out of the real ~/.mugendai.
    const out = execFileSync(process.execPath, [path.join(ROOT, 'bin', 'mugendai.mjs'), 'l4', '--json'], {
      cwd: ROOT,
      encoding: 'utf8',
      timeout: 120000,
      env: { ...process.env, DSH_HOME: dsh, USERPROFILE: home, HOME: home },
    });
    const report = JSON.parse(out);
    assert.equal(report.schema, SCHEMA);
    assert.equal(report.summary.ok, true, 'steps: ' + JSON.stringify(report.steps));
    assert.equal(report.steps.find((s) => s.id === 'package-integrity').verdict, 'pass');
    assert.equal(report.steps.find((s) => s.id === 'empty-host').verdict, 'pass');
    assert.equal(out.includes(tmp), false, 'the report must not carry an absolute path');
    assert.equal(out.includes(os.userInfo().username), false, 'the report must not carry the username');
  } finally {
    rmSync(tmp, { recursive: true, force: true });
  }
});

test('the CLI exits 3 when the tool passes but the host has a P0', () => {
  const tmp = mkdtempSync(path.join(tmpdir(), 'mugendai-l4-p0-'));
  try {
    const home = path.join(tmp, 'home');
    mkdirSync(home, { recursive: true });
    const missingHome = path.join(tmp, 'no-such-dsh');
    let failure;
    try {
      execFileSync(process.execPath, [path.join(ROOT, 'bin', 'mugendai.mjs'), 'l4'], {
        cwd: ROOT,
        encoding: 'utf8',
        timeout: 120000,
        env: { ...process.env, DSH_HOME: missingHome, USERPROFILE: home, HOME: home },
      });
    } catch (e) {
      failure = e;
    }
    assert.ok(failure, 'a missing DSH home must not exit 0');
    assert.equal(failure.status, 3);
    assert.match(String(failure.stdout), /RESULT: PASS \(host: 1 P0\)/);
  } finally {
    rmSync(tmp, { recursive: true, force: true });
  }
});

test('summary exposes warning and conflict counts and the human PASS is qualified', () => {
  const report = assembleL4({ version: '9.9.9', steps: four() });
  assert.equal(report.summary.warnings, 2);
  assert.equal(report.summary.conflicts, 1);
  const out = humanL4(report);
  assert.match(out, /RESULT: PASS[^\n]*2 warning\(s\), 1 conflict\(s\)/);
  assert.match(out, /not a clean bill/i);
});

test('summary counts are null when a step did not report them, never a fabricated zero', () => {
  const report = assembleL4({ version: '9.9.9', steps: four({
    'real-host': { data: { p0: 0 } },
    'adapter-probe': { data: { schema: 'mugendai.conflict-report/1' } },
  }) });
  assert.equal(report.summary.warnings, null);
  assert.equal(report.summary.conflicts, null);
  assert.match(humanL4(report), /warnings unknown, conflicts unknown/);
});

test('a reported zero stays zero, not null', () => {
  const report = assembleL4({ version: '9.9.9', steps: four({
    'real-host': { data: { p0: 0, warnings: 0 } },
    'adapter-probe': { data: { conflicts: 0 } },
  }) });
  assert.equal(report.summary.warnings, 0);
  assert.equal(report.summary.conflicts, 0);
  assert.match(humanL4(report), /0 warning\(s\), 0 conflict\(s\)/);
});

test('humanL4 derives counts for a pre-0.8.5 report that lacks summary counts', () => {
  const report = assembleL4({ version: '9.9.9', steps: four({
    'real-host': { data: { p0: 0, warnings: 3 } },
    'adapter-probe': { data: { conflicts: 2 } },
  }) });
  delete report.summary.warnings;
  delete report.summary.conflicts;
  assert.match(humanL4(report), /3 warning\(s\), 2 conflict\(s\)/);
});

test('a malformed summary count is reported as unknown instead of becoming zero', () => {
  const report = assembleL4({ version: '9.9.9', steps: four() });
  report.summary.warnings = 'lots';
  report.summary.conflicts = -1;
  assert.match(humanL4(report), /warnings unknown, conflicts unknown/);
});

test('a failed report still shows its warning and conflict counts', () => {
  const report = assembleL4({
    version: '9.9.9',
    steps: four({
      'package-integrity': { verdict: 'fail', exit: 1 },
      'real-host': { data: { p0: 0, warnings: 5 } },
      'adapter-probe': { data: { conflicts: 2 } },
    }),
  });
  assert.equal(report.summary.ok, false);
  assert.match(humanL4(report), /RESULT: FAIL[^\n]*5 warning\(s\), 2 conflict\(s\)/);
});
