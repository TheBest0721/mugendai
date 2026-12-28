import { readFile, readdir, stat } from 'node:fs/promises';
import { readFileSync } from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import { fileURLToPath } from 'node:url';

const sha = (value) => crypto.createHash('sha256').update(Buffer.isBuffer(value) ? value : String(value)).digest('hex');
const nowIso = () => new Date().toISOString();

// The methodology is versioned independently of the product that ships it, so the
// conformance report names the methodology version instead of a stale product one.
export const METHODOLOGY_VERSION = 'mugendai.methodology/1';

const stripBom = (text) => (text.charCodeAt(0) === 0xFEFF ? text.slice(1) : text);

// Keep the bytes read from disk beside the parsed value: evidence labelled
// file-hash must hash those bytes, never a re-serialisation of the object.
async function readJsonFile(file) {
  try {
    const raw = await readFile(file);
    return { value: JSON.parse(stripBom(raw.toString('utf8'))), raw };
  } catch { return null; }
}

async function listDirs(dir) {
  try {
    const entries = await readdir(dir, { withFileTypes: true });
    return entries.filter((e) => e.isDirectory()).map((e) => e.name).sort();
  } catch { return []; }
}

async function fileExists(file) {
  try { await stat(file); return true; } catch { return false; }
}

function evidenceFor(id, rel, content, sampledAt) {
  return { id, kind: 'file-hash', ref: rel, sha256: sha(content), capturedAt: sampledAt };
}

function conflictBase(command, sampledAt, hashSeed) {
  return {
    detection: { command, exit: 0, stdoutSha256: sha(hashSeed), sampledAt, repeatable: true },
    reversible: { action: 'none', backupRef: null, rollbackCmd: null, blastRadius: 'read-only' },
  };
}

// The id of a top-level patch row: a YAML scalar as a plain value, or quoted
// with ' or ". A quoted id with spaces is ONE id. The old regex stopped at the
// first whitespace, so "dup one" and dup looked like a duplicate and apply
// would delete the wrong row. A shape this small reader cannot resolve returns
// null: the row is not counted and not rewritten.
export function patchRowId(line) {
  const match = /^-\s+id:\s*(.*)$/.exec(line);
  if (!match) return null;
  const rest = match[1];
  if (rest.startsWith("'")) {
    let value = '';
    for (let index = 1; index < rest.length; index += 1) {
      if (rest[index] === "'") {
        if (rest[index + 1] === "'") { value += "'"; index += 1; continue; }
        return value === '' ? null : value;
      }
      value += rest[index];
    }
    return null; // unterminated quote: do not guess an id
  }
  if (rest.startsWith('"')) {
    let index = 1;
    let escaped = false;
    for (; index < rest.length; index += 1) {
      const char = rest[index];
      if (escaped) { escaped = false; continue; }
      if (char === '\\') { escaped = true; continue; }
      if (char === '"') break;
    }
    if (index >= rest.length) return null;
    try {
      const value = JSON.parse(rest.slice(0, index + 1));
      return typeof value === 'string' && value !== '' ? value : null;
    } catch { return null; }
  }
  // A plain scalar ends at whitespace; # starts a comment only after whitespace.
  const plain = /^(\S+)/.exec(rest);
  if (!plain || plain[1].startsWith('#')) return null;
  return plain[1];
}

// Top-level patch rows are the only rows a duplicate check may judge. Nested
// `- id:` lines under a row's config are legitimate and must not be counted.
function topLevelPatchRows(text) {
  // A leading byte-order mark is encoding noise, not part of the first row's id.
  // Without stripping it here the first row after a BOM never matches ^- and a
  // duplicate of that id is silently missed.
  const body = text.charCodeAt(0) === 0xFEFF ? text.slice(1) : text;
  const counts = new Map();
  for (const rawLine of body.split('\n')) {
    const line = rawLine.endsWith('\r') ? rawLine.slice(0, -1) : rawLine;
    const id = patchRowId(line);
    if (id === null) continue;
    counts.set(id, (counts.get(id) || 0) + 1);
  }
  return counts;
}

