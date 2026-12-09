import test from 'node:test';
import assert from 'node:assert/strict';
import { execFile } from 'node:child_process';
import { promisify } from 'node:util';
import { mkdtemp, mkdir, writeFile, readFile, rm } from 'node:fs/promises';
import { existsSync } from 'node:fs';
import path from 'node:path';
import os from 'node:os';
import { fileURLToPath } from 'node:url';

// The CLI contract: documented exit codes and state directories. A user or a
// script depends on these, so they are pinned here rather than in prose.

const execFileAsync = promisify(execFile);
const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const CLI = path.join(ROOT, 'bin', 'mugendai.mjs');

async function cli(args, env = {}) {
  try {
    const { stdout, stderr } = await execFileAsync(process.execPath, [CLI, ...args], {
      env: { ...process.env, ...env }, windowsHide: true,
    });
    return { code: 0, stdout, stderr };
  } catch (e) {
    return { code: e.code, stdout: String(e.stdout || ''), stderr: String(e.stderr || '') };
  }
}

async function scratch() {
  const root = await mkdtemp(path.join(os.tmpdir(), 'mgd-cli-contract-'));
  const home = path.join(root, 'home');
  await mkdir(home, { recursive: true });
  return { root, home, env: { USERPROFILE: home, HOME: home } };
}

test('usage errors exit 64', async () => {
  const r = await cli(['nonsense-command'], (await scratch()).env);
  assert.equal(r.code, 64);
  assert.match(r.stderr, /usage:/);
});

test('an unreadable manifest exits 70', async () => {
  const s = await scratch();
  try {
    const r = await cli(['check', '--manifest', path.join(s.root, 'nope.json')], s.env);
    assert.equal(r.code, 70);
    assert.match(r.stderr, /manifest not found/);
  } finally {
    await rm(s.root, { recursive: true, force: true });
  }
});

test('an empty DSH home warns (exit 2) and a missing one blocks (exit 1)', async () => {
  const s = await scratch();
  try {
    const empty = path.join(s.root, 'empty');
    await mkdir(empty, { recursive: true });
    const warn = await cli(['doctor', '--json'], { ...s.env, DSH_HOME: empty });
    assert.equal(warn.code, 2, 'an empty home is not a blocker');
    assert.equal(JSON.parse(warn.stdout).exit, 2);

    const missing = await cli(['doctor', '--json'], { ...s.env, DSH_HOME: path.join(s.root, 'absent') });
    assert.equal(missing.code, 1);
    const report = JSON.parse(missing.stdout);
    assert.equal(report.checks.find((c) => c.id === 'dsh-home').ok, false);
  } finally {
    await rm(s.root, { recursive: true, force: true });
  }
});

test('a blocked log directory does not swallow the doctor report', async () => {
  const s = await scratch();
  try {
    const empty = path.join(s.root, 'empty');
    await mkdir(empty, { recursive: true });
    await mkdir(path.join(s.home, '.mugendai'), { recursive: true });
    await writeFile(path.join(s.home, '.mugendai', 'logs'), 'a file where the directory should be');

    const r = await cli(['doctor', '--log', '--json'], { ...s.env, DSH_HOME: empty });
    assert.equal(r.code, 2, 'the diagnostic exit code must survive a logging failure');
    assert.equal(JSON.parse(r.stdout).schema, 'mugendai.doctor/1');
    assert.match(r.stderr, /log not written/);
  } finally {
    await rm(s.root, { recursive: true, force: true });
  }
});

test('--log and evidence write only under the state directory', async () => {
  const s = await scratch();
  try {
    const empty = path.join(s.root, 'empty');
    await mkdir(empty, { recursive: true });
    const env = { ...s.env, DSH_HOME: empty };

    const logged = await cli(['doctor', '--log', '--json'], env);
    const logFile = path.join(s.home, '.mugendai', 'logs', 'doctor.jsonl');
    assert.ok(existsSync(logFile), 'doctor --log must write the state log');
    const line = JSON.parse((await readFile(logFile, 'utf8')).trim().split('\n').pop());
    assert.equal(line.exit, logged.code);
    assert.ok(!existsSync(path.join(ROOT, '.mugendai')), 'nothing may be written into the package');

    const evidence = await cli(['evidence'], env);
    assert.equal(evidence.code, 0);
    const evidenceFile = path.join(s.home, '.mugendai', 'evidence', 'evidence.jsonl');
    assert.ok(existsSync(evidenceFile));
    const rec = JSON.parse((await readFile(evidenceFile, 'utf8')).trim().split('\n').pop());
    assert.equal(rec.schema, 'mugendai.evidence/1');
  } finally {
    await rm(s.root, { recursive: true, force: true });
  }
});
