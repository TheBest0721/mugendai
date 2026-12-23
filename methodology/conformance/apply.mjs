// mugendai methodology apply pilot — the first write path.
// Scope: only config-only actions for patch-duplicate-row on profile/home patch
// files. Everything else stays a dry-run plan. Zero dependencies.

import { readFile, writeFile, rename, stat, lstat, mkdir, realpath, open, rm, readdir } from 'node:fs/promises';
import path from 'node:path';
import crypto from 'node:crypto';
import { fileURLToPath } from 'node:url';
import { detectConflicts, validateReport, verify, plan, journalIdFor, rollbackCommandFor, patchRowId } from './lib.mjs';

export const APPLY_SCHEMA = 'mugendai.apply/1';
export const JOURNAL_SCHEMA = 'mugendai.apply-journal/1';
export const JOURNAL_LIST_SCHEMA = 'mugendai.apply-journal-list/1';
export const ARCHIVE_SCHEMA = 'mugendai.apply-archive/1';
export const JOURNAL_DIR = '.mugendai/journal';

const PLAN_SCHEMA = 'mugendai.plan/1';
const HEX64 = /^[0-9a-f]{64}$/;
const JOURNAL_ID = /^[0-9a-f]{16}$/;
const sha = (buf) => crypto.createHash('sha256').update(buf).digest('hex');

export class ApplyError extends Error {
  constructor(code, message, detail = null) {
    super(message);
    this.name = 'ApplyError';
    this.code = code;
    this.detail = detail;
  }
}

function fail(code, message, detail = null) { throw new ApplyError(code, message, detail); }

async function lstatMaybe(file) {
  try { return await lstat(file); }
  catch (error) { if (error && error.code === 'ENOENT') return null; throw error; }
}

async function safeRm(file) {
  try { await rm(file, { force: true }); } catch {}
}

// Only the two persistent patch locations are in the pilot whitelist. The regex
// intentionally has one profile segment: an invocation overlay has no persistent
// host file and is never a legal target.
export function targetScope(target) {
  if (typeof target !== 'string' || !target || target.includes('\\') || target.includes('\u0000') || path.isAbsolute(target)) {
    fail('target-invalid', 'apply target must be a host-relative POSIX path: ' + JSON.stringify(target));
  }
  if (target === 'cordis.patch.yml') return { scope: 'host', owner: 'home' };
  const match = /^profiles\/([^/]+)\/cordis\.patch\.yml$/.exec(target);
  if (!match || match[1] === '.' || match[1] === '..') {
    fail('target-invalid', 'apply target is not in the whitelist: ' + target);
  }
  return { scope: 'profile', owner: match[1] };
}

async function existingSafeFile(rootReal, rel) {
  const abs = path.resolve(rootReal, ...rel.split('/'));
  const inside = path.relative(rootReal, abs);
  if (!inside || inside.startsWith('..') || path.isAbsolute(inside)) {
    fail('target-escape', 'apply target escapes the host root: ' + rel);
  }
  let current = rootReal;
  for (const part of rel.split('/')) {
    current = path.join(current, part);
    const st = await lstatMaybe(current);
    if (!st) fail('target-missing', 'apply target does not exist: ' + rel);
    if (st.isSymbolicLink()) fail('target-symlink', 'apply target passes through a symlink: ' + rel);
  }
  const st = await lstat(abs);
  if (!st.isFile()) fail('target-not-file', 'apply target is not a regular file: ' + rel);
  const real = await realpath(abs);
  const realInside = path.relative(rootReal, real);
  if (!realInside || realInside.startsWith('..') || path.isAbsolute(realInside)) {
    fail('target-escape', 'apply target resolves outside the host root: ' + rel);
  }
  return { abs, stat: st, real };
}

async function ensureJournalDir(rootReal, create = true) {
  let current = rootReal;
  for (const part of ['.mugendai', 'journal']) {
    current = path.join(current, part);
    let st = await lstatMaybe(current);
    if (!st && create) {
      try { await mkdir(current); } catch (error) { if (!error || error.code !== 'EEXIST') throw error; }
      st = await lstatMaybe(current);
    }
    if (!st) continue;
    if (st.isSymbolicLink()) fail('journal-symlink', 'journal path passes through a symlink');
    if (!st.isDirectory()) fail('journal-not-directory', 'journal path is not a directory');
  }
  return current;
}

