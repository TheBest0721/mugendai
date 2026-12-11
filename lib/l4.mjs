// L4 report: the one document an outside user can paste back.
// Pure data — no fs, no os, no child processes — so the kernel stays testable
// without a host and the adapter stays disposable.

export const SCHEMA = 'mugendai.l4-report/1';

// A step that never produced a verdict is recorded as a gap, never as a pass.
export const STEP_IDS = ['package-integrity', 'empty-host', 'real-host', 'adapter-probe'];
export const VERDICTS = ['pass', 'fail', 'observe', 'skipped'];

// A report leaves the machine that produced it, so a path that survived the
// caller's own redaction is removed here as well. An absolute path is replaced
// whole: its tail (a name, a directory) is still identifying.
const ABSOLUTE_PATHS = [
  /[A-Za-z]:\\[^\s"']+/g,
  /\/(?:home|Users)\/[^\s"']+/g,
];

export function scrub(text, { paths = [], max = 240 } = {}) {
  if (typeof text !== 'string') return text;
  let out = text;
  for (const p of paths) {
    if (typeof p === 'string' && p.length > 0) out = out.split(p).join('<path>');
  }
  for (const re of ABSOLUTE_PATHS) out = out.replace(re, '<path>');
  out = out.replace(/\s+/g, ' ').trim();
  if (max > 0 && out.length > max) out = out.slice(0, max - 1) + '\u2026';
  return out;
}

export function assembleL4({ version, host = {}, steps, now = new Date().toISOString() }) {
  if (typeof version !== 'string' || version.length === 0) throw new Error('l4: version is required');
  if (!Array.isArray(steps) || steps.length === 0) throw new Error('l4: steps must be a non-empty array');

  const seen = new Set();
  const clean = [];
  for (const step of steps) {
    const id = step && step.id;
    if (!STEP_IDS.includes(id)) throw new Error('l4: unknown step id ' + JSON.stringify(id));
    if (seen.has(id)) throw new Error('l4: duplicate step id ' + id);
    seen.add(id);
    if (!VERDICTS.includes(step.verdict)) throw new Error('l4: step ' + id + ' has no valid verdict');
    clean.push({
      id,
      verdict: step.verdict,
      exit: Number.isInteger(step.exit) ? step.exit : null,
      detail: scrub(step.detail === undefined || step.detail === null ? '' : step.detail),
      data: step.data && typeof step.data === 'object' && !Array.isArray(step.data) ? step.data : {},
    });
  }
  for (const id of STEP_IDS) {
    if (!seen.has(id)) clean.push({ id, verdict: 'skipped', exit: null, detail: 'step not reported', data: {} });
  }
  clean.sort((a, b) => STEP_IDS.indexOf(a.id) - STEP_IDS.indexOf(b.id));

  // Only a failed step blocks the report. A skipped adapter is a gap the reader
  // can see; an observed host is data, not a verdict on the tool.
  const failed = clean.filter((s) => s.verdict === 'fail').map((s) => s.id);
  const skipped = clean.filter((s) => s.verdict === 'skipped').map((s) => s.id);
  const observed = clean.filter((s) => s.verdict === 'observe').map((s) => s.id);

  // A host with blocking findings is not a tool failure, but it is not a plain
  // pass either: a reader who sees PASS will stop looking. The status keeps both
  // facts, and the caller turns it into exit code 3.
  const hostP0 = clean
    .filter((s) => s.id === 'real-host')
    .reduce((worst, s) => Math.max(worst, Number(s.data && s.data.p0) || 0), 0);
  const status = failed.length > 0 ? 'fail' : (hostP0 > 0 ? 'pass-with-host-p0' : 'pass');
  return {
    schema: SCHEMA,
    generatedAt: now,
    kit: { name: 'mugendai', version },
    host,
    steps: clean,
    summary: { ok: failed.length === 0, status, hostP0, failed, skipped, observed },
  };
}

const MARKS = { pass: 'PASS', fail: 'FAIL', observe: 'OBS ', skipped: 'SKIP' };

export function humanL4(report) {
  const host = report.host || {};
  const lines = [];
  lines.push('mugendai l4 — external verification (' + report.kit.version + ')');
  lines.push('host: ' + (host.platform || '?') + ' ' + (host.arch || '?') + ' | node ' + (host.node || '?') + ' | ' + (host.cpus || '?') + ' cpu');
  lines.push('');
  for (const step of report.steps) lines.push('  ' + MARKS[step.verdict] + '  ' + step.id.padEnd(20) + step.detail);
  lines.push('');
  const hostP0 = report.summary.hostP0 || 0;
  lines.push('RESULT: ' + (report.summary.ok ? 'PASS' : 'FAIL')
    + (hostP0 > 0 ? ' (host: ' + hostP0 + ' P0)' : '')
    + (report.summary.failed.length ? ' — ' + report.summary.failed.join(', ') : ''));
  if (report.summary.ok && hostP0 > 0) lines.push('The tool passed; this host has ' + hostP0 + ' blocking finding(s). Exit code is 3, not 0.');
  lines.push('Next: run with --json and paste the report into the L4 issue (docs/L4-PROTOCOL.md).');
  return lines.join('\n');
}
