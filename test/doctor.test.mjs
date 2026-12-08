import test from 'node:test';
import assert from 'node:assert/strict';
import { execFile } from 'node:child_process';
import { promisify } from 'node:util';
import { mkdtemp, rm } from 'node:fs/promises';
import path from 'node:path';
import os from 'node:os';
import { fileURLToPath } from 'node:url';

const execFileAsync = promisify(execFile);
const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const CLI = path.join(ROOT, 'bin', 'mugendai.mjs');

test('doctor blocks when DSH_HOME is missing', async () => {
  const home = await mkdtemp(path.join(os.tmpdir(), 'mgd-home-'));
  const dsh = path.join(home, 'no-such-dsh');
  try {
    let error = null;
    try {
      await execFileAsync(process.execPath, [CLI, 'doctor', '--json'], {
        env: { ...process.env, DSH_HOME: dsh, USERPROFILE: home, HOME: home },
        windowsHide: true,
      });
    } catch (e) {
      error = e;
    }
    assert.ok(error, 'doctor should exit non-zero');
    assert.equal(error.code, 1);
    const report = JSON.parse(error.stdout);
    const check = report.checks.find((c) => c.id === 'dsh-home');
    assert.equal(check.level, 'P0');
    assert.equal(check.ok, false);
  } finally {
    await rm(home, { recursive: true, force: true });
  }
});