function validatePlan(planDoc, allowHostScope) {
  if (!planDoc || planDoc.schema !== PLAN_SCHEMA) fail('plan-schema', 'apply needs a mugendai.plan/1 document');
  if (planDoc.dryRun !== undefined && planDoc.dryRun !== true) fail('plan-not-dry-run', 'plan.dryRun must be true');
  if (!Array.isArray(planDoc.actions)) fail('plan-actions', 'plan.actions must be an array');
  const eligible = [];
  const skipped = [];
  const seenIds = new Set();
  const seenTargets = new Set();
  for (const action of planDoc.actions) {
    if (!action || typeof action !== 'object') fail('plan-action', 'plan action is not an object');
    if (action.dryRun !== true) fail('plan-not-dry-run', 'every plan action must have dryRun: true');
    if (typeof action.id !== 'string' || !action.id) fail('plan-action-id', 'plan action needs an id');
    if (seenIds.has(action.id)) fail('plan-duplicate-id', 'plan has a duplicate action id: ' + action.id);
    seenIds.add(action.id);
    if (action.kind === 'none') { skipped.push(action); continue; }
    if (action.kind !== 'config-only') fail('action-kind-not-allowed', 'apply whitelist excludes kind ' + JSON.stringify(action.kind));
    const scope = targetScope(action.target);
    if (scope.scope === 'host' && !allowHostScope) {
      fail('host-scope-not-allowed', 'home-level action needs --allow-host-scope: ' + action.target);
    }
    if (!HEX64.test(action.beforeSha256 || '')) fail('before-sha-invalid', 'plan action needs a 64-char beforeSha256: ' + action.id);
    if (action.backupRef !== action.target + '.mugendai.bak') fail('backup-ref-unexpected', 'unexpected backupRef for ' + action.id);
    const expectedBlast = scope.scope === 'host' ? 'host' : 'profile';
    if (action.blastRadius !== expectedBlast) fail('blast-radius-unexpected', 'unexpected blastRadius for ' + action.id);
    if (typeof action.rollbackCmd !== 'string' || !action.rollbackCmd.includes('rollback')) {
      fail('rollback-command-missing', 'plan action needs an executable rollback command: ' + action.id);
    }
    if (seenTargets.has(action.target)) fail('plan-duplicate-target', 'plan has two executable actions for ' + action.target);
    seenTargets.add(action.target);
    const expectedJournalId = journalIdFor(action);
    if (action.journalId !== undefined && action.journalId !== expectedJournalId) fail('journal-id-mismatch', 'journalId does not match action fields: ' + action.id);
    eligible.push({ action, scope, journalId: expectedJournalId });
  }
  return { eligible, skipped };
}

// The apply parser is deliberately narrower than a YAML parser. It only accepts
// top-level `- ...` items, comments, blanks and document markers. If a column-0
// line does not fit that shape, apply refuses rather than guessing what to delete.
function parsePatch(text) {
  const hasBom = text.charCodeAt(0) === 0xFEFF;
  const bom = hasBom ? '\uFEFF' : '';
  const body = hasBom ? text.slice(1) : text;
  const lines = body.split('\n');
  const items = [];
  let current = null;
  let seenItem = false;
  for (let index = 0; index < lines.length; index += 1) {
    const bare = lines[index].endsWith('\r') ? lines[index].slice(0, -1) : lines[index];
    if (/^-(?:\s|$)/.test(bare)) {
      current = { start: index, end: lines.length, id: null };
      current.id = patchRowId(bare); // same reader as detection: quoted ids stay whole
      items.push(current);
      seenItem = true;
      continue;
    }
    const trimmed = bare.trim();
    if (trimmed === '' || trimmed.startsWith('#') || /^(---|\.\.\.)(?:\s|$)/.test(bare)) continue;
    if (/^\s/.test(bare)) {
      if (!seenItem) fail('patch-parse', 'indented content appears before the first top-level patch item');
      continue;
    }
    fail('patch-parse', 'unexpected column-0 content at patch line ' + (index + 1));
  }
  for (let index = 0; index < items.length; index += 1) {
    items[index].end = index + 1 < items.length ? items[index + 1].start : lines.length;
  }
  return { bom, lines, items };
}

