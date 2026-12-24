import test from 'node:test';
import assert from 'node:assert/strict';
import { execFile } from 'node:child_process';
import { promisify } from 'node:util';
import { mkdtemp, mkdir, writeFile, rm } from 'node:fs/promises';
import path from 'node:path';
import os from 'node:os';
import { fileURLToPath } from 'node:url';
import { doctor, redact } from '../lib/doctor.mjs';

// Regressions from the 2026-12-24 quota-funded diagnostic-mainline review
// (SCNet-Max): path redaction boundaries, probe argument validation, blank
// version values shadowing real ones, runtime-only fingerprint drift, replay
// command quoting, non-object manifests and the injected state-dir detail.

const execFileAsync = promisify(execFile);
const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const CLI = path.join(ROOT, 'bin', 'mugendai.mjs');
const PROBE = path.join(ROOT, 'adapters', 'dsh', 'probe.mjs');

async function scratch() { return mkdtemp(path.join(os.tmpdir(), 'mgd-friction-')); }
async function put(file, content) { await mkdir(path.dirname(file), { recursive: true }); await writeFile(file, content); }
function cleanEnv(extra = {}) { const env = { ...process.env, ...extra }; if (!('MUGENDAI_DSH_VERSION' in extra)) delete env.MUGENDAI_DSH_VERSION; return env; }
async function runCli(args, env) {
  try { const { stdout } = await execFileAsync(process.execPath, [CLI, ...args], { env, windowsHide: true }); return { code: 0, stdout }; }
  catch (e) { return { code: e.code, stdout: String(e.stdout || '') }; }
}
async function runProbe(home, extra = [], env) {
  const { stdout } = await execFileAsync(process.execPath, [PROBE, '--home', home, ...extra], { env: env || process.env, windowsHide: true });
  return JSON.parse(stdout);
}

test('redact replaces whole path components and scrubs other absolute POSIX paths', () => {
  const oldUp = process.env.USERPROFILE; const oldHome = process.env.HOME;
  process.env.USERPROFILE = '/home/al'; process.env.HOME = '/home/al';
  try {
    const out = redact({
      schema: 'mugendai.doctor/1', generatedAt: 'x', host: {}, fingerprint: 'f',
      dsh: { found: true, home: '/home/al/.dsh', profiles: [{ name: 'p', dshVersion: '1.2.3', dshVersionSource: null, depCount: 0, installed: 0, bundleCount: 3, bundles: ['/opt/shared/secret', '/home/alice/x', '/home/al/mine'], localSpecs: [] }], sessions: {}, skills: 0, workspaceCount: 0 },
      io: { tmp: true, home: true, encoding: 'utf-8' },
      checks: [{ id: 'note', level: 'P2', ok: false, detail: 'look at /opt/shared/secret and /home/alice/x and /home/al/mine and /home/al/.dsh/sub' }],
      exit: 2,
    });
    const blob = JSON.stringify(out);
    assert.ok(!blob.includes('/opt/shared/secret'), 'an absolute POSIX path must not survive --redact');
    assert.ok(!blob.includes('alice/x'), 'home must only match a whole path component, not /home/alice');
    assert.ok(blob.includes('~/mine'), 'a real child of home still becomes ~/-relative');
    assert.ok(blob.includes('<dsh>'), 'the dsh home must win over the shorter home replacement');
  } finally { process.env.USERPROFILE = oldUp; process.env.HOME = oldHome; }
});

test('probe --home without a value, or followed by a flag, is a usage error (64)', async () => {
  for (const args of [['--home'], ['--home', '--redact']]) {
    await assert.rejects(execFileAsync(process.execPath, [PROBE, ...args], { windowsHide: true }), (e) => e.code === 64, 'expected exit 64 for ' + JSON.stringify(args));
  }
});

test('a whitespace MUGENDAI_DSH_VERSION does not shadow a real runtime version', async () => {
  const home = await scratch();
  try {
    await put(path.join(home, 'profiles', 'alpha', 'package.json'), JSON.stringify({ name: 'alpha', dependencies: {}, dsh: { profile: { bundles: [] } } }));
    await put(path.join(home, 'dsh-runtimes', 'r', 'runtime.json'), JSON.stringify({ desktopVersion: '1.2.3' }));
    const env = cleanEnv({ DSH_HOME: home, USERPROFILE: path.dirname(home), HOME: path.dirname(home), MUGENDAI_DSH_VERSION: '   ' });
    const run = await runCli(['doctor', '--json'], env);
    const doc = JSON.parse(run.stdout);
    const check = doc.checks.find((c) => c.id === 'dsh-version');
    assert.match(check.detail, /1\.2\.3/, 'blank env must fall through to runtime.json');
    assert.equal(doc.dsh.profiles[0].dshVersion, '1.2.3');
    assert.match(doc.dsh.profiles[0].dshVersionSource, /runtime\.json/);
    const report = await runProbe(home, [], env);
    assert.equal(report.host.version, '1.2.3');
  } finally { await rm(home, { recursive: true, force: true }); }
});

