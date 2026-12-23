import test from 'node:test';
import assert from 'node:assert/strict';
import { execFile } from 'node:child_process';
import { promisify } from 'node:util';
import { mkdtemp, mkdir, writeFile, rm, stat, readFile } from 'node:fs/promises';
import { createHash } from 'node:crypto';
import path from 'node:path';
import os from 'node:os';
import { fileURLToPath } from 'node:url';
import { validateReport } from '../methodology/conformance/lib.mjs';
import { doctor, redact } from '../lib/doctor.mjs';

// Edge cases a real DSH home produces: byte-order marks from Windows editors,
// a single string where an array is expected, hosts packaged as dsh-app-boot,
// a --home that points at a file, and sessions nested deeper than three levels.

const execFileAsync = promisify(execFile);
const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const CLI = path.join(ROOT, 'bin', 'mugendai.mjs');
const PROBE = path.join(ROOT, 'adapters', 'dsh', 'probe.mjs');

async function scratch() {
  const dir = await mkdtemp(path.join(os.tmpdir(), 'mgd-edge-'));
  return dir;
}

async function put(file, content) {
  await mkdir(path.dirname(file), { recursive: true });
  await writeFile(file, content);
}

async function runDoctor(home, env = {}) {
  try {
    const { stdout } = await execFileAsync(process.execPath, [CLI, 'doctor', '--json'], {
      env: { ...process.env, DSH_HOME: home, USERPROFILE: env.home || path.dirname(home), HOME: env.home || path.dirname(home) },
      windowsHide: true,
    });
    return { code: 0, json: JSON.parse(stdout) };
  } catch (e) {
    return { code: e.code, json: e.stdout ? JSON.parse(e.stdout) : null };
  }
}

async function runProbe(home, extra = []) {
  const { stdout } = await execFileAsync(process.execPath, [PROBE, '--home', home, ...extra], { windowsHide: true });
  return JSON.parse(stdout);
}

test('a BOM in a profile package.json does not hide the profile', async () => {
  const home = await scratch();
  try {
    const pkg = JSON.stringify({ name: 'alpha', dependencies: {}, dsh: { profile: { bundles: ['core', 'core'] } } });
    await put(path.join(home, 'profiles', 'alpha', 'package.json'), '\uFEFF' + pkg);
    const doc = await runDoctor(home);
    assert.equal(doc.json.dsh.profiles.length, 1, 'doctor must read a BOM-prefixed package.json');
    const report = await runProbe(home);
    assert.ok(report.conflicts.some((c) => c.id === 'bundle-duplicate'), 'probe must read the same file');
  } finally {
    await rm(home, { recursive: true, force: true });
  }
});

test('many broken dependencies collapse into one conflict with an affected list', async () => {
  const home = await scratch();
  try {
    const deps = {};
    for (let i = 0; i < 30; i++) deps['dep-' + i] = 'file:./missing-' + i;
    await put(path.join(home, 'profiles', 'alpha', 'package.json'), JSON.stringify({
      name: 'alpha', dependencies: deps, dsh: { profile: { bundles: ['core', 'core', 'ui'] } },
    }));

    const report = await runProbe(home);
    const missing = report.conflicts.filter((c) => c.id === 'file-dep-missing');
    assert.equal(missing.length, 1, 'one conflict per profile, not one per dependency');
    assert.equal(missing[0].affected.length, 30);
    assert.deepEqual(new Set(missing[0].affected.map((a) => a.ref)).size, 30);
    assert.ok(missing[0].affected.every((a) => a.detail && a.detail.startsWith('file:./missing-')));

    const dupes = report.conflicts.filter((c) => c.id === 'bundle-duplicate');
    assert.equal(dupes.length, 1);
    assert.deepEqual(dupes[0].affected.map((a) => a.ref), ['core']);
    assert.deepEqual(validateReport(report), []);
  } finally {
    await rm(home, { recursive: true, force: true });
  }
});

