import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtemp, mkdir, writeFile, rm, readFile } from 'node:fs/promises';
import { existsSync } from 'node:fs';
import { execFileSync } from 'node:child_process';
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
    const { readdirSync, readFileSync } = await import('node:fs');
    const offenders = [];
    const walk = (dir) => {
      for (const entry of readdirSync(dir, { withFileTypes: true })) {
        const next = path.join(dir, entry.name);
        if (entry.isDirectory()) { walk(next); continue; }
        if (entry.name.endsWith('.tgz')) continue;
        const text = readFileSync(next, 'utf8');
        // A real absolute path has at least two segments; a lone "d:\s" in source
        // (a regex escape) must not be mistaken for one.
        if (/[A-Za-z]:\\[A-Za-z0-9_. -]{2,}\\/.test(text)) offenders.push(path.relative(installed, next) + ' (absolute path)');
        if (text.includes(os.userInfo().username)) offenders.push(path.relative(installed, next) + ' (username)');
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
