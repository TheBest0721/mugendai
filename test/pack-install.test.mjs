import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtemp, mkdir, writeFile, rm, readFile } from 'node:fs/promises';
import { existsSync } from 'node:fs';
import { execFileSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import path from 'node:path';
import os from 'node:os';
import { fileURLToPath } from 'node:url';

// The published tarball must be self-contained: a user who installs it into an
// empty directory has to be able to run doctor, check and the DSH adapter probe.
// Without this test the files whitelist can silently drop the manifest again.

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const isWin = process.platform === 'win32';
const COMSPEC = process.env.ComSpec || 'C:\\Windows\\System32\\cmd.exe';

function shell(cmdline, cwd, env = process.env) {
  if (isWin) {
    // windowsVerbatimArguments keeps Node from re-quoting the command line, which
    // breaks as soon as the repository lives under a path with spaces or CJK.
    return execFileSync(COMSPEC, ['/d', '/s', '/c', cmdline], {
      cwd, env, encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'], timeout: 120000, windowsVerbatimArguments: true,
    });
  }
  return execFileSync('/bin/sh', ['-c', cmdline], { cwd, env, encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'], timeout: 120000 });
}

function runNode(script, args, opts = {}) {
  try {
    const stdout = execFileSync(process.execPath, [script, ...args], {
      cwd: opts.cwd || ROOT, env: opts.env || process.env, encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'], timeout: 60000,
    });
    return { exit: 0, stdout, stderr: '' };
  } catch (e) {
    return { exit: e.status ?? -1, stdout: String(e.stdout || ''), stderr: String(e.stderr || '') };
  }
}

const pkg = JSON.parse(await readFile(path.join(ROOT, 'package.json'), 'utf8'));

// A username is only a leak when it sits inside a path. On CI the account is
// "runner", an ordinary English word that appears in the shipped docs, so a
// substring test fails on a clean package; "/home/runner/.dsh" and
// "C:\Users\runner\..." still match.
const usernameInPath = (text, username) => {
  if (!username) return false;
  const quoted = username.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  return new RegExp('(?:^|[\\\\/])' + quoted + '(?=$|[\\\\/])', 'i').test(text);
};

// Home-directory and drive-letter prefixes leak whoever built the tarball, and
// unlike the account name they stay meaningful when someone else runs the tests.
const WINDOWS_ABSOLUTE = /[A-Za-z]:\\[A-Za-z0-9_. -]{2,}\\/;
const HOME_PATH = /(?<![\w:/])\/(?:home|Users)\/[^/\s"']+/;

function findLeaks(text, username) {
  const labels = [];
  if (WINDOWS_ABSOLUTE.test(text)) labels.push('absolute path');
  if (HOME_PATH.test(text)) labels.push('home path');
  if (usernameInPath(text, username)) labels.push('username');
  return labels;
}

test('published tarball is self-contained', async (t) => {
  const tmp = await mkdtemp(path.join(os.tmpdir(), 'mgd-pack-'));
  const home = path.join(tmp, 'home');
  const fixtures = path.join(tmp, 'fixtures');
  await mkdir(home, { recursive: true });
  await mkdir(path.join(fixtures, 'empty'), { recursive: true });
  const env = { ...process.env, USERPROFILE: home, HOME: home, DSH_HOME: path.join(fixtures, 'empty') };
  delete env.MUGENDAI_DSH_VERSION;

  try {
    let packJson;
    try {
      const out = shell('npm pack --json --pack-destination "' + tmp + '"', ROOT, env);
      packJson = JSON.parse(out)[0];
    } catch (e) {
      const err = String((e && (e.stderr || e.message)) || '');
      if (e && e.code === 'ENOENT') return t.skip('npm not available');
      throw new Error('npm pack failed: ' + err.slice(0, 500));
    }

    const packed = new Set(packJson.files.map((f) => f.path));
    for (const rel of ['mugendai.json', 'mugendai.lock.json', 'bin/mugendai.mjs', 'adapters/dsh/probe.mjs', 'methodology/METHODOLOGY.md']) {
      assert.ok(packed.has(rel), 'tarball must contain ' + rel);
    }
    assert.ok(packed.has('scripts/version-check.mjs'), 'the version check must ship, or npm run version:check is broken for installers');
    assert.ok(![...packed].some((p) => p.startsWith('test/')), 'tests must not ship');
    assert.ok(!packed.has('AGENTS.md'), 'agent instructions with local paths must not ship');

    const tgz = path.join(tmp, packJson.filename);
    const app = path.join(tmp, 'app');
    try {
      shell('npm install --prefix app "' + tgz + '" --no-audit --no-fund --loglevel=error', tmp, env);
    } catch (e) {
      throw new Error('npm install of the tarball failed: ' + String((e && (e.stderr || e.message)) || '').slice(0, 500));
    }

    const installed = path.join(app, 'node_modules', 'mugendai');
    const bin = path.join(installed, 'bin', 'mugendai.mjs');
    assert.ok(existsSync(path.join(installed, 'mugendai.json')), 'installed package must ship the manifest');

    // The no-npm path: Node + tar are enough. npm pack's tarball has package/ at its root.
    const extracted = path.join(tmp, 'extracted');
    await mkdir(extracted, { recursive: true });
    try {
      execFileSync('tar', ['-xzf', tgz, '-C', extracted], { encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'], timeout: 60000 });
    } catch (e) {
      throw new Error('tar extraction of the tarball failed: ' + String((e && (e.stderr || e.message)) || '').slice(0, 500));
    }
    const bare = path.join(extracted, 'package');
    const bareBin = path.join(bare, 'bin', 'mugendai.mjs');
    assert.ok(existsSync(bareBin), 'the tarball must extract to package/bin/mugendai.mjs');
    assert.ok(existsSync(path.join(bare, 'mugendai.json')), 'the extracted package must ship its manifest without npm install');
    const bareVersion = runNode(bareBin, ['version'], { env });
    assert.equal(bareVersion.exit, 0);
    assert.equal(bareVersion.stdout.trim(), pkg.version);
    const digest = createHash('sha256').update(await readFile(tgz)).digest('hex');
    const bareVerify = runNode(bareBin, ['verify-artifact', '--file', tgz, '--expect', digest], { env });
    assert.equal(bareVerify.exit, 0, 'verify-artifact must run from a tar-extracted package: ' + (bareVerify.stderr || bareVerify.stdout).slice(0, 400));
    assert.match(bareVerify.stdout, /^OK/);
    const bareCheck = runNode(bareBin, ['check', '--json'], { env });
    assert.equal(bareCheck.exit, 0, 'check must run from a tar-extracted package without npm: ' + (bareCheck.stderr || bareCheck.stdout).slice(0, 400));
    assert.deepEqual(JSON.parse(bareCheck.stdout).issues, []);
    const bareL4 = runNode(bareBin, ['l4', '--json'], { env });
    assert.equal(bareL4.exit, 0, 'l4 must run from a tar-extracted package: ' + (bareL4.stderr || bareL4.stdout).slice(0, 400));
    const bareReport = JSON.parse(bareL4.stdout);
    assert.ok(Number.isInteger(bareReport.summary.warnings), 'l4 summary must expose warnings as a count');
    assert.ok(Number.isInteger(bareReport.summary.conflicts), 'l4 summary must expose conflicts as a count');
    const { readdirSync, readFileSync } = await import('node:fs');
    const offenders = [];
    const walk = (dir) => {
      for (const entry of readdirSync(dir, { withFileTypes: true })) {
        const next = path.join(dir, entry.name);
        if (entry.isDirectory()) { walk(next); continue; }
        if (entry.name.endsWith('.tgz')) continue;
        const text = readFileSync(next, 'utf8');
        // A lone "d:\s" in source is a regex escape, not a path; findLeaks accepts
        // a drive letter only when it is followed by two or more path characters.
        const labels = findLeaks(text, os.userInfo().username);
        if (labels.length) offenders.push(path.relative(installed, next) + ' (' + labels.join(', ') + ')');
      }
    };
    walk(installed);
    assert.deepEqual(offenders, [], 'the package must not carry local paths or usernames');


    const version = runNode(bin, ['version'], { env });
    assert.equal(version.exit, 0);
    assert.equal(version.stdout.trim(), pkg.version);

    const docEmpty = runNode(bin, ['doctor', '--json'], { env });
    assert.equal(docEmpty.exit, 2, 'empty DSH home is a warning, not a pass: ' + docEmpty.stdout.slice(0, 300));
    assert.equal(JSON.parse(docEmpty.stdout).schema, 'mugendai.doctor/1');

    const missing = runNode(bin, ['doctor', '--json'], { env: { ...env, DSH_HOME: path.join(fixtures, 'absent') } });
    assert.equal(missing.exit, 1, 'missing DSH home must block');

    const check = runNode(bin, ['check', '--json'], { env });
    assert.equal(check.exit, 0, 'check must run from the installed package: ' + (check.stderr || check.stdout).slice(0, 400));
    assert.deepEqual(JSON.parse(check.stdout).issues, []);

    // Adapter probe from the installed tree, against a host fixture with one of each conflict.
    const fixture = path.join(fixtures, 'conflict');
    await mkdir(path.join(fixture, 'profiles', 'alpha', 'archive'), { recursive: true });
    await mkdir(path.join(fixture, 'profiles', 'beta'), { recursive: true });
    await mkdir(path.join(fixture, 'sessions', 's1'), { recursive: true });
    await writeFile(path.join(fixture, 'profiles', 'alpha', 'package.json'), JSON.stringify({
      name: 'alpha',
      dependencies: { 'pkg-missing': 'file:./missing-pkg', 'arch-pkg': 'file:./archive/old.tgz' },
      dsh: { profile: { bundles: ['core', 'core', 'shared'] } },
    }, null, 2));
    await writeFile(path.join(fixture, 'profiles', 'beta', 'package.json'), JSON.stringify({
      name: 'beta', dependencies: {}, dsh: { profile: { bundles: ['core'] } },
    }, null, 2));
    await writeFile(path.join(fixture, 'profiles', 'alpha', 'archive', 'old.tgz'), 'stub');
    await writeFile(path.join(fixture, 'profiles', 'alpha', 'cordis.patch.yml.bak-1'), 'backup');
    await writeFile(path.join(fixture, 'sessions', 's1', 'session.v4.jsonl.zstd'), 'zstd');

    const probe = runNode(path.join(installed, 'adapters', 'dsh', 'probe.mjs'), ['--home', fixture], { cwd: installed, env });
    assert.equal(probe.exit, 0, probe.stderr.slice(0, 400));
    const report = JSON.parse(probe.stdout);
    const ids = [...new Set(report.conflicts.map((c) => c.id))].sort();
    assert.deepEqual(ids, [
      'bundle-duplicate', 'file-dep-archive', 'file-dep-missing',
      'host-version-unknown', 'profile-backup', 'session-compressed',
    ]);
    assert.equal(report.subject.version, pkg.version, 'probe must report the packaged version');
    assert.ok(report.conflicts[0].detection.command.startsWith('node adapters/dsh/probe.mjs --home '),
      'evidence command must be re-runnable: ' + report.conflicts[0].detection.command);
  } finally {
    await rm(tmp, { recursive: true, force: true });
  }
});

test('the leak scan tells a path segment from an ordinary word', () => {
  // "runner" is the GitHub Actions account name and an English word in the docs.
  assert.deepEqual(findLeaks('the conformance runner calls the adapter', 'runner'), []);
  assert.deepEqual(findLeaks('/home/runner/.dsh/profiles', 'runner'), ['home path', 'username']);
  assert.deepEqual(findLeaks('C:\\Users\\runner\\AppData', 'runner'), ['absolute path', 'username']);
  assert.deepEqual(findLeaks('see https://example.com/home/docs', 'runner'), []);
  assert.deepEqual(findLeaks('D:\\work\\mugendai\\test', 'runner'), ['absolute path']);
});