function dedupePatch(text) {
  const parsed = parsePatch(text);
  const byId = new Map();
  for (const item of parsed.items) {
    if (!item.id) continue;
    if (!byId.has(item.id)) byId.set(item.id, []);
    byId.get(item.id).push(item);
  }
  const remove = [];
  for (const [, items] of byId) {
    if (items.length < 2) continue;
    for (const item of items.slice(0, -1)) {
      let end = item.end;
      while (end > item.start + 1) {
        const bare = parsed.lines[end - 1].replace(/\r$/, '');
        if (bare.trim() === '' || bare.startsWith('#')) end -= 1; else break;
      }
      remove.push({ start: item.start, end, id: item.id });
    }
  }
  if (!remove.length) fail('no-duplicate', 'no earlier duplicate top-level row was found to remove');
  const removed = new Set();
  for (const range of remove) for (let index = range.start; index < range.end; index += 1) removed.add(index);
  const kept = parsed.lines.filter((_, index) => !removed.has(index));
  const after = parsed.bom + kept.join('\n');
  const check = parsePatch(after);
  const counts = new Map();
  for (const item of check.items) if (item.id) counts.set(item.id, (counts.get(item.id) || 0) + 1);
  for (const [id, count] of counts) {
    if (count > 1) fail('patch-parse', 'duplicate row still remains after transform: ' + id);
  }
  return after;
}

// Durability hints. A rename or write is only ordered against a power loss when
// the file data and the directory entry are fsynced. Directory fsync does not
// exist on Windows (open on a directory fails); that is caught, so these are
// best-effort where the platform allows and never turn into a failure.
async function syncFile(file) {
  let handle = null;
  try { handle = await open(file, 'r+'); await handle.sync(); } catch { /* best effort */ }
  finally { if (handle) { try { await handle.close(); } catch {} } }
}

async function syncDir(dir) {
  let handle = null;
  try { handle = await open(dir, 'r'); await handle.sync(); } catch { /* no directory fsync here */ }
  finally { if (handle) { try { await handle.close(); } catch {} } }
}

async function atomicWrite(abs, bytes, mode) {
  const dir = path.dirname(abs);
  const tmp = path.join(dir, '.' + path.basename(abs) + '.mugendai-tmp-' + process.pid + '-' + crypto.randomBytes(6).toString('hex'));
  let handle = null;
  try {
    handle = await open(tmp, 'wx', mode & 0o777);
    await handle.writeFile(bytes);
    await handle.sync();
    await handle.close();
    handle = null;
    await rename(tmp, abs);
    await syncDir(dir);
  } catch (error) {
    if (handle) { try { await handle.close(); } catch {} }
    await safeRm(tmp);
    throw error;
  }
}

async function writeJsonExclusive(file, value) {
  await writeFile(file, JSON.stringify(value, null, 2) + '\n', { encoding: 'utf8', flag: 'wx' });
  await syncFile(file);
  await syncDir(path.dirname(file));
}

async function writeJsonAtomic(file, value) {
  const tmp = file + '.tmp-' + process.pid + '-' + crypto.randomBytes(4).toString('hex');
  try {
    await writeFile(tmp, JSON.stringify(value, null, 2) + '\n', 'utf8');
    await syncFile(tmp);
    await rename(tmp, file);
    await syncDir(path.dirname(file));
  } catch (error) {
    await safeRm(tmp);
    throw error;
  }
}

