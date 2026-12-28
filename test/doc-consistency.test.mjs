import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

// Regressions from the 2026-12-28 night11 AGY cold read (b1): public docs must
// agree with each other and with what the code actually does. Each assertion
// below failed before the night11 doc fixes (see _analysis/night11-20261228).

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const README = readFileSync(path.join(ROOT, 'README.md'), 'utf8');
const NMV = readFileSync(path.join(ROOT, 'docs', 'NEW-MACHINE-VALIDATION.md'), 'utf8');
const PROTOCOL = readFileSync(path.join(ROOT, 'docs', 'L4-PROTOCOL.md'), 'utf8');
const ADAPTER = readFileSync(path.join(ROOT, 'adapters', 'dsh', 'README.md'), 'utf8');
const SHA = 'b58a8765dc84e1d5be4ca674548d0a1a58291251df0a8258d17869b1dc5112f1';
const ISSUE_URL = 'https://github.com/TheBest0721/mugendai/issues/new?template=l4-report.yml';

test('README quick start verifies the OS digest before unpacking and points to the published digest via L4-PROTOCOL', () => {
  assert.ok(!README.includes(SHA), 'README ships inside the tarball, so it cannot embed that tarball own digest');
  assert.ok(README.includes('https://github.com/TheBest0721/mugendai/blob/main/docs/L4-PROTOCOL.md'), 'points at the page with the full digest');
  assert.ok(!README.includes('<sha256>'), 'no unresolved digest placeholder');
  const ps = README.indexOf('Get-FileHash -Algorithm SHA256');
  const tar = README.indexOf('tar -xzf mugendai-0.8.8.tgz');
  assert.ok(ps > 0 && tar > ps, 'PowerShell hash check before tar');
  const sum = README.indexOf('sha256sum');
  assert.ok(sum > 0 && sum < tar, 'POSIX hash check before tar');
  assert.ok(README.includes('shasum -a 256'), 'macOS has no sha256sum by default');
});

test('README links docs that are not shipped in the tarball via GitHub and lists DSH_HOME', () => {
  assert.ok(README.includes('https://github.com/TheBest0721/mugendai/blob/main/docs/NEW-MACHINE-VALIDATION.md'));
  assert.ok(README.includes('DSH_HOME'), 'DSH_HOME must be in the env var list');
});

test('README write scope names the probes and explicit state writes, not apply as the only writer', () => {
  for (const s of ['.probe', 'evidence.jsonl', 'doctor.jsonl', '--update-lock']) {
    assert.ok(README.includes(s), 'README must tell the truth about: ' + s);
  }
  assert.ok(!README.includes('唯一 opt-in 写入口是 methodology 的 apply 试点'), 'apply is not the only writer');
});

test('NEW-MACHINE-VALIDATION checks the OS hash before npm install (5.1) and tar (5.1b)', () => {
  const a = NMV.indexOf('### 5.1 ');
  const b = NMV.indexOf('### 5.1b');
  const c = NMV.indexOf('### 5.2');
  assert.ok(a > 0 && b > a && c > b);
  const sec51 = NMV.slice(a, b);
  const sec51b = NMV.slice(b, c);
  assert.ok(sec51.includes('Get-FileHash -Algorithm SHA256'));
  assert.ok(sec51.indexOf('Get-FileHash') < sec51.indexOf('npm install --prefix'), 'hash before npm install');
  assert.ok(sec51b.includes('Get-FileHash -Algorithm SHA256'));
  assert.ok(sec51b.indexOf('Get-FileHash') < sec51b.indexOf('tar -xzf'), 'hash before tar');
  assert.ok(sec51b.includes('shasum -a 256') || sec51b.includes('sha256sum'));
});

test('NEW-MACHINE-VALIDATION 5.1b macOS/Linux block includes l4 --json and the test count is not stale', () => {
  const b = NMV.indexOf('### 5.1b');
  const c = NMV.indexOf('### 5.2');
  const tail = NMV.slice(b, c);
  const posixAt = tail.indexOf('macOS / Linux');
  assert.ok(posixAt > 0);
  assert.ok(tail.slice(posixAt).includes('l4 --json'), 'POSIX block must run l4 like the Windows block');
  assert.ok(!NMV.includes('213 项测试'), 'the stale 213-test count must be removed or updated');
});

test('L4-PROTOCOL empty-host pass condition matches the implementation (exit 0 or 2, zero P0)', () => {
  const row = PROTOCOL.split('\n').find((l) => l.startsWith('| empty-host |'));
  assert.ok(row, 'empty-host row exists');
  assert.match(row, /exit 0 or 2|exit 0\/2|exit 0 or 2 \(warnings only\)/i, 'document both allowed exits: ' + row);
});

test('L4-PROTOCOL names the temporary empty-host directory and says it is removed', () => {
  assert.ok(!PROTOCOL.includes('the only disk change is `~/.mugendai`'), 'l4 also creates a temp dir');
  assert.match(PROTOCOL, /temporary director/i);
  assert.ok(PROTOCOL.includes('os.tmpdir') || PROTOCOL.includes('system temp'));
});

test('L4-PROTOCOL macOS hash command uses shasum; adapter README names all version sources', () => {
  assert.ok(PROTOCOL.includes('shasum -a 256'));
  for (const s of ['MUGENDAI_DSH_VERSION', 'dsh-app-boot', 'runtime.json']) assert.ok(ADAPTER.includes(s), 'adapter README must name ' + s);
});

test('public docs give the full URL of the L4 issue template', () => {
  assert.ok(PROTOCOL.includes(ISSUE_URL), 'L4-PROTOCOL full issue URL');
  assert.ok(NMV.includes(ISSUE_URL), 'NEW-MACHINE-VALIDATION full issue URL');
});

test('b3 follow-ups: no relative docs links in README, POSIX blocks use set -e, side-effect wording is qualified', () => {
  assert.ok(!README.includes('](docs/'), 'README docs links must be absolute GitHub URLs (tarball has no docs/)');
  const a = NMV.indexOf('### 5.1 '); const b = NMV.indexOf('### 5.1b'); const c = NMV.indexOf('### 5.2');
  assert.match(NMV.slice(a, b), /```sh\nset -e/, '5.1 POSIX block must stop on a failed hash check');
  assert.match(NMV.slice(b, c), /```sh\nset -e/, '5.1b POSIX block must stop on a failed hash check');
  assert.match(PROTOCOL, /empty ~\/\.mugendai directory stays if it was empty before/, 'second side-effect paragraph qualified');
  assert.ok(!NMV.includes('b1daec7e…d83116'), 'no stale truncated v0.8.7 digest in NMV');
  assert.ok(NMV.includes(SHA), 'NMV shows the full v0.8.8 digest');
});