async function addPatchDuplicates({ root, ownerRef, rel, command, sampledAt, evidence, conflicts }) {
  let raw;
  try { raw = await readFile(path.join(root, rel)); } catch { return; }
  // A profile may itself be called "home". Its evidence id must not collide with
  // the real home patch's E-patch-home.
  const ev = evidenceFor(rel === 'cordis.patch.yml' ? 'E-patch-home' : 'E-patch-profile-' + ownerRef, rel, raw, sampledAt);
  evidence.push(ev);
  const counts = topLevelPatchRows(raw.toString('utf8'));
  const duplicated = [...counts.entries()].filter(([, count]) => count > 1).map(([id]) => id).sort();
  if (!duplicated.length) return;
  const base = conflictBase(command, sampledAt, 'patch-duplicate-row:' + ownerRef + ':' + duplicated.join(','));
  conflicts.push({
    ...base,
    id: 'patch-duplicate-row',
    domain: 'patch',
    summary: ownerRef === 'home'
      ? 'A patch row id is declared more than once in the home patch'
      : 'A patch row id is declared more than once in one profile patch',
    owner: { kind: 'host', ref: ownerRef },
    // The host-relative file this layer is. owner.ref alone is ambiguous: a
    // profile can be named "home", so plan must not guess the layer from the label.
    target: rel,
    severity: 'warn',
    mugendaiCapability: { claim: 'Counts top-level patch row ids without interpreting the patch', status: 'verified', evidenceRef: ev.id },
    advantage: { text: 'A silently shadowed row is visible before it changes behaviour', scope: 'toy-host fixture', evidenceRef: ev.id, comparable: false },
    notClaimed: ['Does not decide which declaration wins', 'Does not parse the patch body'],
    unknowns: ['Whether the later declaration is intentional'],
    decision: {
      forModel: 'Report the duplicated row ids and the owner; do not pick a winner.',
      forUser: 'Merge the declarations or remove the shadowed one.',
    },
    affected: duplicated.map((id) => ({ ref: id, detail: 'declared ' + counts.get(id) + ' times' })),
  });
}

