import test from 'node:test';
import assert from 'node:assert/strict';
import { execFile } from 'node:child_process';
import { promisify } from 'node:util';
import { mkdtemp, mkdir, writeFile, readFile, rm } from 'node:fs/promises';
import path from 'node:path';
import os from 'node:os';
import { fileURLToPath } from 'node:url';

// --manifest must treat the target directory as its own project: hashes and the
// lock belong next to that manifest, never next to the installed CLI.

const execFileAsync = promisify(execFile);
const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const CLI = path.join(ROOT, 'bin', 'mugendai.mjs');

async function cli(args, env = {}) {
  try {
    const { stdout } = await execFileAsync(process.execPath, [CLI, ...args], {
      env: { ...process.env, ...env }, windowsHide: true,
    });
    return { code: 0, stdout };
  } catch (e) {
    return { code: e.code, stdout: String(e.stdout || ''), stderr: String(e.stderr || '') };
  }
}

async function project() {
  const root = await mkdtemp(path.join(os.tmpdir(), 'mgd-cli-'));
  await mkdir(path.join(root, 'lib'), { recursive: true });
  await writeFile(path.join(root, 'lib', 'a.mjs'), 'export const a = 1;\n');
  await writeFile(path.join(root, 'mugendai.json'), JSON.stringify({
    schema: 'mugendai.manifest/1',
    name: 'demo',
    version: '1.0.0',
    contract: 'mugendai.contract/1',
    modules: [{
      id: 'demo', entry: 'lib/a.mjs', files: ['lib/a.mjs'], evidenceLevel: 'L1',
      checks: ['node --check lib/a.mjs'], capabilities: { read: ['.'], write: [], exec: [], net: [] },
    }],
  }, null, 2));
  return root;
}

test('--update-lock refuses to overwrite a good lock from a broken manifest', async () => {
  const root = await project();
  try {
    const manifest = path.join(root, 'mugendai.json');
    await cli(['check', '--manifest', manifest, '--update-lock']);
    const lockPath = path.join(root, 'mugendai.lock.json');
    const before = await readFile(lockPath, 'utf8');

    const broken = JSON.parse(before ? await readFile(manifest, 'utf8') : '{}');
    broken.modules[0].entry = '../escape.mjs';
    await writeFile(manifest, JSON.stringify(broken, null, 2));

    const r = await cli(['check', '--manifest', manifest, '--update-lock']);
    assert.equal(r.code, 1);
    assert.match(r.stderr, /lock not updated/);
    assert.equal(await readFile(lockPath, 'utf8'), before, 'a failed check must not rewrite the lock');
  } finally {
    await rm(root, { recursive: true, force: true });
  }
});

test('--manifest hashes and locks the manifest directory, not the CLI directory', async () => {
  const root = await project();
  const repoLock = path.join(ROOT, 'mugendai.lock.json');
  const repoLockBefore = await readFile(repoLock, 'utf8');
  try {
    const manifest = path.join(root, 'mugendai.json');
    const updated = await cli(['check', '--manifest', manifest, '--update-lock', '--json']);
    assert.equal(updated.code, 0, updated.stderr);
    const lock = JSON.parse(await readFile(path.join(root, 'mugendai.lock.json'), 'utf8'));
    assert.equal(lock.name, 'demo');
    assert.ok(lock.hashes['lib/a.mjs']);

    const again = await cli(['check', '--manifest', manifest, '--json']);
    assert.equal(again.code, 0, again.stdout);
    assert.deepEqual(JSON.parse(again.stdout).issues, []);

    assert.equal(await readFile(repoLock, 'utf8'), repoLockBefore, 'the installed package lock must not be rewritten');

    await writeFile(path.join(root, 'lib', 'a.mjs'), 'export const a = 2;\n');
    const broken = await cli(['check', '--manifest', manifest]);
    assert.equal(broken.code, 1);
    assert.match(broken.stdout, /hash-mismatch/);
  } finally {
    await rm(root, { recursive: true, force: true });
  }
});
