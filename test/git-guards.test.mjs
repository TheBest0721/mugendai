import test from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { mkdtempSync, writeFileSync, rmSync, cpSync, mkdirSync, existsSync } from 'node:fs';
import path from 'node:path';
import os from 'node:os';
import process from 'node:process';
import { fileURLToPath } from 'node:url';

// The guards are shell hooks, so the only honest test is to run real git
// commands in throwaway repositories. Nothing here touches the checkout it
// runs from: every repository lives under os.tmpdir() and is deleted after.
//
// What must hold:
//   * a rewrite of published commits is refused, with or without --no-verify
//   * local-only work is not slowed down or blocked
//   * every refusal has exactly one documented escape, and the escape works
//   * the installer round-trips (install -> check -> uninstall -> check fails)

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const HOOKS_DIR = path.join(ROOT, '.githooks').replaceAll('\\', '/');

const home = mkdtempSync(path.join(os.tmpdir(), 'mgd-guards-home-'));
const globalConfig = path.join(home, 'gitconfig');
writeFileSync(globalConfig, '');
const ENV = {
  ...process.env,
  GIT_CONFIG_GLOBAL: globalConfig,
  GIT_CONFIG_NOSYSTEM: '1',
  GIT_TERMINAL_PROMPT: '0',
};

function shellExecutable() {
  if (process.platform !== 'win32') return 'sh';
  const execPath = spawnSync('git', ['--exec-path'], { encoding: 'utf8' }).stdout.trim();
  const candidates = [
    path.resolve(execPath, '..', '..', '..', 'bin', 'sh.exe'),
    path.resolve(execPath, '..', '..', '..', 'usr', 'bin', 'sh.exe'),
    'sh',
  ];
  return candidates.find((candidate) => candidate === 'sh' || existsSync(candidate)) || 'sh';
}
const SH = shellExecutable();

// Call a hook in a directory that is not a git repository. Every git query fails;
// a guard must refuse (fail closed) rather than read the empty output as "allow".
function hookOutsideRepo(hook, args = [], input = '') {
  const base = mkdtempSync(path.join(os.tmpdir(), 'mgd-guards-broken-'));
  try {
    const file = path.join(ROOT, '.githooks', hook).replaceAll('\\', '/');
    const r = spawnSync(SH, [file, ...args], {
      cwd: base, encoding: 'utf8', env: ENV, input, windowsHide: true,
    });
    return { code: r.status, out: r.stdout || '', err: r.stderr || '' };
  } finally {
    cleanup(base);
  }
}

function git(cwd, args, env = {}) {
  const r = spawnSync('git', args, { cwd, encoding: 'utf8', env: { ...ENV, ...env }, windowsHide: true });
  return { code: r.status, out: r.stdout || '', err: r.stderr || '' };
}

function cleanup(base) {
  try {
    rmSync(base, { recursive: true, force: true, maxRetries: 3 });
  } catch {
    // A leftover temp directory is noise, not a test failure.
  }
}

function makeRepo() {
  const base = mkdtempSync(path.join(os.tmpdir(), 'mgd-guards-'));
  const remote = path.join(base, 'remote.git');
  const work = path.join(base, 'work');
  assert.equal(git(base, ['init', '--bare', '-q', 'remote.git']).code, 0);
  assert.equal(git(base, ['init', '-q', '-b', 'main', 'work']).code, 0);
  git(work, ['config', 'user.name', 'Guard Test']);
  git(work, ['config', 'user.email', 'guard@test.invalid']);
  git(work, ['remote', 'add', 'origin', remote]);
  return { base, remote, work };
}

function commit(work, name, message) {
  writeFileSync(path.join(work, name), message + '\n');
  assert.equal(git(work, ['add', name]).code, 0);
  assert.equal(git(work, ['commit', '-q', '-m', message]).code, 0);
}

function publish(work) {
  assert.equal(git(work, ['push', '-q', '-u', 'origin', 'main']).code, 0);
}

function install(work) {
  assert.equal(git(work, ['config', 'core.hooksPath', HOOKS_DIR]).code, 0);
}

function head(work) {
  return git(work, ['rev-parse', 'HEAD']).out.trim();
}

test('pre-rebase conservatively refuses a replay range overlapping published commits', () => {
  const r = makeRepo();
  try {
    commit(r.work, 'a.txt', 'c1');
    publish(r.work);
    commit(r.work, 'b.txt', 'c2');
    commit(r.work, 'c.txt', 'c3');
    commit(r.work, 'd.txt', 'c4');
    publish(r.work);
    install(r.work);
    const out = git(r.work, ['rebase', '--exec', 'true', 'HEAD~3']);
    assert.notEqual(out.code, 0, 'rebase should have been refused');
    assert.match(out.err, /REFUSED rebase/);
    assert.match(out.err, /already exist on a remote/);
  } finally {
    cleanup(r.base);
  }
});