async function prepareAction(rootReal, entry, now) {
  const action = entry.action;
  const file = await existingSafeFile(rootReal, action.target);
  let raw;
  try { raw = await readFile(file.abs); } catch (error) { fail('target-unreadable', 'cannot read target ' + action.target + ': ' + error.message); }
  const beforeSha = sha(raw);
  if (beforeSha !== action.beforeSha256) fail('stale-before', 'target bytes no longer match the plan beforeSha256: ' + action.target);
  const backupAbs = path.join(rootReal, ...(action.backupRef).split('/'));
  const journalDir = await ensureJournalDir(rootReal, false);
  const journalAbs = path.join(journalDir, entry.journalId + '.json');
  if (await lstatMaybe(backupAbs)) fail('backup-exists', 'backup already exists: ' + action.backupRef);
  if (await lstatMaybe(journalAbs)) fail('journal-exists', 'journal already exists for ' + entry.journalId);
  const text = raw.toString('utf8');
  if (!Buffer.from(text, 'utf8').equals(raw)) fail('target-not-utf8', 'target is not valid UTF-8: ' + action.target);
  const afterText = dedupePatch(text);
  const afterBytes = Buffer.from(afterText, 'utf8');
  const afterSha = sha(afterBytes);
  if (afterSha === beforeSha) fail('no-change', 'apply produced no byte change: ' + action.target);
  return { ...entry, file, raw, afterBytes, afterSha, backupAbs, journalAbs, journalDir };
}

async function rollbackOne(rootReal, journalId, { now, auto = false } = {}) {
  if (!JOURNAL_ID.test(journalId || '')) fail('journal-id-invalid', 'journal id must be 16 lowercase hex characters');
  const journalDir = await ensureJournalDir(rootReal, false);
  const journalAbs = path.join(journalDir, journalId + '.json');
  const journalStat = await lstatMaybe(journalAbs);
  if (!journalStat || !journalStat.isFile() || journalStat.isSymbolicLink()) fail('journal-missing', 'journal not found: ' + journalId);
  let journal;
  try { journal = JSON.parse(await readFile(journalAbs, 'utf8')); } catch { fail('journal-unreadable', 'journal is not valid JSON: ' + journalId); }
  if (journal.schema !== JOURNAL_SCHEMA || journal.journalId !== journalId) fail('journal-invalid', 'journal identity does not match ' + journalId);
  const scope = targetScope(journal.target);
  if (journal.backupRef !== journal.target + '.mugendai.bak') fail('journal-invalid', 'journal backupRef is unexpected');
  const file = await existingSafeFile(rootReal, journal.target);
  const current = await readFile(file.abs);
  const currentSha = sha(current);
  if (currentSha === journal.beforeSha256) {
    return { ok: true, journalId, target: journal.target, restoredSha256: journal.beforeSha256, alreadyRestored: true };
  }
  if (currentSha !== journal.afterSha256) fail('rollback-stale', 'target no longer matches the journal afterSha256; refusing to overwrite');
  const backupAbs = path.join(rootReal, ...journal.backupRef.split('/'));
  const backupStat = await lstatMaybe(backupAbs);
  if (!backupStat || !backupStat.isFile() || backupStat.isSymbolicLink()) fail('backup-missing', 'backup file is missing or not regular: ' + journal.backupRef);
  const backup = await readFile(backupAbs);
  if (sha(backup) !== journal.beforeSha256) fail('backup-sha-mismatch', 'backup bytes do not match the journal beforeSha256');
  await atomicWrite(file.abs, backup, file.stat.mode);
  const restored = await readFile(file.abs);
  if (sha(restored) !== journal.beforeSha256) fail('rollback-verify-failed', 'restored bytes do not match the journal beforeSha256');
  journal.state = 'rolled-back';
  journal.rollbacks = [...(journal.rollbacks || []), { at: now, ok: true, restoredSha256: journal.beforeSha256, auto }];
  await writeJsonAtomic(journalAbs, journal);
  return { ok: true, journalId, target: journal.target, restoredSha256: journal.beforeSha256, alreadyRestored: false };
}