test('a patch row declared twice is reported once with every id', async () => {
  const home = await scratch();
  try {
    await put(path.join(home, 'profiles', 'alpha', 'package.json'), JSON.stringify({
      name: 'alpha', dependencies: {}, dsh: { profile: { bundles: [] } },
    }));
    const patch = ['- id: ui-chat', '  disabled: false', '- id: ui-chat', '  disabled: true', '- id: agent-preset', ''].join('\n');
    await put(path.join(home, 'profiles', 'alpha', 'cordis.patch.yml'), patch);

    const report = await runProbe(home);
    const dup = report.conflicts.filter((c) => c.id === 'patch-duplicate-row');
    assert.equal(dup.length, 1);
    assert.deepEqual(dup[0].affected.map((a) => a.ref), ['ui-chat']);
    assert.equal(dup[0].owner.ref, 'alpha');
    assert.ok(report.evidence.some((e) => e.ref === 'profiles/alpha/cordis.patch.yml' && e.kind === 'file-hash'));
    assert.deepEqual(validateReport(report), []);

    await put(path.join(home, 'profiles', 'alpha', 'cordis.patch.yml'),
      '- id: one\n  config:\n    plugins:\n      - id: nested\n      - id: nested\n- id: two\n');
    const clean = await runProbe(home);
    assert.ok(!clean.conflicts.some((c) => c.id === 'patch-duplicate-row'));
  } finally {
    await rm(home, { recursive: true, force: true });
  }
});

test('a duplicated row in the home patch is reported against the home', async () => {
  const home = await scratch();
  try {
    await put(path.join(home, 'profiles', 'alpha', 'package.json'), JSON.stringify({
      name: 'alpha', dependencies: {}, dsh: { profile: { bundles: [] } },
    }));
    await put(path.join(home, 'cordis.patch.yml'), '- id: shared-row\n- id: shared-row\n');
    const report = await runProbe(home);
    const dup = report.conflicts.filter((c) => c.id === 'patch-duplicate-row');
    assert.equal(dup.length, 1);
    assert.equal(dup[0].owner.ref, 'home');
    assert.deepEqual(dup[0].affected.map((a) => a.ref), ['shared-row']);
    assert.ok(report.evidence.some((e) => e.ref === 'cordis.patch.yml' && e.kind === 'file-hash'));
    assert.deepEqual(validateReport(report), []);
  } finally {
    await rm(home, { recursive: true, force: true });
  }
});

test('a row declared by two patch layers is reported with the layer order', async () => {
  const home = await scratch();
  try {
    await put(path.join(home, 'profiles', 'alpha', 'package.json'), JSON.stringify({
      name: 'alpha', dependencies: {}, dsh: { profile: { bundles: [] } },
    }));
    await put(path.join(home, 'profiles', 'alpha', 'cordis.patch.yml'), '- id: ui-chat\n  disabled: false\n');
    await put(path.join(home, 'cordis.patch.yml'), '- id: ui-chat\n  disabled: true\n');

    const report = await runProbe(home);
    const replaced = report.conflicts.filter((c) => c.id === 'patch-row-replaced');
    assert.equal(replaced.length, 1);
    assert.deepEqual(replaced[0].affected.map((a) => a.ref), ['ui-chat']);
    assert.match(replaced[0].affected[0].detail, /profile\/alpha -> home/);
    assert.deepEqual(validateReport(report), []);

    const overlay = path.join(home, 'overlay.yml');
    await writeFile(overlay, '- id: ui-chat\n  disabled: maybe\n');
    const withOverlay = await runProbe(home, ['--patch', overlay]);
    const rows = withOverlay.conflicts.filter((c) => c.id === 'patch-row-replaced');
    assert.equal(rows.length, 1);
    assert.match(rows[0].affected[0].detail, /profile\/alpha -> home -> overlay\/overlay\.yml/);
    assert.deepEqual(validateReport(withOverlay), []);
  } finally {
    await rm(home, { recursive: true, force: true });
  }
});

test('a duplicate row inside a --patch overlay is reported against the overlay', async () => {
  const home = await scratch();
  try {
    await put(path.join(home, 'profiles', 'alpha', 'package.json'), JSON.stringify({
      name: 'alpha', dependencies: {}, dsh: { profile: { bundles: [] } },
    }));
    const overlay = path.join(home, 'dup.yml');
    await writeFile(overlay, '- id: twice\n- id: twice\n');
    const report = await runProbe(home, ['--patch', overlay]);
    const dup = report.conflicts.filter((c) => c.id === 'patch-duplicate-row');
    assert.equal(dup.length, 1);
    assert.equal(dup[0].owner.ref, 'overlay/dup.yml');
    assert.deepEqual(dup[0].affected.map((a) => a.ref), ['twice']);
    assert.ok(report.evidence.some((e) => e.ref === 'overlay/dup.yml' && e.kind === 'file-hash'));
    assert.deepEqual(validateReport(report), []);
  } finally {
    await rm(home, { recursive: true, force: true });
  }
});

