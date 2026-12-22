import path from 'node:path';
import { readFile } from 'node:fs/promises';
import { fileURLToPath } from 'node:url';
import { detectConflicts, validateReport, plan } from './lib.mjs';

const here = path.dirname(fileURLToPath(import.meta.url));
const args = process.argv.slice(2);
const rootIndex = args.indexOf('--root');
const root = rootIndex >= 0 ? path.resolve(args[rootIndex + 1]) : path.resolve(here, '..', 'fixtures', 'toy-host');
const report = await detectConflicts(root, { sampledAt: '2026-12-09T00:00:00.000Z' });
const errors = validateReport(report);
if (errors.length) {
  console.error(JSON.stringify({ ok: false, errors }, null, 2));
  process.exit(1);
}
const expected = JSON.parse(await readFile(path.join(root, 'expected.json'), 'utf8'));
const actual = new Set(report.conflicts.map((c) => c.id));
const missing = expected.conflicts.filter((id) => !actual.has(id));
const extra = [...actual].filter((id) => !expected.conflicts.includes(id));
if (missing.length || extra.length) {
  console.error('conflict set mismatch; missing=' + JSON.stringify(missing) + ' extra=' + JSON.stringify(extra));
  process.exit(1);
}
console.log(JSON.stringify(args.includes('--plan') ? plan(report, { root }) : report, null, 2));