export async function applyPlan({ root, plan: planDoc, confirm = false, allowHostScope = false, detect = detectConflicts, now = new Date().toISOString() } = {}) {
  if (!root) fail('root-required', 'apply needs an explicit host root');
  const rootAbs = path.resolve(root);
  let rootReal;
  try { rootReal = await realpath(rootAbs); } catch { fail('root-missing', 'host root does not exist: ' + rootAbs); }
  if (!(await stat(rootReal)).isDirectory()) fail('root-not-directory', 'host root is not a directory: ' + rootAbs);
  const { eligible, skipped } = validatePlan(planDoc, allowHostScope);
  if (!confirm) {
    return { schema: APPLY_SCHEMA, ok: true, dryRun: true, wouldApply: eligible.map((entry) => ({ planId: entry.action.id, target: entry.action.target, beforeSha256: entry.action.beforeSha256, journalId: entry.journalId })), skipped: skipped.map((action) => action.id) };
  }
  if (!eligible.length) return { schema: APPLY_SCHEMA, ok: true, dryRun: false, applied: [], skipped: skipped.map((action) => action.id) };
  let beforeReport;
  try { beforeReport = await detect(rootAbs, { sampledAt: now }); } catch (error) { fail('detect-failed', 'pre-apply detection failed: ' + error.message); }
  const beforeErrors = validateReport(beforeReport);
  if (beforeErrors.length) fail('detect-invalid', 'pre-apply detection report is invalid: ' + beforeErrors.slice(0, 3).join('; '));
  const fresh = plan(beforeReport, { root: rootAbs, generatedAt: now });
  const freshById = new Map(fresh.actions.map((action) => [action.id, action]));
  for (const entry of eligible) {
    const current = freshById.get(entry.action.id);
    if (!current || current.kind !== 'config-only' || current.target !== entry.action.target || current.beforeSha256 !== entry.action.beforeSha256) {
      fail('plan-stale', 'plan action no longer matches fresh detection: ' + entry.action.id);
    }
  }
  const prepared = [];
  for (const entry of eligible) prepared.push(await prepareAction(rootReal, entry, now));
  await ensureJournalDir(rootReal, true);
  const applied = [];
  try {
    for (const item of prepared) {
      let targetReplaced = false;
      // Only artifacts this invocation created may be removed on failure. A
      // concurrent applier may own the backup/journal whose path we collided
      // with; deleting it unconditionally destroyed the winner's rollback net.
      let backupCreated = false;
      let journalCreated = false;
      try {
        const current = await readFile(item.file.abs);
        if (sha(current) !== item.action.beforeSha256) fail('stale-before', 'target changed before write: ' + item.action.target);
        try { await writeFile(item.backupAbs, current, { flag: 'wx' }); backupCreated = true; await syncFile(item.backupAbs); await syncDir(path.dirname(item.backupAbs)); }
        catch (error) { if (error && error.code === 'EEXIST') fail('backup-exists', 'backup already exists: ' + item.action.backupRef); throw error; }
        const backup = await readFile(item.backupAbs);
        if (sha(backup) !== item.action.beforeSha256) fail('backup-verify-failed', 'backup readback does not match beforeSha256');
        const journal = {
          schema: JOURNAL_SCHEMA,
          journalId: item.journalId,
          planId: item.action.id,
          target: item.action.target,
          beforeSha256: item.action.beforeSha256,
          afterSha256: item.afterSha,
          backupRef: item.action.backupRef,
          ts: now,
          rollbackCmd: rollbackCommandFor({ root: rootAbs, journalId: item.journalId }),
          state: 'prepared',
        };
        try { await writeJsonExclusive(item.journalAbs, journal); journalCreated = true; }
        catch (error) { if (error && error.code === 'EEXIST') fail('journal-exists', 'journal already exists for ' + item.journalId); throw error; }
        item.journal = journal;
        await atomicWrite(item.file.abs, item.afterBytes, item.file.stat.mode);
        targetReplaced = true;
        applied.push(item);
        const readback = await readFile(item.file.abs);
        if (sha(readback) !== item.afterSha) fail('after-sha-mismatch', 'readback does not match the computed afterSha256');
      } catch (error) {
        if (!targetReplaced) {
          if (journalCreated) await safeRm(item.journalAbs);
          if (backupCreated) await safeRm(item.backupAbs);
        }
        throw error;
      }
    }
    let afterReport;
    try { afterReport = await detect(rootAbs, { sampledAt: new Date().toISOString() }); } catch (error) { fail('detect-failed', 'post-apply detection failed: ' + error.message); }
    const afterErrors = validateReport(afterReport);
    if (afterErrors.length) fail('detect-invalid', 'post-apply detection report is invalid: ' + afterErrors.slice(0, 3).join('; '));
    const verification = verify(planDoc, beforeReport, afterReport);
    if (!verification.pass) {
      const rollbackResults = [];
      for (const item of [...applied].reverse()) rollbackResults.push(await rollbackOne(rootReal, item.journalId, { now: new Date().toISOString(), auto: true }));
      const error = new ApplyError('verify-failed', 'post-apply verification failed; changes were rolled back', { verification, rollback: rollbackResults });
      error.rollback = rollbackResults;
      error.alreadyRolledBack = true;
      throw error;
    }
    const verifiedAt = new Date().toISOString();
    for (const item of applied) {
      item.journal.state = 'verified';
      item.journal.verifiedAt = verifiedAt;
      await writeJsonAtomic(item.journalAbs, item.journal);
    }
    return {
      schema: APPLY_SCHEMA, ok: true, dryRun: false,
      applied: applied.map((item) => ({
        planId: item.action.id, target: item.action.target,
        beforeSha256: item.action.beforeSha256, afterSha256: item.afterSha,
        journalId: item.journalId, backupRef: item.action.backupRef, rollbackCmd: item.journal.rollbackCmd,
      })),
      skipped: skipped.map((action) => action.id),
      verification,
    };
  } catch (error) {
    if (!error.alreadyRolledBack && applied.length) {
      const rollbackResults = [];
      for (const item of [...applied].reverse()) {
        try { rollbackResults.push(await rollbackOne(rootReal, item.journalId, { now: new Date().toISOString(), auto: true })); }
        catch (rollbackError) { rollbackResults.push({ ok: false, journalId: item.journalId, error: rollbackError.message }); }
      }
      error.rollback = rollbackResults;
    }
    throw error;
  }
}

