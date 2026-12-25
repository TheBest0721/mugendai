import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

// Regressions from the 2026-12-25 night second-stage cold-start walkthrough:
// L4-PROTOCOL.md must let a first-time user check the published bytes with the
// OS hash tool before unpacking, and must describe l4's real disk side effects.

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const PROTOCOL_PATH = process.env.MUGENDAI_DOC_PROTOCOL || path.join(ROOT, 'docs', 'L4-PROTOCOL.md');
const PROTOCOL = readFileSync(PROTOCOL_PATH, 'utf8');
const SHA = 'b1daec7ec76650de52548f61cf720394c30f33ca6395f22d3c3a0a1210d83116';

test('L4-PROTOCOL gives the full v0.8.7 digest and an OS hash pre-check before tar', () => {
  assert.ok(PROTOCOL.includes(SHA), 'full 64-hex digest must be printed');
  assert.ok(!PROTOCOL.includes('b1daec7e…d83116'), 'truncated digest must not be the only form');
  const native = PROTOCOL.indexOf('Get-FileHash -Algorithm SHA256');
  assert.ok(native > 0, 'PowerShell hash pre-check');
  assert.ok(PROTOCOL.includes('sha256sum mugendai-0.8.7.tgz'), 'POSIX hash pre-check');
  const tar = PROTOCOL.indexOf('tar -xzf mugendai-0.8.7.tgz');
  assert.ok(tar > 0 && native < tar, 'native hash check appears before tar extraction');
  const confirm = PROTOCOL.indexOf('### Confirm the bytes first');
  assert.ok(confirm > 0 && PROTOCOL.indexOf('Get-FileHash -Algorithm SHA256', confirm + 1) > confirm, 'the confirm section repeats the native check');
});

test('L4-PROTOCOL describes l4 side effects as stdout and an empty ~/.mugendai dir', () => {
  assert.ok(!PROTOCOL.includes('and the report file'), 'no phantom report file');
  assert.ok(!PROTOCOL.includes('removes what it wrote'), 'no claim that the state dir is removed');
  assert.ok(PROTOCOL.includes('printed to stdout'), 'report goes to stdout');
  assert.ok(PROTOCOL.includes('empty directory'), 'empty state dir is described');
  assert.ok(PROTOCOL.includes('empty ~/.mugendai directory stays'), 'empty dir stays');
});