test('a --patch overlay that is not valid UTF-8 still hashes its raw bytes', async () => {
  const home = await scratch();
  try {
    await put(path.join(home, 'profiles', 'alpha', 'package.json'), JSON.stringify({
      name: 'alpha', dependencies: {}, dsh: { profile: { bundles: [] } },
    }));
    const overlay = path.join(home, 'raw.yml');
    const raw = Buffer.concat([
      Buffer.from('- id: twice\n  note: '),
      Buffer.from([0xff, 0xfe]),
      Buffer.from('\n- id: twice\n'),
    ]);
    await writeFile(overlay, raw);
    const report = await runProbe(home, ['--patch', overlay]);
    const ev = report.evidence.find((entry) => entry.ref === 'overlay/raw.yml');
    assert.ok(ev, 'overlay evidence must exist');
    assert.equal(ev.kind, 'file-hash');
    assert.equal(ev.sha256, createHash('sha256').update(raw).digest('hex'), 'overlay file-hash must equal sha256 of the file bytes');
    assert.ok(report.conflicts.some((c) => c.id === 'patch-duplicate-row'));
    assert.deepEqual(validateReport(report), []);
  } finally {
    await rm(home, { recursive: true, force: true });
  }
});
test('an installed bundle with a missing patch file is reported', async () => {
  const home = await scratch();
  try {
    await put(path.join(home, 'profiles', 'alpha', 'package.json'), JSON.stringify({
      name: 'alpha', dependencies: {}, dsh: { profile: { bundles: ['local-bundle', 'ghost-bundle'] } },
    }));
    const bundleDir = path.join(home, 'profiles', 'alpha', 'node_modules', 'local-bundle');
    await put(path.join(bundleDir, 'package.json'), JSON.stringify({
      name: 'local-bundle', version: '1.0.0', dsh: { bundle: { patch: './cordis.patch.yml' } },
    }));
    await put(path.join(bundleDir, 'cordis.patch.yml'), '- id: local-row\n');

    const healthy = await runProbe(home);
    assert.ok(!healthy.conflicts.some((c) => c.id === 'bundle-patch-missing'), 'a resolvable bundle must stay quiet');

    await rm(path.join(bundleDir, 'cordis.patch.yml'));
    const broken = await runProbe(home);
    const found = broken.conflicts.filter((c) => c.id === 'bundle-patch-missing');
    assert.equal(found.length, 1);
    assert.deepEqual(found[0].affected.map((a) => a.ref), ['local-bundle']);
    assert.match(found[0].affected[0].detail, /cordis\.patch\.yml/);
    assert.ok(!found[0].affected.some((a) => a.ref === 'ghost-bundle'), 'an absent bundle is installation-provided, not a conflict');
    assert.deepEqual(validateReport(broken), []);
  } finally {
    await rm(home, { recursive: true, force: true });
  }
});

test('a corrupt profile manifest is reported, not silently skipped', async () => {
  const home = await scratch();
  try {
    await put(path.join(home, 'profiles', 'alpha', 'package.json'), '{ "name": "alpha", ');
    await put(path.join(home, 'profiles', 'beta', 'package.json'), JSON.stringify({ name: 'beta', dependencies: {}, dsh: { profile: { bundles: [] } } }));

    const doc = await runDoctor(home);
    assert.equal(doc.json.dsh.profiles.length, 2, 'an unreadable profile must stay visible');
    const check = doc.json.checks.find((c) => c.id === 'profile-manifest:alpha');
    assert.ok(check, 'doctor must report the unreadable manifest');
    assert.equal(check.ok, false);
    assert.equal(check.level, 'P1');

    const report = await runProbe(home);
    assert.ok(report.conflicts.some((c) => c.id === 'profile-manifest-unreadable' && c.owner.ref === 'alpha'));
    assert.deepEqual(validateReport(report), []);
  } finally {
    await rm(home, { recursive: true, force: true });
  }
});