export async function detectConflicts(root, opts = {}) {
  const sampledAt = opts.sampledAt || nowIso();
  const version = opts.version || METHODOLOGY_VERSION;
  const command = 'node methodology/conformance/run.mjs --root ' + path.relative(process.cwd(), root);
  const hostFile = await readJsonFile(path.join(root, 'host.json'));
  const host = hostFile?.value || {};
  const evidence = [];
  const conflicts = [];
  const hostEvidence = evidenceFor('E-host', 'host.json', hostFile ? hostFile.raw : JSON.stringify(host), sampledAt);
  evidence.push(hostEvidence);

  if (!host.version) {
    const base = conflictBase(command, sampledAt, 'host-version-unknown');
    conflicts.push({
      ...base,
      id: 'host-version-unknown',
      domain: 'version',
      summary: 'Host version is not declared',
      owner: { kind: 'host', ref: 'host.json' },
      severity: 'warn',
      mugendaiCapability: { claim: 'Reports unknown instead of guessing a version', status: 'verified', evidenceRef: hostEvidence.id },
      advantage: { text: 'Unknown is reported as unknown', scope: 'toy-host fixture', evidenceRef: hostEvidence.id, comparable: false },
      notClaimed: ['Does not verify API compatibility'],
      unknowns: ['The actual host version'],
      decision: { forModel: 'Report unknown; do not infer compatibility.', forUser: 'Ask the host owner for the version.' },
    });
  }

  const profiles = await listDirs(path.join(root, 'profiles'));

  for (const profile of profiles) {
    const rel = 'profiles/' + profile + '/package.json';
    const pkgFile = await readJsonFile(path.join(root, rel));
    if (!pkgFile || !pkgFile.value) continue;
    const pkg = pkgFile.value;
    const ev = evidenceFor('E-' + profile, rel, pkgFile.raw, sampledAt);
    evidence.push(ev);

    await addPatchDuplicates({
      root, ownerRef: profile, rel: 'profiles/' + profile + '/cordis.patch.yml',
      command, sampledAt, evidence, conflicts,
    });

    const seenBundles = new Set();
    for (const bundle of (pkg.dsh && pkg.dsh.profile && pkg.dsh.profile.bundles) || []) {
      if (seenBundles.has(bundle)) {
        const base = conflictBase(command, sampledAt, 'bundle-duplicate:' + profile + ':' + bundle);
        conflicts.push({
          ...base,
          id: 'bundle-duplicate',
          domain: 'namespace',
          summary: 'A bundle name appears more than once in one profile',
          owner: { kind: 'host', ref: profile },
          severity: 'warn',
          mugendaiCapability: { claim: 'Lists bundle names per profile and reports duplicates within it', status: 'verified', evidenceRef: ev.id },
          advantage: { text: 'A duplicate entry is visible before install', scope: 'toy-host fixture', evidenceRef: ev.id, comparable: false },
          notClaimed: ['Does not decide which entry should win'],
          unknowns: ['Whether the duplicate is intentional'],
          decision: { forModel: 'Report the duplicate and the profile; do not pick a winner.', forUser: 'Remove the duplicate entry or confirm it.' },
        });
      }
      seenBundles.add(bundle);
    }

    for (const [dep, spec] of Object.entries(pkg.dependencies || {})) {
      if (typeof spec !== 'string' || !/^(file|link):/.test(spec)) continue;
      const raw = spec.replace(/^(file|link):/, '');
      const abs = path.isAbsolute(raw) ? raw : path.resolve(path.join(root, 'profiles', profile), raw);
      const exists = await fileExists(abs);
      if (!exists) {
        const base = conflictBase(command, sampledAt, 'file-dep-missing:' + profile + ':' + dep);
        conflicts.push({
          ...base,
          id: 'file-dep-missing',
          domain: 'dependency',
          summary: 'A file: dependency does not resolve',
          owner: { kind: 'user', ref: profile },
          severity: 'warn',
          mugendaiCapability: { claim: 'Resolves file: and link: specs without writing the host', status: 'verified', evidenceRef: ev.id },
          advantage: { text: 'The missing target is reported before install', scope: 'toy-host fixture', evidenceRef: ev.id, comparable: false },
          notClaimed: ['Does not repair the dependency'],
          unknowns: ['Whether the dependency is still needed'],
          decision: { forModel: 'Report the unresolved spec and the profile.', forUser: 'Fix the path or remove the dependency.' },
        });
      }
      const archiveParts = path.dirname(path.normalize(raw)).split(path.sep);
      if (archiveParts.includes('archive')) {
        const base = conflictBase(command, sampledAt, 'file-dep-archive:' + profile + ':' + dep);
        conflicts.push({
          ...base,
          id: 'file-dep-archive',
          domain: 'dependency',
          summary: 'A file: dependency points into an archive directory',
          owner: { kind: 'user', ref: profile },
          severity: 'warn',
          mugendaiCapability: { claim: 'Detects archive references in file: specs', status: 'verified', evidenceRef: ev.id },
          advantage: { text: 'An active dependency on an archived object is visible', scope: 'toy-host fixture', evidenceRef: ev.id, comparable: false },
          notClaimed: ['Does not decide whether the archive may be deleted'],
          unknowns: ['Whether the archive is still in use'],
          decision: { forModel: 'Report the archive reference and the profile.', forUser: 'Decide whether to keep or migrate the dependency.' },
        });
      }
    }
  }


  await addPatchDuplicates({ root, ownerRef: 'home', rel: 'cordis.patch.yml', command, sampledAt, evidence, conflicts });

  return {
    schema: 'mugendai.conflict-report/1',
    generatedAt: sampledAt,
    subject: { name: 'mugendai', version, contract: 'mugendai.contract/1' },
    host: { version: host.version || 'unknown', source: 'host.json' },
    conflicts,
    evidence,
  };
}

const REPORT_SCHEMA = JSON.parse(readFileSync(new URL('../spec/conflict-report.schema.json', import.meta.url), 'utf8'));