// Read-only: list what the journal directory holds and how each entry ended up.
// After a crash (or an interrupted apply) the state is 'prepared'; needsAttention
// says so and rollbackCmd is carried verbatim so the operator can run it.
// This never writes and never guesses: unreadable entries are reported as invalid.
export async function listJournals({ root } = {}) {
  if (!root) fail('root-required', 'journal listing needs an explicit host root');
  const rootReal = await realpath(path.resolve(root)).catch(() => { fail('root-missing', 'host root does not exist'); });
  const dir = await ensureJournalDir(rootReal, false);
  let entries;
  try { entries = await readdir(dir, { withFileTypes: true }); }
  catch (error) {
    if (error && error.code === 'ENOENT') return { schema: JOURNAL_LIST_SCHEMA, ok: true, root: rootReal, journals: [] };
    throw error;
  }
  const journals = [];
  for (const entry of entries) {
    if (!entry.isFile() || !entry.name.endsWith('.json')) continue;
    const journalId = entry.name.slice(0, -5);
    if (!JOURNAL_ID.test(journalId)) { journals.push({ journalId, state: 'invalid', error: 'journal file name is not a 16-hex id' }); continue; }
    let journal;
    try { journal = JSON.parse(await readFile(path.join(dir, entry.name), 'utf8')); }
    catch { journals.push({ journalId, state: 'invalid', error: 'journal is not valid JSON' }); continue; }
    if (!journal || journal.schema !== JOURNAL_SCHEMA || journal.journalId !== journalId) {
      journals.push({ journalId, state: 'invalid', error: 'journal identity does not match ' + journalId });
      continue;
    }
    journals.push({
      journalId,
      target: journal.target || null,
      state: typeof journal.state === 'string' ? journal.state : 'unknown',
      ts: journal.ts || null,
      verifiedAt: journal.verifiedAt || null,
      rollbacks: Array.isArray(journal.rollbacks) ? journal.rollbacks.length : 0,
      rollbackCmd: typeof journal.rollbackCmd === 'string' ? journal.rollbackCmd : null,
      needsAttention: journal.state === 'prepared',
    });
  }
  journals.sort((a, b) => String(a.ts || '').localeCompare(String(b.ts || '')) || String(a.journalId).localeCompare(String(b.journalId)));
  return { schema: JOURNAL_LIST_SCHEMA, ok: true, root: rootReal, journals };
}
export async function rollbackApply({ root, journalId, confirm = false, now = new Date().toISOString() } = {}) {
  if (!root) fail('root-required', 'rollback needs an explicit host root');
  const rootReal = await realpath(path.resolve(root)).catch(() => { fail('root-missing', 'host root does not exist'); });
  if (!confirm) {
    if (!JOURNAL_ID.test(journalId || '')) fail('journal-id-invalid', 'journal id must be 16 lowercase hex characters');
    const journalDir = await ensureJournalDir(rootReal, false);
    const journalAbs = path.join(journalDir, journalId + '.json');
    const st = await lstatMaybe(journalAbs);
    if (!st || !st.isFile()) fail('journal-missing', 'journal not found: ' + journalId);
    return { schema: APPLY_SCHEMA, ok: true, dryRun: true, journalId, wouldRollback: true };
  }
  const result = await rollbackOne(rootReal, journalId, { now });
  return { schema: APPLY_SCHEMA, ...result, dryRun: false };
}