test('a string where a bundle array is expected is ignored, not split into characters', async () => {
  const home = await scratch();
  try {
    await put(path.join(home, 'profiles', 'alpha', 'package.json'), JSON.stringify({
      name: 'alpha', dependencies: {}, dsh: { profile: { bundles: 'aa' } },
    }));
    const doc = await runDoctor(home);
    assert.equal(doc.json.dsh.profiles[0].bundleCount, 0);
    assert.deepEqual(doc.json.dsh.profiles[0].bundles, []);
    const report = await runProbe(home);
    assert.ok(!report.conflicts.some((c) => c.id === 'bundle-duplicate'), 'characters must not become bundles');
  } finally {
    await rm(home, { recursive: true, force: true });
  }
});

test('the host version is read from dsh-app-boot as well as dsh', async () => {
  const home = await scratch();
  try {
    await put(path.join(home, 'profiles', 'alpha', 'package.json'), JSON.stringify({
      name: 'alpha', dependencies: {}, dsh: { profile: { bundles: [] } },
    }));
    await put(path.join(home, 'profiles', 'alpha', 'node_modules', '@deepseek-ai', 'dsh-app-boot', 'package.json'),
      JSON.stringify({ name: '@deepseek-ai/dsh-app-boot', version: '2.5.0' }));
    const doc = await runDoctor(home);
    assert.equal(doc.json.dsh.profiles[0].dshVersion, '2.5.0');
    const report = await runProbe(home);
    assert.equal(report.host.version, '2.5.0');
    assert.ok(!report.conflicts.some((c) => c.id === 'host-version-unknown'));
  } finally {
    await rm(home, { recursive: true, force: true });
  }
});

test('MUGENDAI_DSH_VERSION overrides both tools', async () => {
  const home = await scratch();
  try {
    await put(path.join(home, 'profiles', 'alpha', 'package.json'), JSON.stringify({
      name: 'alpha', dependencies: {}, dsh: { profile: { bundles: [] } },
    }));
    const env = { ...process.env, MUGENDAI_DSH_VERSION: '9.9.9', USERPROFILE: home, HOME: home, DSH_HOME: home };
    let doc;
    try {
      const { stdout } = await execFileAsync(process.execPath, [CLI, 'doctor', '--json'], { env, windowsHide: true });
      doc = JSON.parse(stdout);
    } catch (e) { doc = JSON.parse(e.stdout); }
    assert.equal(doc.dsh.profiles[0].dshVersion, '9.9.9');

    const { stdout } = await execFileAsync(process.execPath, [PROBE, '--home', home], { env, windowsHide: true });
    const report = JSON.parse(stdout);
    assert.equal(report.host.version, '9.9.9');
    assert.ok(!report.conflicts.some((c) => c.id === 'host-version-unknown'));
  } finally {
    await rm(home, { recursive: true, force: true });
  }
});

test('a --home that points at a file is reported as a missing home', async () => {
  const home = await scratch();
  try {
    const file = path.join(home, 'not-a-home.txt');
    await writeFile(file, 'x');
    const doc = await runDoctor(file);
    assert.equal(doc.json.dsh.found, false);
    assert.equal(doc.code, 1, 'a file is not a usable DSH home');
    const report = await runProbe(file);
    assert.ok(report.conflicts.some((c) => c.id === 'host-home-missing'));
  } finally {
    await rm(home, { recursive: true, force: true });
  }
});

test('sessions nested deeper than three directories are still counted', async () => {
  const home = await scratch();
  try {
    await put(path.join(home, 'profiles', 'alpha', 'package.json'), JSON.stringify({
      name: 'alpha', dependencies: {}, dsh: { profile: { bundles: [] } },
    }));
    await put(path.join(home, 'sessions', 'a', 'b', 'c', 'd', 'session.jsonl.zstd'), 'z');
    const doc = await runDoctor(home);
    assert.equal(doc.json.dsh.sessions.byExt['.jsonl.zstd'], 1, 'doctor and probe must agree on nested sessions');
    const report = await runProbe(home);
    assert.ok(report.conflicts.some((c) => c.id === 'session-compressed'));
  } finally {
    await rm(home, { recursive: true, force: true });
  }
});