// Enforce the report JSON Schema, not just whether a few keys exist. Supports the
// subset this schema uses ($ref, const, enum, type, required, properties,
// additionalProperties, items, minItems); a full engine would be a dependency.
function schemaErrors(value, schema, root, where, errors) {
  if (schema.$ref) {
    const name = schema.$ref.startsWith('#/$defs/') ? schema.$ref.slice(8) : null;
    const target = name && root.$defs ? root.$defs[name] : null;
    if (target) { schemaErrors(value, target, root, where, errors); return; }
  }
  if (Object.hasOwn(schema, 'const') && value !== schema.const) errors.push(where + ' must equal ' + JSON.stringify(schema.const));
  if (Array.isArray(schema.enum) && !schema.enum.includes(value)) errors.push(where + ' must be one of: ' + schema.enum.join(', '));
  if (schema.format === 'date-time' && typeof value === 'string'
    && !(/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(?:\.\d+)?(?:Z|[+-]\d{2}:\d{2})$/.test(value) && !Number.isNaN(Date.parse(value)))) {
    errors.push(where + ' must be a date-time string');
  }
  if (schema.type) {
    const types = Array.isArray(schema.type) ? schema.type : [schema.type];
    const ok = types.some((t) => (
      t === 'null' ? value === null
        : t === 'array' ? Array.isArray(value)
          : t === 'object' ? !!value && typeof value === 'object' && !Array.isArray(value)
            : t === 'integer' ? Number.isInteger(value)
              : t === 'number' ? typeof value === 'number' && Number.isFinite(value)
                : typeof value === t
    ));
    if (!ok) { errors.push(where + ' must be ' + types.join(' or ')); return; }
  }
  if (Array.isArray(value)) {
    if (Number.isInteger(schema.minItems) && value.length < schema.minItems) errors.push(where + ' must have at least ' + schema.minItems + ' item(s)');
    if (schema.items) for (const [index, item] of value.entries()) schemaErrors(item, schema.items, root, where + '[' + index + ']', errors);
    return;
  }
  if (value && typeof value === 'object') {
    for (const key of schema.required || []) if (!Object.hasOwn(value, key)) errors.push(where + '.' + key + ' is required');
    const props = schema.properties || {};
    for (const [key, sub] of Object.entries(props)) if (Object.hasOwn(value, key)) schemaErrors(value[key], sub, root, where + '.' + key, errors);
    if (schema.additionalProperties === false) for (const key of Object.keys(value)) if (!Object.hasOwn(props, key)) errors.push(where + '.' + key + ' is not allowed');
  }
}

export function validateReport(report) {
  if (!report || typeof report !== 'object' || Array.isArray(report)) return ['report is not an object'];
  const errors = [];
  // Reports can come from outside (a probe another host wrote). The validator
  // describes a malformed shape as errors; it must not throw a TypeError before
  // the caller can report what is wrong.
  schemaErrors(report, REPORT_SCHEMA, REPORT_SCHEMA, 'report', errors);
  // A reference must point at an evidence entry, not merely have the right shape.
  const isObject = (value) => !!value && typeof value === 'object' && !Array.isArray(value);
  const evidenceList = Array.isArray(report.evidence) ? report.evidence : [];
  const evidenceIds = new Set(evidenceList.filter((e) => isObject(e) && typeof e.id === 'string').map((e) => e.id));
  const conflictList = Array.isArray(report.conflicts) ? report.conflicts : [];
  for (const [index, conflict] of conflictList.entries()) {
    if (!isObject(conflict)) continue;
    const where = 'conflicts[' + index + ']';
    if (isObject(conflict.mugendaiCapability) && !evidenceIds.has(conflict.mugendaiCapability.evidenceRef)) errors.push(where + '.mugendaiCapability.evidenceRef is not in evidence');
    if (isObject(conflict.advantage) && !evidenceIds.has(conflict.advantage.evidenceRef)) errors.push(where + '.advantage.evidenceRef is not in evidence');
  }
  return errors;
}

const PLAN_SCHEMA = 'mugendai.plan/1';
const VERIFY_SCHEMA = 'mugendai.verify/1';

function shellArg(value) {
  const text = String(value);
  if (text.includes('"')) throw new Error('path contains a double quote');
  return '"' + text + '"';
}

// A journal id is deterministic from the action that caused it. The plan can
// therefore carry the exact rollback command before apply creates the journal.
export function journalIdFor(action) {
  return sha([action && action.id, action && action.target, action && action.beforeSha256].join('\u0000')).slice(0, 16);
}

export function rollbackCommandFor({ root = null, journalId } = {}) {
  const cli = fileURLToPath(new URL('./apply.mjs', import.meta.url));
  const parts = [shellArg(process.execPath), shellArg(cli), 'rollback', '--journal-id', shellArg(journalId)];
  if (root) parts.push('--root', shellArg(path.resolve(root)));
  parts.push('--confirm');
  return parts.join(' ');
}