// A rolled-back journal and its backup stay as the audit trail and keep blocking the
// same plan (PORTING 2.4). Archiving is the one explicit way to retire them: only a
// journal whose state is 'rolled-back' AND whose target still equals the before bytes
// may be moved under .mugendai/archive/; then the same plan can apply again.
export async function archiveJournal({ root, journalId, confirm = false, now = new Date().toISOString() } = {}) {
  if (!root) fail('root-required', 'archive needs an explicit host root');
  if (!JOURNAL_ID.test(journalId || '')) fail('journal-id-invalid', 'journal id must be 16 lowercase hex characters');
  const rootReal = await realpath(path.resolve(root)).catch(() => { fail('root-missing', 'host root does not exist'); });
  const journalDir = await ensureJournalDir(rootReal, false);
  const journalAbs = path.join(journalDir, journalId + '.json');
  const journalStat = await lstatMaybe(journalAbs);
  if (!journalStat || !journalStat.isFile() || journalStat.isSymbolicLink()) fail('journal-missing', 'journal not found: ' + journalId);
  let journal;
  try { journal = JSON.parse(await readFile(journalAbs, 'utf8')); } catch { fail('journal-unreadable', 'journal is not valid JSON: ' + journalId); }
  if (journal.schema !== JOURNAL_SCHEMA || journal.journalId !== journalId) fail('journal-invalid', 'journal identity does not match ' + journalId);
  targetScope(journal.target);
  if (journal.backupRef !== journal.target + '.mugendai.bak') fail('journal-invalid', 'journal backupRef is unexpected');
  if (journal.state !== 'rolled-back') fail('journal-not-rolled-back', 'only a rolled-back journal can be archived; state is ' + JSON.stringify(journal.state === undefined ? null : journal.state));
  const file = await existingSafeFile(rootReal, journal.target);
  const current = await readFile(file.abs);
  if (sha(current) !== journal.beforeSha256) fail('archive-stale', 'the target does not match the rolled-back bytes any more: ' + journal.target);
  const backupAbs = path.join(rootReal, ...journal.backupRef.split('/'));
  const backupStat = await lstatMaybe(backupAbs);
  if (backupStat && (!backupStat.isFile() || backupStat.isSymbolicLink())) fail('backup-not-file', 'backup is not a regular file: ' + journal.backupRef);
  if (backupStat && sha(await readFile(backupAbs)) !== journal.beforeSha256) fail('backup-sha-mismatch', 'backup bytes do not match the journal beforeSha256: ' + journal.backupRef);
  const stamp = now.replace(/[^0-9A-Za-z-]/g, '-');
  const archiveDir = path.join(rootReal, '.mugendai', 'archive');
  const journalArchive = path.join(archiveDir, journalId + '-' + stamp + '.json');
  const backupArchive = path.join(archiveDir, journalId + '-' + stamp + '.bak');
  const rel = (abs) => path.relative(rootReal, abs).split(path.sep).join('/');
  const destinations = { journal: rel(journalArchive), backup: backupStat ? rel(backupArchive) : null };
  if (!confirm) return { schema: ARCHIVE_SCHEMA, ok: true, dryRun: true, journalId, wouldArchive: destinations };
  const dirStat = await lstatMaybe(archiveDir);
  if (dirStat) {
    if (dirStat.isSymbolicLink() || !dirStat.isDirectory()) fail('archive-dir-invalid', '.mugendai/archive must be a real directory');
  } else {
    await mkdir(archiveDir, { recursive: true });
  }
  if (await lstatMaybe(journalArchive)) fail('archive-exists', 'archive file already exists: ' + destinations.journal);
  if (backupStat && await lstatMaybe(backupArchive)) fail('archive-exists', 'archive file already exists: ' + destinations.backup);
  if (backupStat) await rename(backupAbs, backupArchive);
  await rename(journalAbs, journalArchive);
  await syncDir(archiveDir);
  await syncDir(journalDir);
  await syncDir(path.dirname(backupAbs));
  return { schema: ARCHIVE_SCHEMA, ok: true, dryRun: false, journalId, archived: destinations };
}
function parseArgs(argv) {
  const out = { command: 'apply', flags: new Set(), values: new Map() };
  if (argv[0] === 'rollback' || argv[0] === 'journals' || argv[0] === 'archive') { out.command = argv[0]; argv = argv.slice(1); }
  for (let index = 0; index < argv.length; index += 1) {
    const token = argv[index];
    if (token === '--confirm' || token === '--allow-host-scope') { out.flags.add(token); continue; }
    if (token === '--plan' || token === '--root' || token === '--journal-id') {
      const value = argv[index + 1];
      if (!value || value.startsWith('--')) fail('usage', token + ' needs a value');
      out.values.set(token, value);
      index += 1;
      continue;
    }
    fail('usage', 'unknown argument: ' + token);
  }
  return out;
}