test('probe --redact keeps the home path out of an exported report', async () => {
  const home = await scratch();
  try {
    await put(path.join(home, 'profiles', 'alpha', 'package.json'), JSON.stringify({
      name: 'alpha', dependencies: {}, dsh: { profile: { bundles: [] } },
    }));
    const plain = await runProbe(home);
    assert.ok(plain.conflicts[0].detection.command.includes(home), 'the plain report is reproducible');

    const redacted = await runProbe(home, ['--redact']);
    assert.ok(!JSON.stringify(redacted).includes(home), 'a redacted report must not carry the home path');
    for (const conflict of redacted.conflicts) {
      assert.equal(conflict.detection.command, 'node adapters/dsh/probe.mjs --home <DSH_HOME>');
    }
  } finally {
    await rm(home, { recursive: true, force: true });
  }
});

test('probe --redact also scrubs an absolute file: spec in affected detail', async () => {
  const home = await scratch();
  try {
    const secret = path.join(home, 'Secret Folder', 'my pkg');
    await put(path.join(home, 'profiles', 'alpha', 'package.json'), JSON.stringify({
      name: 'alpha', dependencies: { ghost: 'file:' + secret }, dsh: { profile: { bundles: [] } },
    }));
    const plain = await runProbe(home);
    assert.ok(JSON.stringify(plain).includes('Secret Folder'), 'the plain report names the missing target');
    const redacted = await runProbe(home, ['--redact']);
    const text = JSON.stringify(redacted);
    assert.ok(!text.includes('Secret Folder'), 'the redacted report must not carry the absolute spec path');
    assert.ok(!text.includes(home), 'the redacted report must not carry the home path');
    const missing = redacted.conflicts.find((c) => c.id === 'file-dep-missing');
    assert.ok(missing, 'the conflict itself must survive redaction');
    assert.match(missing.affected[0].detail, /^<path:[0-9a-f]{6}>$/);
  } finally {
    await rm(home, { recursive: true, force: true });
  }
});

test('the same row id in two different profiles is not a replacement', async () => {
  const home = await scratch();
  try {
    for (const name of ['alpha', 'beta']) {
      await put(path.join(home, 'profiles', name, 'package.json'), JSON.stringify({
        name, dependencies: {}, dsh: { profile: { bundles: [] } },
      }));
      await put(path.join(home, 'profiles', name, 'cordis.patch.yml'), '- id: shared\n  disabled: false\n');
    }
    const report = await runProbe(home);
    assert.equal(report.conflicts.filter((c) => c.id === 'patch-row-replaced').length, 0,
      'rows in different profiles live in different layer stacks');
    assert.deepEqual(validateReport(report), []);
  } finally {
    await rm(home, { recursive: true, force: true });
  }
});

test('a state directory blocked by a file is a warning, not a crash', async () => {
  const home = await scratch();
  try {
    await mkdir(path.join(home, 'profiles'), { recursive: true });
    await writeFile(path.join(home, '.mugendai'), 'a file where the state directory should be');
    const doc = await runDoctor(home, { home });
    assert.equal(doc.code, 2, 'a blocked state directory must stay a warning');
    const state = doc.json.checks.find((c) => c.id === 'state-dir');
    assert.equal(state.ok, false);
    assert.equal(state.level, 'P1');
  } finally {
    await rm(home, { recursive: true, force: true });
  }
});

test('a relative DSH_HOME is resolved and reported as an absolute path', async () => {
  const home = await scratch();
  try {
    const doc = await runDoctor('relative/dsh', { home });
    assert.ok(path.isAbsolute(doc.json.dsh.home), 'reported home must be absolute: ' + doc.json.dsh.home);
  } finally {
    await rm(home, { recursive: true, force: true });
  }
});

