import test from 'node:test';
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { cpSync, mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

// A probe that prints the wrong shape used to be read as "zero conflicts,
// passed". The shape is the only thing l4 can check about the adapter, so a
// drifted report must fail the step.

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');

test('an adapter report with the wrong schema fails the probe step', () => {
  const tmp = mkdtempSync(path.join(tmpdir(), 'mugendai-adapter-'));
  try {
    for (const rel of ['bin', 'lib', 'adapters', 'methodology']) {
      cpSync(path.join(ROOT, rel), path.join(tmp, rel), { recursive: true });
    }
    for (const rel of ['mugendai.json', 'mugendai.lock.json', 'package.json']) {
      cpSync(path.join(ROOT, rel), path.join(tmp, rel));
    }
    writeFileSync(
      path.join(tmp, 'adapters', 'dsh', 'probe.mjs'),
      'console.log(JSON.stringify({ schema: "mugendai.conflict-report/0", conflicts: [] }));\n',
    );
    const home = path.join(tmp, 'home');
    const dsh = path.join(tmp, 'dsh');
    mkdirSync(home, { recursive: true });
    mkdirSync(dsh, { recursive: true });
    let failure;
    try {
      execFileSync(process.execPath, [path.join(tmp, 'bin', 'mugendai.mjs'), 'l4', '--json'], {
        cwd: tmp,
        encoding: 'utf8',
        timeout: 120000,
        env: { ...process.env, DSH_HOME: dsh, USERPROFILE: home, HOME: home },
      });
    } catch (e) {
      failure = e;
    }
    assert.ok(failure, 'a schema-drifted adapter report must not exit 0');
    const report = JSON.parse(String(failure.stdout));
    const probe = report.steps.find((s) => s.id === 'adapter-probe');
    assert.equal(probe.verdict, 'fail');
    assert.match(probe.detail, /mugendai\.conflict-report\/1/);
  } finally {
    rmSync(tmp, { recursive: true, force: true });
  }
});

test('a report with the right schema string but a drifted conflict field still fails', () => {
  const tmp = mkdtempSync(path.join(tmpdir(), 'mugendai-adapter-'));
  try {
    for (const rel of ['bin', 'lib', 'adapters', 'methodology']) {
      cpSync(path.join(ROOT, rel), path.join(tmp, rel), { recursive: true });
    }
    for (const rel of ['mugendai.json', 'mugendai.lock.json', 'package.json']) {
      cpSync(path.join(ROOT, rel), path.join(tmp, rel));
    }
    writeFileSync(
      path.join(tmp, 'adapters', 'dsh', 'probe.mjs'),
      'console.log(JSON.stringify({ schema: "mugendai.conflict-report/1", conflicts: [{}] }));\n',
    );
    const home = path.join(tmp, 'home');
    const dsh = path.join(tmp, 'dsh');
    mkdirSync(home, { recursive: true });
    mkdirSync(dsh, { recursive: true });
    let failure;
    try {
      execFileSync(process.execPath, [path.join(tmp, 'bin', 'mugendai.mjs'), 'l4', '--json'], {
        cwd: tmp,
        encoding: 'utf8',
        timeout: 120000,
        env: { ...process.env, DSH_HOME: dsh, USERPROFILE: home, HOME: home },
      });
    } catch (e) {
      failure = e;
    }
    assert.ok(failure, 'a conflict with drifted fields must not be read as a conflict count');
    const report = JSON.parse(String(failure.stdout));
    const probe = report.steps.find((s) => s.id === 'adapter-probe');
    assert.equal(probe.verdict, 'fail');
    assert.match(probe.detail, /mugendai\.conflict-report\/1/);
  } finally {
    rmSync(tmp, { recursive: true, force: true });
  }
});