test('allows a rebase of local-only commits', () => {
  const r = makeRepo();
  try {
    commit(r.work, 'a.txt', 'c1');
    commit(r.work, 'b.txt', 'c2');
    publish(r.work);
    commit(r.work, 'c.txt', 'c3');
    commit(r.work, 'd.txt', 'c4');
    install(r.work);
    const out = git(r.work, ['rebase', '--exec', 'true', 'HEAD~2']);
    assert.equal(out.code, 0, out.err);
  } finally {
    cleanup(r.base);
  }
});

test('--no-verify lets a replay that Git only fast-forwards through with the same HEAD', () => {
  const r = makeRepo();
  try {
    commit(r.work, 'a.txt', 'c1');
    publish(r.work);
    commit(r.work, 'b.txt', 'c2');
    commit(r.work, 'c.txt', 'c3');
    commit(r.work, 'd.txt', 'c4');
    publish(r.work);
    install(r.work);
    const before = head(r.work);
    const out = git(r.work, ['rebase', '--no-verify', '--exec', 'true', 'HEAD~3']);
    assert.equal(out.code, 0, out.err);
    assert.equal(head(r.work), before, 'a fast-forward leaves every published commit unchanged');
  } finally {
    cleanup(r.base);
  }
});

test('--no-verify cannot bypass the reference guard for a true --onto rewrite', () => {
  const r = makeRepo();
  try {
    commit(r.work, 'a.txt', 'c1');
    publish(r.work);
    commit(r.work, 'b.txt', 'c2');
    commit(r.work, 'c.txt', 'c3');
    commit(r.work, 'd.txt', 'c4');
    publish(r.work);
    install(r.work);
    const before = head(r.work);
    const beforeMain = git(r.work, ['rev-parse', 'refs/heads/main']).out.trim();
    // Drop c3 from main's history by replaying c4 onto c2: a real rewrite.
    const out = git(r.work, ['rebase', '--no-verify', '--onto', 'HEAD~2', 'HEAD~1', 'main']);
    assert.notEqual(out.code, 0, '--no-verify must not bypass the reference guard for a real rewrite');
    assert.match(out.err, /REFUSED non-fast-forward move/);
    assert.equal(git(r.work, ['rev-parse', 'refs/heads/main']).out.trim(), beforeMain, 'the branch ref must stay on the published commit');
    assert.match(git(r.work, ['status', '--short', '--branch']).out, /^## HEAD \(no branch\)/m, 'Git may leave a refused rebase detached at replayed commits');
    const aborted = git(r.work, ['rebase', '--abort']);
    assert.equal(aborted.code, 0, aborted.err);
    assert.equal(head(r.work), before, 'rebase --abort restores the original published tip');
    assert.equal(git(r.work, ['branch', '--show-current']).out.trim(), 'main');
  } finally {
    cleanup(r.base);
  }
});

test('refuses reset --hard over a published commit and leaves the branch alone', () => {
  const r = makeRepo();
  try {
    commit(r.work, 'a.txt', 'c1');
    commit(r.work, 'b.txt', 'c2');
    publish(r.work);
    commit(r.work, 'c.txt', 'c3');
    commit(r.work, 'd.txt', 'c4');
    publish(r.work);
    install(r.work);
    const before = head(r.work);
    const out = git(r.work, ['reset', '--hard', 'HEAD~1']);
    assert.notEqual(out.code, 0, 'reset should have been refused');
    assert.match(out.err, /REFUSED non-fast-forward move/);
    assert.equal(head(r.work), before, 'branch tip must not move');
  } finally {
    cleanup(r.base);
  }
});

test('refuses deleting a branch that holds unique commits', () => {
  const r = makeRepo();
  try {
    commit(r.work, 'a.txt', 'c1');
    publish(r.work);
    install(r.work);
    git(r.work, ['switch', '-q', '-c', 'backup']);
    commit(r.work, 'b.txt', 'only-on-backup');
    git(r.work, ['switch', '-q', 'main']);
    const out = git(r.work, ['branch', '-D', 'backup']);
    assert.notEqual(out.code, 0, 'deletion should have been refused');
    assert.match(out.err, /REFUSED delete of refs\/heads\/backup/);
    assert.equal(git(r.work, ['rev-parse', '--verify', 'backup']).code, 0);
  } finally {
    cleanup(r.base);
  }
});

test('a git query failure in pre-rebase fails closed', () => {
  const r = hookOutsideRepo('pre-rebase', ['HEAD~1', 'main']);
  assert.notEqual(r.code, 0, 'a broken git environment must not pass the guard');
  assert.match(r.err, /FAIL-CLOSED/);
});

test('a git query failure in reference-transaction fails closed', () => {
  const input = '1'.repeat(40) + ' ' + '2'.repeat(40) + ' refs/heads/main\n';
  const r = hookOutsideRepo('reference-transaction', ['prepared'], input);
  assert.notEqual(r.code, 0, 'a broken git environment must not pass the ref guard');
  assert.match(r.err, /FAIL-CLOSED/);
});

test('a git query failure in pre-push fails closed', () => {
  const input = 'refs/heads/main ' + '1'.repeat(40) + ' refs/heads/main ' + '2'.repeat(40) + '\n';
  const r = hookOutsideRepo('pre-push', [], input);
  assert.notEqual(r.code, 0, 'a broken git environment must not pass the push guard');
  assert.match(r.err, /FAIL-CLOSED/);
});

test('allows deleting a fully merged branch', () => {
  const r = makeRepo();
  try {
    commit(r.work, 'a.txt', 'c1');
    publish(r.work);
    install(r.work);
    git(r.work, ['branch', 'merged']);
    const out = git(r.work, ['branch', '-D', 'merged']);
    assert.equal(out.code, 0, out.err);
  } finally {
    cleanup(r.base);
  }
});

test('the ref deletion escape works for one branch deletion', () => {
  const r = makeRepo();
  try {
    commit(r.work, 'a.txt', 'c1');
    publish(r.work);
    install(r.work);
    git(r.work, ['switch', '-q', '-c', 'backup']);
    commit(r.work, 'b.txt', 'only-on-backup');
    git(r.work, ['switch', '-q', 'main']);
    const out = git(r.work, ['branch', '-D', 'backup'], { ALLOW_REF_DELETE: '1' });
    assert.equal(out.code, 0, out.err);
    assert.notEqual(git(r.work, ['rev-parse', '--verify', 'backup']).code, 0);
  } finally {
    cleanup(r.base);
  }
});

test('refuses moving or deleting a tag and honours the one-command escapes', () => {
  const r = makeRepo();
  try {
    commit(r.work, 'a.txt', 'c1');
    assert.equal(git(r.work, ['tag', 'v-test']).code, 0);
    commit(r.work, 'b.txt', 'c2');
    install(r.work);
    const before = git(r.work, ['rev-parse', 'v-test']).out.trim();
    const moved = git(r.work, ['tag', '-f', 'v-test']);
    assert.notEqual(moved.code, 0, 'moving an existing tag should be refused');
    assert.match(moved.err, /REFUSED move of tag refs\/tags\/v-test/);
    assert.equal(git(r.work, ['rev-parse', 'v-test']).out.trim(), before);
    const movedOk = git(r.work, ['tag', '-f', 'v-test'], { ALLOW_TAG_REWRITE: '1' });
    assert.equal(movedOk.code, 0, movedOk.err);
    assert.equal(git(r.work, ['rev-parse', 'v-test']).out.trim(), head(r.work));
    const deleted = git(r.work, ['tag', '-d', 'v-test']);
    assert.notEqual(deleted.code, 0, 'deleting a tag should be refused');
    assert.match(deleted.err, /REFUSED delete of tag refs\/tags\/v-test/);
    assert.equal(git(r.work, ['rev-parse', '--verify', 'v-test']).code, 0);
    const deletedOk = git(r.work, ['tag', '-d', 'v-test'], { ALLOW_REF_DELETE: '1' });
    assert.equal(deletedOk.code, 0, deletedOk.err);
    const fresh = git(r.work, ['tag', 'v-new']);
    assert.equal(fresh.code, 0, 'creating a new tag must still work: ' + fresh.err);
  } finally {
    cleanup(r.base);
  }
});

test('refuses moving or deleting a remote tag and honours the one-command escapes', () => {
  const r = makeRepo();
  try {
    commit(r.work, 'a.txt', 'c1');
    assert.equal(git(r.work, ['tag', 'v-pub']).code, 0);
    assert.equal(git(r.work, ['push', '-q', 'origin', 'v-pub']).code, 0);
    const oldTag = git(r.remote, ['rev-parse', 'refs/tags/v-pub']).out.trim();
    install(r.work);
    commit(r.work, 'b.txt', 'c2');
    assert.equal(git(r.work, ['tag', '-f', 'v-pub'], { ALLOW_TAG_REWRITE: '1' }).code, 0);
    const refused = git(r.work, ['push', '--force', 'origin', 'v-pub']);
    assert.notEqual(refused.code, 0, 'moving a remote tag should be refused');
    assert.match(refused.err, /REFUSED move of remote tag refs\/tags\/v-pub/);
    assert.equal(git(r.remote, ['rev-parse', 'refs/tags/v-pub']).out.trim(), oldTag);
    const allowed = git(r.work, ['push', '--force', 'origin', 'v-pub'], { ALLOW_TAG_REWRITE: '1' });
    assert.equal(allowed.code, 0, allowed.err);
    const deleted = git(r.work, ['push', 'origin', '--delete', 'v-pub']);
    assert.notEqual(deleted.code, 0, 'deleting a remote tag should be refused');
    assert.match(deleted.err, /REFUSED delete of remote tag refs\/tags\/v-pub/);
    const deletedOk = git(r.work, ['push', 'origin', '--delete', 'v-pub'], { ALLOW_REMOTE_DELETE: '1' });
    assert.equal(deletedOk.code, 0, deletedOk.err);
  } finally {
    cleanup(r.base);
  }
});

test('allows an ordinary commit', () => {
  const r = makeRepo();
  try {
    commit(r.work, 'a.txt', 'c1');
    publish(r.work);
    install(r.work);
    commit(r.work, 'b.txt', 'c2');
    assert.equal(git(r.work, ['log', '-1', '--format=%s']).out.trim(), 'c2');
  } finally {
    cleanup(r.base);
  }
});

test('the rewrite escape works for one command only', () => {
  const r = makeRepo();
  try {
    commit(r.work, 'a.txt', 'c1');
    commit(r.work, 'b.txt', 'c2');
    publish(r.work);
    commit(r.work, 'c.txt', 'c3');
    commit(r.work, 'd.txt', 'c4');
    publish(r.work);
    install(r.work);
    const out = git(r.work, ['reset', '--hard', 'HEAD~1'], { ALLOW_REF_REWRITE: '1' });
    assert.equal(out.code, 0, out.err);
    assert.equal(git(r.work, ['log', '-1', '--format=%s']).out.trim(), 'c3');
    const again = git(r.work, ['reset', '--hard', 'HEAD~2']);
    assert.notEqual(again.code, 0, 'the escape must not persist');
  } finally {
    cleanup(r.base);
  }
});

test('refuses a force push and honours its escape', () => {
  const r = makeRepo();
  try {
    commit(r.work, 'a.txt', 'c1');
    commit(r.work, 'b.txt', 'c2');
    publish(r.work);
    commit(r.work, 'c.txt', 'c3');
    publish(r.work);
    install(r.work);
    assert.equal(git(r.work, ['reset', '--hard', 'HEAD~1'], { ALLOW_REF_REWRITE: '1' }).code, 0);
    const refused = git(r.work, ['push', '--force', 'origin', 'main']);
    assert.notEqual(refused.code, 0, 'force push should have been refused');
    assert.match(refused.err, /REFUSED non-fast-forward push/);
    const allowed = git(r.work, ['push', '--force', 'origin', 'main'], { ALLOW_FORCE_PUSH: '1' });
    assert.equal(allowed.code, 0, allowed.err);
  } finally {
    cleanup(r.base);
  }
});

test('refuses deleting a remote branch and honours its one-command escape', () => {
  const r = makeRepo();
  try {
    commit(r.work, 'a.txt', 'c1');
    publish(r.work);
    install(r.work);
    assert.equal(git(r.work, ['switch', '-q', '-c', 'topic']).code, 0);
    commit(r.work, 'b.txt', 'topic-tip');
    assert.equal(git(r.work, ['push', '-q', '-u', 'origin', 'topic']).code, 0);
    assert.equal(git(r.work, ['switch', '-q', 'main']).code, 0);
    const refused = git(r.work, ['push', 'origin', '--delete', 'topic']);
    assert.notEqual(refused.code, 0, 'remote deletion should have been refused');
    assert.match(refused.err, /REFUSED delete of remote branch refs\/heads\/topic/);
    assert.match(git(r.work, ['ls-remote', '--heads', 'origin', 'topic']).out, /refs\/heads\/topic/);
    const allowed = git(r.work, ['push', 'origin', '--delete', 'topic'], { ALLOW_REMOTE_DELETE: '1' });
    assert.equal(allowed.code, 0, allowed.err);
    assert.equal(git(r.work, ['ls-remote', '--heads', 'origin', 'topic']).out.trim(), '');
  } finally {
    cleanup(r.base);
  }
});

test('installer round-trips in a throwaway repository', () => {
  const base = mkdtempSync(path.join(os.tmpdir(), 'mgd-guards-installer-'));
  try {
    mkdirSync(path.join(base, 'scripts'), { recursive: true });
    cpSync(path.join(ROOT, '.githooks'), path.join(base, '.githooks'), { recursive: true });
    cpSync(path.join(ROOT, 'scripts', 'git-guards.mjs'), path.join(base, 'scripts', 'git-guards.mjs'));
    assert.equal(git(base, ['init', '-q', '-b', 'main', '.']).code, 0);
    git(base, ['config', 'user.name', 'Guard Test']);
    git(base, ['config', 'user.email', 'guard@test.invalid']);
    writeFileSync(path.join(base, 'a.txt'), 'a\n');
    git(base, ['add', 'a.txt']);
    git(base, ['commit', '-q', '-m', 'c1']);

    const node = (args) => spawnSync(process.execPath, ['scripts/git-guards.mjs', ...args], {
      cwd: base, encoding: 'utf8', env: ENV, windowsHide: true,
    });

    assert.equal(node(['install']).status, 0);
    assert.equal(git(base, ['config', '--get', 'core.hooksPath']).out.trim(), '.githooks');
    assert.equal(node(['check']).status, 0);
    assert.equal(node(['uninstall']).status, 0);
    assert.equal(git(base, ['config', '--get', 'core.hooksPath']).code, 1);
    assert.equal(node(['check']).status, 1);
  } finally {
    cleanup(base);
  }
});

test('installer fails closed when git cannot write core.hooksPath', () => {
  const base = mkdtempSync(path.join(os.tmpdir(), 'mgd-guards-config-lock-'));
  try {
    mkdirSync(path.join(base, 'scripts'), { recursive: true });
    cpSync(path.join(ROOT, '.githooks'), path.join(base, '.githooks'), { recursive: true });
    cpSync(path.join(ROOT, 'scripts', 'git-guards.mjs'), path.join(base, 'scripts', 'git-guards.mjs'));
    assert.equal(git(base, ['init', '-q', '-b', 'main', '.']).code, 0);
    git(base, ['config', 'user.name', 'Guard Test']);
    git(base, ['config', 'user.email', 'guard@test.invalid']);
    writeFileSync(path.join(base, 'a.txt'), 'a\n');
    git(base, ['add', 'a.txt']);
    git(base, ['commit', '-q', '-m', 'c1']);
    const node = (args) => spawnSync(process.execPath, ['scripts/git-guards.mjs', ...args], {
      cwd: base, encoding: 'utf8', env: ENV, windowsHide: true,
    });
    const lock = path.join(base, '.git', 'config.lock');
    writeFileSync(lock, 'busy');
    const blocked = node(['install']);
    assert.notEqual(blocked.status, 0, 'a config write failure must not exit 0');
    assert.match(blocked.stderr, /failed to update core\.hooksPath/);
    assert.doesNotMatch(blocked.stdout, /installed/);
    assert.equal(git(base, ['config', '--get', 'core.hooksPath']).code, 1);
    rmSync(lock, { force: true });
    assert.equal(node(['install']).status, 0);
    writeFileSync(lock, 'busy');
    const blockedUninstall = node(['uninstall']);
    assert.notEqual(blockedUninstall.status, 0, 'a failed uninstall must not claim success');
    assert.match(blockedUninstall.stderr, /failed to update core\.hooksPath/);
    assert.equal(git(base, ['config', '--get', 'core.hooksPath']).out.trim(), '.githooks');
    rmSync(lock, { force: true });
    assert.equal(node(['uninstall']).status, 0);
  } finally {
    cleanup(base);
  }
});

// Git for Windows runs a hook from its shebang whatever the mode, so a 100644
// hook passes every test on Windows and is silently ignored on Linux. Pin the
// mode in the index: a POSIX checkout needs the executable bit to run a hook.
test('the hook files are executable in the git index', () => {
  const r = git(ROOT, ['ls-files', '-s', '.githooks']);
  assert.equal(r.code, 0, r.err);
  const rows = r.out.trim().split(/\r?\n/).filter(Boolean);
  assert.equal(rows.length, 3, 'expected the three hooks, got: ' + rows.join(' | '));
  for (const row of rows) assert.match(row, /^100755 /, 'POSIX git ignores a non-executable hook: ' + row);
});