test('doctor reads the host version from a dsh-runtimes runtime.json and probe agrees', async () => {
  const home = await scratch();
  try {
    await put(path.join(home, 'profiles', 'alpha', 'package.json'), JSON.stringify({
      name: 'alpha', dependencies: {}, dsh: { profile: { bundles: [] } },
    }));
    await put(path.join(home, 'dsh-runtimes', 'dsh-primary-runtime', 'runtime.json'), JSON.stringify({
      desktopVersion: '2.6.0', platform: 'win32', arch: 'x64',
    }));
    const doc = await runDoctor(home);
    assert.equal(doc.json.dsh.profiles[0].dshVersion, '2.6.0');
    assert.match(doc.json.dsh.profiles[0].dshVersionSource || '', /runtime\.json/);
    const check = doc.json.checks.find((c) => c.id === 'dsh-version');
    assert.equal(check.ok, true);
    assert.match(check.detail, /runtime\.json/);
    const report = await runProbe(home);
    assert.equal(report.host.version, '2.6.0');
    assert.ok(!report.conflicts.some((c) => c.id === 'host-version-unknown'));
  } finally {
    await rm(home, { recursive: true, force: true });
  }
});

test('a profile package version outranks runtime.json, and MUGENDAI_DSH_VERSION outranks both', async () => {
  const home = await scratch();
  try {
    await put(path.join(home, 'profiles', 'alpha', 'package.json'), JSON.stringify({
      name: 'alpha', dependencies: {}, dsh: { profile: { bundles: [] } },
    }));
    await put(path.join(home, 'profiles', 'alpha', 'node_modules', '@deepseek-ai', 'dsh', 'package.json'),
      JSON.stringify({ name: '@deepseek-ai/dsh', version: '2.5.0' }));
    await put(path.join(home, 'dsh-runtimes', 'dsh-primary-runtime', 'runtime.json'), JSON.stringify({
      desktopVersion: '2.6.0',
    }));
    const doc = await runDoctor(home);
    assert.equal(doc.json.dsh.profiles[0].dshVersion, '2.5.0');
    let overridden;
    try {
      const { stdout } = await execFileAsync(process.execPath, [CLI, 'doctor', '--json'], {
        env: { ...process.env, DSH_HOME: home, USERPROFILE: path.dirname(home), HOME: path.dirname(home), MUGENDAI_DSH_VERSION: '9.9.9' },
        windowsHide: true,
      });
      overridden = JSON.parse(stdout);
    } catch (e) {
      overridden = JSON.parse(e.stdout);
    }
    assert.equal(overridden.dsh.profiles[0].dshVersion, '9.9.9');
  } finally {
    await rm(home, { recursive: true, force: true });
  }
});

test('when no version source is readable the doctor says what it checked instead of guessing', async () => {
  const home = await scratch();
  try {
    await put(path.join(home, 'profiles', 'alpha', 'package.json'), JSON.stringify({
      name: 'alpha', dependencies: {}, dsh: { profile: { bundles: [] } },
    }));
    const doc = await runDoctor(home);
    const check = doc.json.checks.find((c) => c.id === 'dsh-version');
    assert.equal(check.ok, false);
    assert.equal(check.level, 'P3');
    assert.match(check.detail, /node_modules/);
    assert.match(check.detail, /dsh-runtimes/);
    assert.match(check.detail, /MUGENDAI_DSH_VERSION/);

    await put(path.join(home, 'dsh-runtimes', 'dsh-primary-runtime', 'runtime.json'), '{ not json');
    const malformed = await runDoctor(home);
    assert.equal(malformed.json.dsh.profiles[0].dshVersion, null, 'a malformed runtime.json must not become a version');
  } finally {
    await rm(home, { recursive: true, force: true });
  }
});

test('conflicting runtime manifests stay unknown instead of picking one', async () => {
  const home = await scratch();
  try {
    await put(path.join(home, 'profiles', 'alpha', 'package.json'), JSON.stringify({
      name: 'alpha', dependencies: {}, dsh: { profile: { bundles: [] } },
    }));
    await put(path.join(home, 'dsh-runtimes', 'a', 'runtime.json'), JSON.stringify({ desktopVersion: '2.6.0' }));
    await put(path.join(home, 'dsh-runtimes', 'b', 'runtime.json'), JSON.stringify({ desktopVersion: '2.7.0' }));
    const doc = await runDoctor(home);
    assert.equal(doc.json.dsh.profiles[0].dshVersion, null, 'two different runtime versions are ambiguous');
    assert.equal(doc.json.checks.find((c) => c.id === 'dsh-version').ok, false);
    const report = await runProbe(home);
    assert.equal(report.host.version, 'unknown');
    assert.ok(report.conflicts.some((c) => c.id === 'host-version-unknown'));
  } finally {
    await rm(home, { recursive: true, force: true });
  }
});

