import test from 'node:test';
import assert from 'node:assert/strict';
import { execFile } from 'node:child_process';
import { promisify } from 'node:util';
import { mkdtemp, mkdir, writeFile, rm } from 'node:fs/promises';
import path from 'node:path';
import os from 'node:os';
import { fileURLToPath } from 'node:url';
import { validateReport } from '../methodology/conformance/lib.mjs';

// Differential test: the kernel probe (doctor) and the DSH adapter (probe) read
// the same host and must agree on what they find. Randomised but seeded, so a
// failure is reproducible from the printed seed.

const execFileAsync = promisify(execFile);
const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const CLI = path.join(ROOT, 'bin', 'mugendai.mjs');
const PROBE = path.join(ROOT, 'adapters', 'dsh', 'probe.mjs');

function rng(seed) {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6D2B79F5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

async function build(seed) {
  const home = await mkdtemp(path.join(os.tmpdir(), 'mgd-diff-'));
  const rand = rng(seed);
  const pick = (n) => Math.floor(rand() * n);
  const put = async (file, content) => { await mkdir(path.dirname(file), { recursive: true }); await writeFile(file, content); };

  const profileCount = 1 + pick(3);
  for (let p = 0; p < profileCount; p++) {
    const name = 'p' + p;
    const deps = {};
    const depCount = pick(4);
    for (let d = 0; d < depCount; d++) {
      const kind = pick(4);
      const dep = 'd' + d;
      if (kind === 0) {
        deps[dep] = 'file:./pkg-' + d;
        await mkdir(path.join(home, 'profiles', name, 'pkg-' + d), { recursive: true });
      } else if (kind === 1) {
        deps[dep] = 'file:./missing-' + d;
      } else if (kind === 2) {
        deps[dep] = 'link:./pkg-' + d;
        await mkdir(path.join(home, 'profiles', name, 'pkg-' + d), { recursive: true });
      } else {
        deps[dep] = 'file:./archive/old-' + d + '.tgz';
        await put(path.join(home, 'profiles', name, 'archive', 'old-' + d + '.tgz'), 'stub');
      }
    }
    const bundles = [];
    const bundleCount = pick(4);
    for (let b = 0; b < bundleCount; b++) bundles.push(['core', 'shared', 'ui'][pick(3)]);
    await put(path.join(home, 'profiles', name, 'package.json'), JSON.stringify({ name, dependencies: deps, dsh: { profile: { bundles } } }));
    const hostKind = pick(3);
    if (hostKind !== 0) {
      const hostName = hostKind === 1 ? 'dsh' : 'dsh-app-boot';
      await put(path.join(home, 'profiles', name, 'node_modules', '@deepseek-ai', hostName, 'package.json'), JSON.stringify({ name: '@deepseek-ai/' + hostName, version: '1.' + p + '.0' }));
    }
    const baks = pick(3);
    for (let b = 0; b < baks; b++) await put(path.join(home, 'profiles', name, 'cordis.patch.yml.bak-' + b), 'b');
  }

  const sessionCount = pick(5);
  for (let s = 0; s < sessionCount; s++) {
    const depth = 1 + pick(4);
    const dirs = Array.from({ length: depth }, (_, i) => 's' + i);
    await put(path.join(home, 'sessions', ...dirs, 'session-' + s + '.jsonl.zstd'), 'z');
  }
  return home;
}

async function runDoctor(home, scratch) {
  try {
    const { stdout } = await execFileAsync(process.execPath, [CLI, 'doctor', '--json'], {
      env: { ...process.env, DSH_HOME: home, USERPROFILE: scratch, HOME: scratch, MUGENDAI_DSH_VERSION: '' },
      windowsHide: true,
    });
    return { code: 0, json: JSON.parse(stdout) };
  } catch (e) {
    return { code: e.code, json: e.stdout ? JSON.parse(e.stdout) : null };
  }
}

async function runProbe(home) {
  try {
    const { stdout } = await execFileAsync(process.execPath, [PROBE, '--home', home], { windowsHide: true });
    return { code: 0, json: JSON.parse(stdout) };
  } catch (e) {
    return { code: e.code, json: e.stdout ? JSON.parse(e.stdout) : null };
  }
}

for (const seed of [1, 2, 3, 7, 11, 23, 42, 99, 1234, 31337]) {
  test('doctor and probe agree on generated host (seed ' + seed + ')', async () => {
    const home = await build(seed);
    const scratch = await mkdtemp(path.join(os.tmpdir(), 'mgd-diff-home-'));
    try {
      const doc = await runDoctor(home, scratch);
      const probe = await runProbe(home);
      assert.ok(doc.json && probe.json, 'both tools must produce JSON for seed ' + seed);

      assert.deepEqual(validateReport(probe.json), [], 'probe report must validate (seed ' + seed + ')');

      const ids = (id) => probe.json.conflicts.filter((c) => c.id === id);
      for (const profile of doc.json.dsh.profiles) {
        const missing = profile.localSpecs.filter((s) => !s.exists).length;
        const reported = ids('file-dep-missing')
          .filter((c) => c.owner.ref === profile.name)
          .reduce((sum, c) => sum + (Array.isArray(c.affected) ? c.affected.length : 1), 0);
        assert.equal(reported, missing, 'missing file: deps differ for ' + profile.name + ' (seed ' + seed + ')');
      }

      const docZstd = (doc.json.dsh.sessions.byExt['.jsonl.zstd'] || 0) > 0;
      assert.equal(ids('session-compressed').length > 0, docZstd, 'session-compressed disagrees (seed ' + seed + ')');

      const docBaks = doc.json.dsh.profileBaks.length > 0;
      assert.equal(ids('profile-backup').length > 0, docBaks, 'profile-backup disagrees (seed ' + seed + ')');

      const docHasVersion = doc.json.dsh.profiles.some((p) => p.dshVersion);
      assert.equal(probe.json.host.version !== 'unknown', docHasVersion, 'host version disagrees (seed ' + seed + ')');

      const docBlocked = doc.json.checks.some((c) => c.level === 'P0' && !c.ok);
      if (docBlocked) assert.equal(doc.code, 1, 'doctor must exit 1 when a P0 fails (seed ' + seed + ')');
      else assert.notEqual(doc.code, 1, 'doctor must not exit 1 without a blocker (seed ' + seed + ')');
    } finally {
      await rm(home, { recursive: true, force: true });
      await rm(scratch, { recursive: true, force: true });
    }
  });
}