test('a blank or non-string profile version does not shadow runtime.json', async () => {
  for (const bad of ['   ', 123]) {
    const home = await scratch();
    try {
      await put(path.join(home, 'profiles', 'alpha', 'package.json'), JSON.stringify({ name: 'alpha', dependencies: {}, dsh: { profile: { bundles: [] } } }));
      await put(path.join(home, 'profiles', 'alpha', 'node_modules', '@deepseek-ai', 'dsh', 'package.json'), JSON.stringify({ name: '@deepseek-ai/dsh', version: bad }));
      await put(path.join(home, 'dsh-runtimes', 'r', 'runtime.json'), JSON.stringify({ desktopVersion: '1.2.3' }));
      const env = cleanEnv({ DSH_HOME: home, USERPROFILE: path.dirname(home), HOME: path.dirname(home) });
      const doc = JSON.parse((await runCli(['doctor', '--json'], env)).stdout);
      assert.equal(doc.dsh.profiles[0].dshVersion, '1.2.3', 'invalid profile version ' + JSON.stringify(bad) + ' must fall through');
      assert.match(doc.checks.find((c) => c.id === 'dsh-version').detail, /1\.2\.3/);
      assert.equal((await runProbe(home, [], env)).host.version, '1.2.3');
    } finally { await rm(home, { recursive: true, force: true }); }
  }
});

test('the fingerprint includes a runtime-only host version', async () => {
  const a = await scratch(); const b = await scratch();
  try {
    await put(path.join(a, 'dsh-runtimes', 'r', 'runtime.json'), JSON.stringify({ desktopVersion: '1.0.0' }));
    await put(path.join(b, 'dsh-runtimes', 'r', 'runtime.json'), JSON.stringify({ desktopVersion: '2.0.0' }));
    const da = await doctor({ dshHome: a, mugendaiHome: path.join(a, 'state') });
    const db = await doctor({ dshHome: b, mugendaiHome: path.join(b, 'state') });
    assert.notEqual(da.fingerprint, db.fingerprint, 'two detected runtime versions must not share a fingerprint');
  } finally { await rm(a, { recursive: true, force: true }); await rm(b, { recursive: true, force: true }); }
});

test('probe evidence quotes path arguments that contain spaces', async () => {
  const root = await scratch();
  try {
    const home = path.join(root, 'home dir'); await mkdir(home, { recursive: true });
    const patch = path.join(root, 'patch dir', 'my patch.json'); await put(patch, '[]\n');
    const report = JSON.parse((await execFileAsync(process.execPath, [PROBE, '--home', home, '--patch', patch], { windowsHide: true })).stdout);
    const cmd = report.conflicts.map((c) => c.detection && c.detection.command).find(Boolean) || '';
    assert.ok(cmd.includes('"' + home + '"'), 'the home path must be quoted in: ' + cmd);
    assert.ok(cmd.includes('"' + patch + '"'), 'the patch path must be quoted in: ' + cmd);
  } finally { await rm(root, { recursive: true, force: true }); }
});

test('non-object manifests and non-object dependencies are handled as malformed, not as data', async () => {
  const home = await scratch();
  try {
    await put(path.join(home, 'profiles', 'alpha', 'package.json'), '[]');
    const env = cleanEnv({ DSH_HOME: home, USERPROFILE: path.dirname(home), HOME: path.dirname(home) });
    const doc = JSON.parse((await runCli(['doctor', '--json'], env)).stdout);
    assert.equal(doc.dsh.profiles[0].unreadable, true);
    assert.ok(doc.checks.some((c) => c.id === 'profile-manifest:alpha' && c.ok === false), 'an array manifest must be reported unreadable');
    const report = await runProbe(home, [], env);
    assert.ok(report.conflicts.some((c) => c.id === 'profile-manifest-unreadable'));
  } finally { await rm(home, { recursive: true, force: true }); }
  const home2 = await scratch();
  try {
    await put(path.join(home2, 'profiles', 'alpha', 'package.json'), JSON.stringify({ name: 'alpha', dependencies: 'oops', dsh: { profile: { bundles: [] } } }));
    const env = cleanEnv({ DSH_HOME: home2, USERPROFILE: path.dirname(home2), HOME: path.dirname(home2) });
    const doc = JSON.parse((await runCli(['doctor', '--json'], env)).stdout);
    assert.equal(doc.dsh.profiles[0].depCount, 0, 'a string dependencies field must not be iterated as characters');
  } finally { await rm(home2, { recursive: true, force: true }); }
});

test('the state-dir warning names the injected directory, not ~/.mugendai', async () => {
  const home = await scratch();
  try {
    const blocked = path.join(home, 'state-is-a-file'); await writeFile(blocked, 'x');
    const doc = await doctor({ dshHome: home, mugendaiHome: blocked });
    const state = doc.checks.find((c) => c.id === 'state-dir');
    assert.equal(state.ok, false);
    assert.ok(state.detail.includes(blocked), 'detail should name the path that was actually tested: ' + state.detail);
  } finally { await rm(home, { recursive: true, force: true }); }
});
