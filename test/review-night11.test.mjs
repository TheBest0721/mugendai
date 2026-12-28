import test from 'node:test';
import assert from 'node:assert/strict';
import os from 'node:os';
import path from 'node:path';
import { mkdtemp, mkdir, writeFile, rm, stat } from 'node:fs/promises';
import { pathToFileURL } from 'node:url';
import { validateReport } from '../methodology/conformance/lib.mjs';
import { scrub } from '../lib/l4.mjs';

// Night11 AGY claims audit (b2) findings C1, C6, C7, C12. Every assertion here
// failed before the matching fix; see _analysis/night11-20261228/README.md.

const ADAPTER = path.resolve('adapters', 'dsh', 'lib.mjs');
let hasAdapter = false;
try { hasAdapter = (await stat(ADAPTER)).isFile(); } catch {}
async function adapter() { return (await import(pathToFileURL(ADAPTER).href)).detectDshConflicts; }

test('validateReport enforces the schema it claims to enforce, and allows empty notClaimed/unknowns', { skip: !hasAdapter }, async () => {
  const home = await mkdtemp(path.join(os.tmpdir(), 'mgd-schema-night11-'));
  try {
    const detect = await adapter();
    const report = await detect(home, { sampledAt: '2026-12-09T00:00:00.000Z' });
    assert.deepEqual(validateReport(report), [], 'a generated report must stay valid');
    const clone = () => JSON.parse(JSON.stringify(report));
    const broken = [];
    let d = clone(); delete d.generatedAt; broken.push(['missing top-level generatedAt', d]);
    d = clone(); d.conflicts[0].domain = 'bogus'; broken.push(['unknown domain enum', d]);
    d = clone(); d.conflicts[0].detection.exit = '0'; broken.push(['detection.exit must be integer', d]);
    d = clone(); delete d.conflicts[0].owner.kind; broken.push(['nested required owner.kind', d]);
    d = clone(); d.conflicts[0].advantage.comparable = 'no'; broken.push(['advantage.comparable must be boolean', d]);
    d = clone(); d.evidence[0] = {}; broken.push(['evidence item required fields', d]);
    d = clone(); d.evidence[0].kind = 'nonsense'; broken.push(['evidence kind enum', d]);
    d = clone(); d.conflicts[0].unexpected = true; broken.push(['additionalProperties false', d]);
    d = clone(); d.constructor = 'sneaky'; broken.push(['a prototype-named extra key must not bypass additionalProperties', d]);
    d = clone(); d.generatedAt = 'not-a-date'; broken.push(['generatedAt must be a date-time string', d]);
    for (const loose of ['2026-12-09', '2026', '1', 'today 2026', '2026-12-09T00:00:00']) {
      d = clone(); d.generatedAt = loose; broken.push(['a non-RFC3339 date must be rejected: ' + loose, d]);
    }
    for (const [label, bad] of broken) assert.ok(validateReport(bad).length > 0, label + ' must be reported');
    d = clone(); d.conflicts[0].notClaimed = []; d.conflicts[0].unknowns = [];
    assert.deepEqual(validateReport(d), [], 'the schema allows empty arrays');
  } finally { await rm(home, { recursive: true, force: true }); }
});

test('l4 scrub removes absolute paths in error-style strings (arbitrary POSIX, forward-slash, UNC, file URL, spaces)', () => {
  const cases = [
    ['manifest /opt/alice/mugendai.json missing', 'alice'],
    ['Command failed: C:\\Users\\Alice Smith\\node.exe probe.mjs', 'Alice Smith'],
    ['see C:/Users/alice/secret', 'alice'],
    ['unc \\\\fileserver\\alice-share\\x', 'fileserver'],
    ['file url file:///opt/alice/x', 'alice'],
    ['temp /tmp/alice/state', 'alice'],
  ];
  for (const [input, leak] of cases) {
    const out = scrub(input, { max: 0 });
    assert.ok(!out.toLowerCase().includes(leak.toLowerCase()), JSON.stringify(input) + ' leaked ' + leak + ': ' + out);
    assert.match(out, /<path/, 'must show a path placeholder: ' + out);
  }
  assert.equal(scrub('0 issue(s) over 26 file(s)', { max: 0 }), '0 issue(s) over 26 file(s)');
  assert.equal(scrub('1 conflict(s), schema mugendai.conflict-report/1', { max: 0 }), '1 conflict(s), schema mugendai.conflict-report/1');
  assert.ok(scrub('see https://github.com/x/y', { max: 0 }).includes('https://github.com/x/y'), 'ordinary URLs survive');
});

