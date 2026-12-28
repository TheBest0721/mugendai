import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

// Night13 (2026-12-29) first-use doc pass. These pin the five leftover b1
// cold-read friction items plus the README positioning wording that still
// said 'v0 has only one thing' after the methodology layer had shipped.
// Evidence: _analysis/night13-20261229/README.md.

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const README = readFileSync(path.join(ROOT, 'README.md'), 'utf8');
const NMV = readFileSync(path.join(ROOT, 'docs', 'NEW-MACHINE-VALIDATION.md'), 'utf8');
const L4E = readFileSync(path.join(ROOT, 'docs', 'L4-EVIDENCE.md'), 'utf8');
const ISSUE_URL = 'https://github.com/TheBest0721/mugendai/issues/new?template=l4-report.yml';

test('README states the current main line and the optional methodology layer instead of v0 has only one thing', () => {
  assert.ok(!README.includes('v0 只有一个东西'), 'the stale positioning line is gone');
  const head = README.slice(0, README.indexOf('## 为什么先做探针'));
  assert.ok(head.includes('环境探针'));
  assert.ok(head.includes('methodology'), 'mentions the optional methodology layer');
  assert.ok(head.includes('apply 试点'), 'does not hide the bounded apply pilot');
});

test('README puts the source-available licence notice before the quick start', () => {
  const beforeQuick = README.slice(0, README.indexOf('## 快速开始'));
  assert.ok(beforeQuick.includes('MITNC-1.0'), 'README top names MITNC-1.0');
  assert.ok(beforeQuick.includes('not OSI-approved'), 'README top says it is not OSI-approved');
  assert.ok(beforeQuick.includes('CC BY 4.0'), 'README top names the methodology licence');
});

test('README quick start includes version and check, and explains the check --json fields and verify-artifact exit 64', () => {
  const start = README.indexOf('## 快速开始');
  const end = README.indexOf('## 安装与自检');
  assert.ok(start > 0 && end > start);
  const quick = README.slice(start, end);
  assert.ok(quick.includes('node bin/mugendai.mjs version'));
  assert.ok(quick.includes('node bin/mugendai.mjs check'));
  assert.ok(quick.includes('check --json'));
  for (const field of ['ok', 'files', 'issues', 'lockEnforced']) assert.ok(quick.includes('`' + field + '`'), 'check --json field ' + field);
  assert.ok(/verify-artifact[^\n]*64|64[^\n]*verify-artifact|退出 64/.test(quick), 'verify-artifact exit 64 is documented');
});

test('README explains the maintenance scripts and toy-host fixture shipped in the tarball', () => {
  for (const s of ['scripts/git-guards.mjs', 'scripts/run-tests.mjs', 'scripts/version-check.mjs', 'methodology/fixtures/toy-host/', 'mugendai.lock.json', '.githooks/', 'core.hooksPath']) {
    assert.ok(README.includes(s), 'README must name ' + s);
  }
  assert.ok(/锁哈希|锁.*哈希/.test(README), 'says the lock pins them');
  assert.ok(README.includes('不调用这些脚本'), 'says the default commands do not invoke them');
});

test('NEW-MACHINE-VALIDATION opens with a five-minute quickstart before the long sections', () => {
  const qs = NMV.indexOf('## 五分钟 quickstart');
  const first = NMV.indexOf('## 1. 先看结论');
  assert.ok(qs > 0 && first > qs, 'quickstart is at the top');
  const block = NMV.slice(qs, first);
  assert.ok(block.includes('Get-FileHash -Algorithm SHA256'), 'Windows hash check');
  assert.ok(block.includes('sha256sum -c -'), 'Linux hash check');
  assert.ok(block.includes('shasum -a 256 -c -'), 'macOS hash check');
  assert.ok(block.indexOf('Get-FileHash') < block.indexOf('tar -xzf'), 'hash check precedes tar');
  assert.ok(block.includes('tar -xzf mugendai-0.8.9.tgz'));
  assert.ok(block.includes('l4 --json'));
  assert.ok(block.includes('version'));
  assert.ok(block.includes(ISSUE_URL), 'the quickstart links the L4 issue template');
});

test('L4-EVIDENCE L2+ table has a Version column and the old row names 0.7.2', () => {
  const lines = L4E.split('\n');
  assert.ok(lines.includes('| Date | Environment | Host home | Profiles | Version | Result |'));
  const row = lines.find((line) => line.startsWith('| 2026-12-13 |'));
  assert.ok(row, 'the 2026-12-13 clean-host row exists');
  assert.ok(row.includes('| 0.7.2 |'), 'the row names the version it ran');
  assert.equal(row.split('|').length, 8, 'six columns including the outer pipes');
});