async function main() {
  const args = parseArgs(process.argv.slice(2));
  const root = args.values.get('--root') || process.cwd();
  if (args.command === 'journals') {
    // Read-only status: no --confirm, no writes, prints mugendai.apply-journal-list/1.
    console.log(JSON.stringify(await listJournals({ root }), null, 2));
    return;
  }
  if (args.command === 'archive') {
    const journalId = args.values.get('--journal-id');
    if (!journalId) fail('usage', 'archive needs --journal-id <16 hex>');
    const result = await archiveJournal({ root, journalId, confirm: args.flags.has('--confirm') });
    console.log(JSON.stringify(result, null, 2));
    return;
  }
  if (args.command === 'rollback') {
    const journalId = args.values.get('--journal-id');
    if (!journalId) fail('usage', 'rollback needs --journal-id <16 hex>');
    const result = await rollbackApply({ root, journalId, confirm: args.flags.has('--confirm') });
    console.log(JSON.stringify(result, null, 2));
    return;
  }
  const planFile = args.values.get('--plan');
  if (!planFile) fail('usage', 'apply needs --plan <file>');
  let planDoc;
  try { planDoc = JSON.parse(await readFile(path.resolve(planFile), 'utf8')); } catch (error) { fail('plan-unreadable', 'cannot read plan: ' + error.message); }
  const result = await applyPlan({ root, plan: planDoc, confirm: args.flags.has('--confirm'), allowHostScope: args.flags.has('--allow-host-scope') });
  console.log(JSON.stringify(result, null, 2));
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  main().catch((error) => {
    console.error(JSON.stringify({ ok: false, code: error.code || 'error', message: error.message, detail: error.detail || null, rollback: error.rollback || null }, null, 2));
    process.exitCode = error.code === 'usage' ? 64 : 1;
  });
}