test('a runtime manifest still identifies the host with zero profiles or an unreadable profile', async () => {
  const home = await scratch();
  try {
    await put(path.join(home, 'dsh-runtimes', 'dsh-primary-runtime', 'runtime.json'), JSON.stringify({ desktopVersion: '2.6.0' }));
    let doc = await runDoctor(home);
    assert.equal(doc.json.checks.find((c) => c.id === 'dsh-version').ok, true, 'zero profiles must not hide a runtime version');
    assert.match(doc.json.checks.find((c) => c.id === 'dsh-version').detail, /2\.6\.0/);
    assert.equal((await runProbe(home)).host.version, '2.6.0');

    await put(path.join(home, 'profiles', 'alpha', 'package.json'), '{ broken');
    doc = await runDoctor(home);
    assert.equal(doc.json.dsh.profiles[0].dshVersion, '2.6.0', 'an unreadable profile manifest must not hide the runtime version');
    assert.equal(doc.json.checks.find((c) => c.id === 'dsh-version').ok, true);
    assert.equal((await runProbe(home)).host.version, '2.6.0');
  } finally {
    await rm(home, { recursive: true, force: true });
  }
});

test('a whitespace desktopVersion does not shadow a valid version field', async () => {
  const home = await scratch();
  try {
    await put(path.join(home, 'profiles', 'alpha', 'package.json'), JSON.stringify({
      name: 'alpha', dependencies: {}, dsh: { profile: { bundles: [] } },
    }));
    await put(path.join(home, 'dsh-runtimes', 'dsh-primary-runtime', 'runtime.json'), JSON.stringify({
      desktopVersion: '   ', version: '2.8.0',
    }));
    const doc = await runDoctor(home);
    assert.equal(doc.json.dsh.profiles[0].dshVersion, '2.8.0');
    assert.equal((await runProbe(home)).host.version, '2.8.0');
  } finally {
    await rm(home, { recursive: true, force: true });
  }
});

test('redacted doctor output does not carry runtime directory names in the new version source', async () => {
  const home = await scratch();
  try {
    await put(path.join(home, 'profiles', 'alpha', 'package.json'), JSON.stringify({
      name: 'alpha', dependencies: {}, dsh: { profile: { bundles: [] } },
    }));
    await put(path.join(home, 'dsh-runtimes', 'secret-runtime-dir', 'runtime.json'), JSON.stringify({ desktopVersion: '2.9.0' }));
    const out = redact(await doctor({ dshHome: home, mugendaiHome: path.join(home, 'state') }));
    const blob = JSON.stringify(out);
    assert.ok(!blob.includes('secret-runtime-dir'), 'redacted output must not leak the runtime directory name');
    assert.equal(out.dsh.profiles[0].dshVersionSource, 'dsh-runtimes/runtime.json');
  } finally {
    await rm(home, { recursive: true, force: true });
  }
});

test('zero profiles still honor MUGENDAI_DSH_VERSION before a runtime manifest', async () => {
  const home = await scratch();
  try {
    await put(path.join(home, 'dsh-runtimes', 'dsh-primary-runtime', 'runtime.json'), JSON.stringify({ desktopVersion: '2.0.0' }));
    const env = { ...process.env, DSH_HOME: home, USERPROFILE: path.dirname(home), HOME: path.dirname(home), MUGENDAI_DSH_VERSION: '1.2.3' };
    let doc;
    try {
      const { stdout } = await execFileAsync(process.execPath, [CLI, 'doctor', '--json'], { env, windowsHide: true });
      doc = JSON.parse(stdout);
    } catch (e) {
      doc = JSON.parse(e.stdout);
    }
    const check = doc.checks.find((c) => c.id === 'dsh-version');
    assert.equal(check.ok, true, 'the env override must satisfy the zero-profile check');
    assert.match(check.detail, /1\.2\.3/);
    assert.doesNotMatch(check.detail, /2\.0\.0/);
    const { stdout } = await execFileAsync(process.execPath, [PROBE, '--home', home], { env, windowsHide: true });
    const report = JSON.parse(stdout);
    assert.equal(report.host.version, '1.2.3');
    assert.equal(report.host.source, 'env:MUGENDAI_DSH_VERSION');
  } finally {
    await rm(home, { recursive: true, force: true });
  }
});