test('session-compressed reports the observed count, and a capped count is a lower bound', { skip: !hasAdapter }, async () => {
  const home = await mkdtemp(path.join(os.tmpdir(), 'mgd-session-count-night11-'));
  try {
    const dir = path.join(home, 'sessions', 's1');
    await mkdir(dir, { recursive: true });
    for (const name of ['00.jsonl.zstd', '01.jsonl.zstd', '02.jsonl.zstd', '03.jsonl.zstd']) await writeFile(path.join(dir, name), 'zstd');
    const detect = await adapter();
    const capped = await detect(home, { sampledAt: '2026-12-09T00:00:00.000Z', sessionFileLimit: 2 });
    const cc = capped.conflicts.find((c) => c.id === 'session-compressed');
    assert.match(cc.summary, /lower bound/);
    assert.match(cc.summary, /\b2\b/, 'the observed capped count (2) must be in the summary: ' + cc.summary);
    const full = await detect(home, { sampledAt: '2026-12-09T00:00:00.000Z', sessionFileLimit: 4 });
    const fc = full.conflicts.find((c) => c.id === 'session-compressed');
    assert.match(fc.summary, /\b4\b/, 'the observed count (4) must be in the summary: ' + fc.summary);
  } finally { await rm(home, { recursive: true, force: true }); }
});

test('adapter honours MUGENDAI_DSH_VERSION when the DSH home is missing', { skip: !hasAdapter }, async () => {
  const missing = path.join(os.tmpdir(), 'mgd-missing-home-night11-' + process.pid);
  const old = process.env.MUGENDAI_DSH_VERSION;
  process.env.MUGENDAI_DSH_VERSION = '9.9.9-night11';
  try {
    const detect = await adapter();
    const report = await detect(missing, { sampledAt: '2026-12-09T00:00:00.000Z' });
    assert.equal(report.host.version, '9.9.9-night11');
    assert.match(report.host.source, /env:MUGENDAI_DSH_VERSION/);
  } finally {
    if (old === undefined) delete process.env.MUGENDAI_DSH_VERSION; else process.env.MUGENDAI_DSH_VERSION = old;
  }
});

test('l4 scrub covers non-http URL schemes and does not eat prose or globs (b3 N1/N2)', () => {
  const leaks = [
    ['smb://fileserver/alice-share/x', ['fileserver', 'alice-share']],
    ['ftp://host.example/alice/file', ['host.example', 'alice']],
    ['foo://server/share/secret', ['server', 'secret']],
  ];
  for (const [input, words] of leaks) {
    const out = scrub(input, { max: 0 });
    for (const w of words) assert.ok(!out.includes(w), JSON.stringify(input) + ' leaked ' + w + ': ' + out);
    assert.ok(out.includes('<path>'), 'must show a path placeholder: ' + out);
  }
  for (const keep of ['2 files / 1 dir', 'real-host: warn (empty / missing)', 'checked profiles/*/node_modules/@deepseek-ai/dsh/package.json']) {
    assert.equal(scrub(keep, { max: 0 }), keep, 'ordinary text / glob must survive: ' + keep);
  }
});

test('l4 scrub does not hide local paths glued to an http(s) URL, NUL-prefixed paths, or loose dates (b4 N8/N9/N3)', () => {
  const glued = [
    'https://example.com/a,file:///opt/alice/x',
    'https://example.com/a,C:\\\\Users\\\\alice\\\\x',
    'https://example.com/a,/home/alice/x',
    'https://example.com/a;file:///home/alice/secret',
    'https://example.com/a;smb://fileserver/alice/x',
    'https://example.com/a)/opt/alice/x',
    'https://example.com/?u=file:///opt/alice/x',
  ];
  for (const input of glued) assert.ok(!scrub(input, { max: 0 }).includes('alice'), 'glued local path leaked: ' + scrub(input, { max: 0 }));
  assert.ok(!scrub('a\u0000/opt/alice/secret', { max: 0 }).includes('alice'), 'NUL-prefixed path must still be scrubbed');
  assert.ok(!scrub('a\u0000\\\\alice\\\\secret', { max: 0 }).includes('alice'), 'NUL-prefixed UNC must still be scrubbed');
});

