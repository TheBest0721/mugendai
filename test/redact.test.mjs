import test from 'node:test';
import assert from 'node:assert/strict';
import { execFile } from 'node:child_process';
import { promisify } from 'node:util';
import { mkdtemp, mkdir, writeFile, rm } from 'node:fs/promises';
import path from 'node:path';
import os from 'node:os';
import { fileURLToPath } from 'node:url';

// --redact and feedback --export are the only ways a report leaves the machine.
// They must hide the home directory, absolute paths (even ones with spaces) and
// must never pull credential material into the output.

const execFileAsync = promisify(execFile);
const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const CLI = path.join(ROOT, 'bin', 'mugendai.mjs');
const CANARY = 'CANARY-TOKEN-9f3a';

async function run(args, env) {
  try {
    const { stdout } = await execFileAsync(process.execPath, [CLI, ...args], { env, windowsHide: true });
    return { code: 0, stdout };
  } catch (e) {
    return { code: e.code, stdout: String(e.stdout || '') };
  }
}

async function fixture() {
  const root = await mkdtemp(path.join(os.tmpdir(), 'mgd-redact-'));
  const dsh = path.join(root, 'dsh');
  const home = path.join(root, 'home');
  await mkdir(path.join(dsh, 'profiles', 'alpha'), { recursive: true });
  await mkdir(home, { recursive: true });
  await writeFile(path.join(dsh, 'profiles', 'alpha', 'package.json'), JSON.stringify({
    name: 'alpha',
    dependencies: { spaced: 'file:D:\\Secret Folder\\my pkg', inside: 'file:' + path.join(home, 'pkg') },
    dsh: { profile: { bundles: [] } },
  }));
  await writeFile(path.join(dsh, '.credentials.yaml'), 'token: ' + CANARY + '\n');
  await writeFile(path.join(dsh, 'profiles', 'alpha', '.credentials.yaml'), 'key: ' + CANARY + '\n');
  const env = { ...process.env, DSH_HOME: dsh, USERPROFILE: home, HOME: home };
  delete env.MUGENDAI_DSH_VERSION;
  return { root, dsh, home, env };
}

test('redacted output hides homes and absolute paths with spaces', async () => {
  const f = await fixture();
  try {
    const raw = await run(['doctor', '--json'], f.env);
    assert.ok(raw.stdout.includes('Secret Folder'), 'fixture must contain the path before redaction');

    const redacted = await run(['doctor', '--json', '--redact'], f.env);
    assert.equal(redacted.code, raw.code);
    for (const needle of ['Secret Folder', 'Secret', os.userInfo().username, os.homedir(), f.home, CANARY]) {
      assert.ok(!redacted.stdout.includes(needle), 'redacted output leaked ' + JSON.stringify(needle));
    }
    const parsed = JSON.parse(redacted.stdout);
    assert.ok(parsed.checks.some((c) => c.id === 'dsh-home' && c.ok === true), 'redaction must keep the checks');
  } finally {
    await rm(f.root, { recursive: true, force: true });
  }
});

test('feedback --export never contains credential material', async () => {
  const f = await fixture();
  try {
    const exported = await run(['feedback', '--export'], f.env);
    assert.equal(exported.code, 0);
    assert.ok(!exported.stdout.includes(CANARY), 'credentials must never reach the export');
    assert.ok(!exported.stdout.includes('Secret Folder'));
    assert.ok(JSON.parse(exported.stdout).schema, 'export must stay valid JSON');
  } finally {
    await rm(f.root, { recursive: true, force: true });
  }
});