// The patch layer a conflict points at, as a host-relative path. A report that
// knows its layer carries `target`; the owner label alone is ambiguous because a
// profile may itself be called "home". Older reports fall back to the label.
const PATCH_TARGET_RE = /^(?:cordis\.patch\.yml|profiles\/[^/]+\/cordis\.patch\.yml)$/;

function patchTargetFor(conflict) {
  if (conflict.target !== undefined) {
    if (typeof conflict.target === 'string' && PATCH_TARGET_RE.test(conflict.target) && !conflict.target.split('/').includes('..')) return conflict.target;
    return null; // an explicit target outside the whitelist is refused, not guessed
  }
  const owner = conflict.owner && conflict.owner.ref;
  if (owner === 'home') return 'cordis.patch.yml';
  // An invocation overlay is labelled "overlay/<basename>" and is not a host file.
  // It has no persistent target: planning one would invent a path under profiles/.
  if (typeof owner !== 'string' || !owner || owner.includes('/') || owner.includes('\\') || owner === '.' || owner === '..') return null;
  return 'profiles/' + owner + '/cordis.patch.yml';
}

function reasonFor(conflict) {
  switch (conflict.id) {
    case 'file-dep-missing': return 'A path must be fixed by the host owner; the plan cannot invent one.';
    case 'file-dep-archive': return 'Whether the archive is still in use is unknown; the plan does not move files.';
    case 'bundle-duplicate': return 'Which duplicate entry should win is unknown; the plan does not pick one.';
    case 'bundle-patch-missing': return 'The missing patch file belongs to the bundle; reinstall the bundle instead of writing a guessed file.';
    case 'profile-manifest-unreadable': return 'A corrupt manifest must be repaired by its owner; the plan does not rewrite it.';
    case 'host-home-missing': return 'A missing host is not created by a probe.';
    case 'host-version-unknown': return 'An unknown version stays unknown; the plan does not guess one.';
    case 'session-compressed': return 'Sessions are read-only input; the plan does not decompress them.';
    case 'profile-backup': return 'Backups are the owner\'s data; the plan does not delete them.';
    case 'patch-duplicate-row': return 'The duplicate row is in a --patch overlay; it exists only for that invocation and the host has no file to rewrite.';
    default: return 'No reversible action is defined for this conflict.';
  }
}

function plannedAction(conflict, report, index) {
  const id = 'plan:' + conflict.id + ':' + (conflict.owner && conflict.owner.ref ? conflict.owner.ref : index);
  if (conflict.id === 'patch-duplicate-row') {
    const target = patchTargetFor(conflict);
    if (target !== null) {
      const evidence = (report.evidence || []).find((entry) => entry.ref === target);
      return {
        id,
        kind: 'config-only',
        target,
        beforeSha256: evidence ? evidence.sha256 : null,
        afterSha256: null,
        backupRef: target + '.mugendai.bak',
        rollbackCmd: null,
        blastRadius: target === 'cordis.patch.yml' ? 'host' : 'profile',
        dryRun: true,
      };
    }
  }
  return {
    id,
    kind: 'none',
    target: null,
    beforeSha256: null,
    afterSha256: null,
    backupRef: null,
    rollbackCmd: null,
    blastRadius: 'read-only',
    dryRun: true,
    reason: reasonFor(conflict),
  };
}

// plan turns a validated conflict report into dry-run actions. It never writes and
// never invents a change: a conflict without a defined reversible fix becomes a
// "none" action that says why.
export function plan(report, opts = {}) {
  const errors = validateReport(report);
  if (errors.length) throw new Error('plan needs a valid conflict report: ' + errors.join('; '));
  // Owner refs are labels, not identities (two --patch overlays can share a
  // basename). Keep the natural id for the first action and suffix later collisions
  // so every action has a deterministic, unique id within the document.
  const usedIds = new Set();
  const actions = (report.conflicts || []).map((conflict, index) => {
    const action = plannedAction(conflict, report, index);
    let id = action.id;
    if (usedIds.has(id)) {
      let ordinal = 2;
      while (usedIds.has(id + '#' + ordinal)) ordinal += 1;
      id = id + '#' + ordinal;
    }
    usedIds.add(id);
    const withId = { ...action, id };
    if (withId.kind !== 'none' && withId.target) {
      const journalId = journalIdFor(withId);
      return { ...withId, journalId, rollbackCmd: rollbackCommandFor({ root: opts.root, journalId }) };
    }
    return withId;
  });
  return {
    schema: PLAN_SCHEMA,
    generatedAt: opts.generatedAt || nowIso(),
    subject: report.subject,
    actions,
  };
}

// verify compares the evidence a plan touches, before and after. It is a pure
// function: a failed comparison becomes evidence with a reason, never an exception.
export function verify(planDoc, before, after) {
  const evidence = [];
  const comparisons = [];
  const check = [];
  if (!planDoc || planDoc.schema !== PLAN_SCHEMA) check.push('plan schema must be ' + PLAN_SCHEMA);
  if (!before || before.schema !== 'mugendai.conflict-report/1') check.push('before report schema must be mugendai.conflict-report/1');
  if (!after || after.schema !== 'mugendai.conflict-report/1') check.push('after report schema must be mugendai.conflict-report/1');
  if (!check.length) {
    check.push(...validateReport(before).map((error) => 'before: ' + error));
    check.push(...validateReport(after).map((error) => 'after: ' + error));
  }
  for (const reason of check) evidence.push({ kind: 'schema', reason });

  // Evidence that is not an array of objects was already reported above as a
  // schema error; never let it escape verify as a TypeError.
  const evidencePairs = (doc) => (Array.isArray(doc && doc.evidence) ? doc.evidence : [])
    .filter((entry) => entry && typeof entry === 'object' && !Array.isArray(entry))
    .map((entry) => [entry.ref, entry.sha256]);
  const beforeByRef = new Map(evidencePairs(before));
  const afterByRef = new Map(evidencePairs(after));
  const actions = (planDoc && Array.isArray(planDoc.actions)) ? planDoc.actions : [];
  const planned = new Set(actions.filter((action) => action && action.kind !== 'none' && action.target).map((action) => action.target));

  for (const target of planned) {
    const beforeSha = beforeByRef.has(target) ? beforeByRef.get(target) : null;
    const afterSha = afterByRef.has(target) ? afterByRef.get(target) : null;
    const changed = beforeSha !== afterSha;
    comparisons.push({ ref: target, beforeSha256: beforeSha, afterSha256: afterSha, changed, expected: true });
    if (!changed) evidence.push({ kind: 'comparison', ref: target, reason: 'the planned change did not happen' });
    else if (afterSha === null) evidence.push({ kind: 'comparison', ref: target, reason: 'the planned target is missing after the change' });
  }

  for (const [ref, afterSha] of afterByRef) {
    if (planned.has(ref)) continue;
    const beforeSha = beforeByRef.has(ref) ? beforeByRef.get(ref) : null;
    if (beforeSha === afterSha) continue;
    comparisons.push({ ref, beforeSha256: beforeSha, afterSha256: afterSha, changed: true, expected: false });
    evidence.push({ kind: 'comparison', ref, reason: 'changed outside the plan' });
  }

  // A ref that is in the before report and absent from the after report was deleted.
  // The loop above only walks the after side, so a deletion used to pass silently.
  // Absent means null, never 'unchanged'.
  for (const [ref, beforeSha] of beforeByRef) {
    if (afterByRef.has(ref)) continue;
    if (planned.has(ref)) continue; // already reported as a missing planned target above
    comparisons.push({ ref, beforeSha256: beforeSha, afterSha256: null, changed: true, expected: false });
    evidence.push({ kind: 'comparison', ref, reason: 'disappeared outside the plan' });
  }

  // A changed file is not the same thing as a resolved conflict. If the after
  // report still lists a patch-duplicate-row for a planned target, the hash moved
  // but the condition the plan addresses is still there: fail rather than pass.
  const afterConflicts = (after && Array.isArray(after.conflicts)) ? after.conflicts : [];
  for (const target of planned) {
    const residual = afterConflicts.some((conflict) => conflict && conflict.id === 'patch-duplicate-row' && conflict.target === target);
    if (residual) evidence.push({ kind: 'conflict', ref: target, reason: 'the patch-duplicate-row conflict is still present after the change' });
  }

  const failed = evidence.length > 0;
  return { schema: VERIFY_SCHEMA, pass: !failed, comparisons, evidence };
}
