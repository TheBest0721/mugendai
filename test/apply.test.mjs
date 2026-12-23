import test from 'node:test';
import assert from 'node:assert/strict';
import { execFile, exec } from 'node:child_process';
import { promisify } from 'node:util';
import { mkdtemp, mkdir, writeFile, readFile, rm, symlink, rename } from 'node:fs/promises';
import { existsSync } from 'node:fs';
import { createHash } from 'node:crypto';
import path from 'node:path';
import os from 'node:os';
import { fileURLToPath } from 'node:url';
import { detectConflicts, plan } from '../methodology/conformance/lib.mjs';
import { applyPlan, rollbackApply, listJournals, archiveJournal, ApplyError } from '../methodology/conformance/apply.mjs';

const execFileAsync = promisify(execFile);
const execAsync = promisify(exec);
const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const RUN_CLI = path.join(ROOT, 'methodology', 'conformance', 'run.mjs');
const APPLY_CLI = path.join(ROOT, 'methodology', 'conformance', 'apply.mjs');
const sha = (buf) => createHash('sha256').update(buf).digest('hex');

const PATCH = [
  '# alpha patch',
  '- id: keep-first',
  '  value: 1',
  '  nested:',
  '    - id: dup',
  '- id: dup',
  '  value: old',
  '- id: keep-last',
  '  value: 2',
  '- id: dup',
  '  value: last',
  '- id: tail',
  '  value: 3',
  '',
].join('\n');

const PATCH_AFTER = [
  '# alpha patch',
  '- id: keep-first',
  '  value: 1',
  '  nested:',
  '    - id: dup',
  '- id: keep-last',
  '  value: 2',
  '- id: dup',
  '  value: last',
  '- id: tail',
  '  value: 3',
  '',
].join('\n');

async function makeFixture(t, { patch = PATCH, homePatch = null } = {}) {
  const root = await mkdtemp(path.join(os.tmpdir(), 'mgd-apply-'));
  t.after(() => rm(root, { recursive: true, force: true }));
  const profile = path.join(root, 'profiles', 'alpha');
  await mkdir(profile, { recursive: true });
  await writeFile(path.join(root, 'host.json'), JSON.stringify({ version: 'test-host/1' }) + '\n');
  await writeFile(path.join(root, 'expected.json'), JSON.stringify({ conflicts: ['patch-duplicate-row'] }) + '\n');
  await writeFile(path.join(profile, 'package.json'), JSON.stringify({ name: 'alpha', dsh: { profile: { bundles: [] } } }) + '\n');
  if (patch !== null) await writeFile(path.join(profile, 'cordis.patch.yml'), patch);
  if (homePatch !== null) await writeFile(path.join(root, 'cordis.patch.yml'), homePatch);
  return root;
}

async function plannedFor(root) {
  const report = await detectConflicts(root, { sampledAt: '2026-12-23T00:00:00.000Z' });
  return { report, planned: plan(report, { root, generatedAt: '2026-12-23T00:00:00.000Z' }) };
}

function isCode(code) {
  return (error) => error instanceof ApplyError && error.code === code;
}

test('happy path: apply dedupes, verifies, journals, and rollback restores exact bytes', async (t) => {
  const root = await makeFixture(t);
  const patchFile = path.join(root, 'profiles', 'alpha', 'cordis.patch.yml');
  const before = await readFile(patchFile);
  const { planned } = await plannedFor(root);
  assert.equal(planned.actions.length, 1);
  const action = planned.actions[0];
  assert.equal(action.kind, 'config-only');
  assert.equal(action.target, 'profiles/alpha/cordis.patch.yml');
  assert.equal(action.beforeSha256, sha(before));
  assert.match(action.journalId, /^[0-9a-f]{16}$/);
  assert.match(action.rollbackCmd, /rollback --journal-id/);
  const result = await applyPlan({ root, plan: planned, confirm: true });
  assert.equal(result.ok, true);
  assert.equal(result.dryRun, false);
  assert.equal(result.applied.length, 1);
  assert.equal(result.verification.pass, true);
  assert.equal(sha(await readFile(patchFile)), result.applied[0].afterSha256);
  assert.equal((await readFile(patchFile)).toString('utf8'), PATCH_AFTER);
  assert.equal(sha(await readFile(path.join(root, action.backupRef))), action.beforeSha256);
  const journalFile = path.join(root, '.mugendai', 'journal', action.journalId + '.json');
  const journal = JSON.parse(await readFile(journalFile, 'utf8'));
  assert.equal(journal.schema, 'mugendai.apply-journal/1');
  assert.equal(journal.planId, action.id);
  assert.equal(journal.target, action.target);
  assert.equal(journal.beforeSha256, action.beforeSha256);
  assert.equal(journal.afterSha256, result.applied[0].afterSha256);
  assert.equal(journal.backupRef, action.backupRef);
  assert.match(journal.rollbackCmd, /rollback --journal-id/);
  assert.equal(journal.state, 'verified');
  const rolled = await rollbackApply({ root, journalId: action.journalId, confirm: true });
  assert.equal(rolled.ok, true);
  assert.ok((await readFile(patchFile)).equals(before), 'rollback must restore the exact bytes');
  const afterRollback = JSON.parse(await readFile(journalFile, 'utf8'));
  assert.equal(afterRollback.state, 'rolled-back');
  assert.equal(afterRollback.rollbacks.length, 1);
});

test('without --confirm apply is a dry-run and writes nothing', async (t) => {
  const root = await makeFixture(t);
  const patchFile = path.join(root, 'profiles', 'alpha', 'cordis.patch.yml');
  const before = await readFile(patchFile);
  const { planned } = await plannedFor(root);
  const result = await applyPlan({ root, plan: planned });
  assert.equal(result.dryRun, true);
  assert.equal(result.ok, true);
  assert.equal(result.wouldApply.length, 1);
  assert.ok((await readFile(patchFile)).equals(before));
  assert.equal(existsSync(path.join(root, '.mugendai')), false);
  assert.equal(existsSync(path.join(root, planned.actions[0].backupRef)), false);
});

test('stale beforeSha256 aborts before any write (concurrent change between plan and apply)', async (t) => {
  const root = await makeFixture(t);
  const patchFile = path.join(root, 'profiles', 'alpha', 'cordis.patch.yml');
  const { planned } = await plannedFor(root);
  await writeFile(patchFile, PATCH + '# changed after plan\n');
  const changed = await readFile(patchFile);
  await assert.rejects(() => applyPlan({ root, plan: planned, confirm: true }), (error) => error instanceof ApplyError && ['plan-stale', 'stale-before'].includes(error.code));
  assert.ok((await readFile(patchFile)).equals(changed));
  assert.equal(existsSync(path.join(root, '.mugendai')), false);
  assert.equal(existsSync(path.join(root, planned.actions[0].backupRef)), false);
});

test('missing or non-file boundaries abort with zero writes', async (t) => {
  for (const mode of ['missing', 'directory']) {
    const root = await makeFixture(t);
    const patchFile = path.join(root, 'profiles', 'alpha', 'cordis.patch.yml');
    const { report, planned } = await plannedFor(root);
    await rm(patchFile, { force: true });
    if (mode === 'directory') await mkdir(patchFile);
    const fixedDetect = async () => report;
    await assert.rejects(
      () => applyPlan({ root, plan: planned, confirm: true, detect: fixedDetect }),
      (error) => error instanceof ApplyError && ['target-missing', 'target-not-file', 'target-unreadable'].includes(error.code),
    );
    assert.equal(existsSync(path.join(root, '.mugendai')), false, mode + ': no journal directory');
    assert.equal(existsSync(path.join(root, planned.actions[0].backupRef)), false, mode + ': no backup');
  }
});

test('path escape, overlay target, unknown action kinds and non-dry-run plans are refused', async (t) => {
  const root = await makeFixture(t);
  const { planned } = await plannedFor(root);
  const clone = () => structuredClone(planned);
  const cases = [
    ['escape', (p) => { p.actions[0].target = '../outside.yml'; p.actions[0].backupRef = '../outside.yml.mugendai.bak'; }, 'target-invalid'],
    ['overlay', (p) => { p.actions[0].target = 'profiles/overlay/ov.yml/cordis.patch.yml'; p.actions[0].backupRef = 'profiles/overlay/ov.yml/cordis.patch.yml.mugendai.bak'; }, 'target-invalid'],
    ['kind', (p) => { p.actions[0].kind = 'restore-file'; }, 'action-kind-not-allowed'],
    ['plan dryRun', (p) => { p.dryRun = false; }, 'plan-not-dry-run'],
    ['action dryRun', (p) => { p.actions[0].dryRun = false; }, 'plan-not-dry-run'],
  ];
  for (const [name, mutate, code] of cases) {
    const tampered = clone(); mutate(tampered);
    await assert.rejects(() => applyPlan({ root, plan: tampered, confirm: true }), isCode(code), name);
  }
  assert.equal(existsSync(path.join(root, '.mugendai')), false);
});

test('home-level apply needs --allow-host-scope', async (t) => {
  const root = await makeFixture(t, { patch: null, homePatch: PATCH });
  const homeFile = path.join(root, 'cordis.patch.yml');
  const before = await readFile(homeFile);
  const { planned } = await plannedFor(root);
  assert.equal(planned.actions.length, 1);
  assert.equal(planned.actions[0].blastRadius, 'host');
  await assert.rejects(() => applyPlan({ root, plan: planned, confirm: true }), isCode('host-scope-not-allowed'));
  assert.ok((await readFile(homeFile)).equals(before));
  const result = await applyPlan({ root, plan: planned, confirm: true, allowHostScope: true });
  assert.equal(result.ok, true);
  assert.equal((await readFile(homeFile)).toString('utf8'), PATCH_AFTER);
});

test('multiple actions apply together; a failing preflight leaves no journal directory', async (t) => {
  const root = await makeFixture(t, { homePatch: PATCH });
  const profileFile = path.join(root, 'profiles', 'alpha', 'cordis.patch.yml');
  const homeFile = path.join(root, 'cordis.patch.yml');
  const beforeProfile = await readFile(profileFile);
  const beforeHome = await readFile(homeFile);
  const { report, planned } = await plannedFor(root);
  assert.equal(planned.actions.length, 2);
  await assert.rejects(() => applyPlan({ root, plan: planned, confirm: true }), isCode('host-scope-not-allowed'));
  await rm(homeFile);
  await mkdir(homeFile);
  await assert.rejects(
    () => applyPlan({ root, plan: planned, confirm: true, allowHostScope: true, detect: async () => report }),
    (error) => error instanceof ApplyError && ['target-not-file', 'target-missing'].includes(error.code),
  );
  assert.equal(existsSync(path.join(root, '.mugendai')), false, 'preflight failure must not create a journal directory');
  await rm(homeFile, { recursive: true, force: true });
  await writeFile(homeFile, PATCH);
  const result = await applyPlan({ root, plan: planned, confirm: true, allowHostScope: true });
  assert.equal(result.applied.length, 2);
  assert.equal(result.verification.pass, true);
  assert.equal((await readFile(profileFile)).toString('utf8'), PATCH_AFTER);
  assert.equal((await readFile(homeFile)).toString('utf8'), PATCH_AFTER);
  for (const item of [...result.applied].reverse()) await rollbackApply({ root, journalId: item.journalId, confirm: true });
  assert.ok((await readFile(profileFile)).equals(beforeProfile));
  assert.ok((await readFile(homeFile)).equals(beforeHome));
});

test('post-write verify failure automatically rolls back and leaves a rollback log', async (t) => {
  const root = await makeFixture(t);
  const patchFile = path.join(root, 'profiles', 'alpha', 'cordis.patch.yml');
  const before = await readFile(patchFile);
  const { report, planned } = await plannedFor(root);
  let calls = 0;
  const detect = async () => { calls += 1; return report; };
  await assert.rejects(
    () => applyPlan({ root, plan: planned, confirm: true, detect }),
    (error) => error instanceof ApplyError && error.code === 'verify-failed' && Array.isArray(error.rollback) && error.rollback.every((item) => item.ok),
  );
  assert.equal(calls, 2);
  assert.ok((await readFile(patchFile)).equals(before), 'failed verification must restore the exact before bytes');
  const journalFile = path.join(root, '.mugendai', 'journal', planned.actions[0].journalId + '.json');
  const journal = JSON.parse(await readFile(journalFile, 'utf8'));
  assert.equal(journal.state, 'rolled-back');
  assert.equal(journal.rollbacks.length, 1);
  assert.equal(journal.rollbacks[0].auto, true);
});

test('a symlink at the target is refused', async (t) => {
  const root = await makeFixture(t);
  const patchFile = path.join(root, 'profiles', 'alpha', 'cordis.patch.yml');
  const { report, planned } = await plannedFor(root);
  const outside = await mkdtemp(path.join(os.tmpdir(), 'mgd-apply-outside-'));
  t.after(() => rm(outside, { recursive: true, force: true }));
  const outsideFile = path.join(outside, 'cordis.patch.yml');
  await writeFile(outsideFile, PATCH);
  await rm(patchFile);
  try {
    await symlink(outsideFile, patchFile);
  } catch (error) {
    if (['EPERM', 'EACCES', 'ENOSYS'].includes(error.code)) { t.skip('symlink creation is not permitted on this host: ' + error.code); return; }
    throw error;
  }
  await assert.rejects(() => applyPlan({ root, plan: planned, confirm: true, detect: async () => report }), isCode('target-symlink'));
  assert.equal(existsSync(path.join(root, '.mugendai')), false);
});

test('a symlinked/junctioned parent directory is refused', async (t) => {
  const root = await makeFixture(t);
  const profile = path.join(root, 'profiles', 'alpha');
  const { report, planned } = await plannedFor(root);
  const outside = await mkdtemp(path.join(os.tmpdir(), 'mgd-apply-outside-parent-'));
  t.after(() => rm(outside, { recursive: true, force: true }));
  const moved = path.join(outside, 'alpha');
  await rename(profile, moved);
  try {
    await symlink(moved, profile, process.platform === 'win32' ? 'junction' : 'dir');
  } catch (error) {
    if (['EPERM', 'EACCES', 'ENOSYS'].includes(error.code)) { t.skip('symlink/junction creation is not permitted on this host: ' + error.code); return; }
    throw error;
  }
  await assert.rejects(() => applyPlan({ root, plan: planned, confirm: true, detect: async () => report }), isCode('target-symlink'));
  assert.equal(existsSync(path.join(root, '.mugendai')), false);
});

test('rollback refuses to overwrite a target changed after apply', async (t) => {
  const root = await makeFixture(t);
  const patchFile = path.join(root, 'profiles', 'alpha', 'cordis.patch.yml');
  const { planned } = await plannedFor(root);
  const result = await applyPlan({ root, plan: planned, confirm: true });
  await writeFile(patchFile, PATCH_AFTER + '# edited after apply\n');
  const edited = await readFile(patchFile);
  await assert.rejects(() => rollbackApply({ root, journalId: result.applied[0].journalId, confirm: true }), isCode('rollback-stale'));
  assert.ok((await readFile(patchFile)).equals(edited));
});

test('a BOM-prefixed patch is detected, planned and deduped with the BOM preserved', async (t) => {
  // The BOM sits directly on the first duplicate row: it must not hide that row.
  const bomPatch = ['- id: dup', '  value: old', '- id: keep', '  value: 1', '- id: dup', '  value: last', ''].join('\n');
  const bomAfter = ['- id: keep', '  value: 1', '- id: dup', '  value: last', ''].join('\n');
  const root = await makeFixture(t, { patch: '\uFEFF' + bomPatch });
  const patchFile = path.join(root, 'profiles', 'alpha', 'cordis.patch.yml');
  const before = await readFile(patchFile);
  const { planned } = await plannedFor(root);
  assert.equal(planned.actions.length, 1, 'a BOM must not hide the duplicate from detection');
  assert.equal(planned.actions[0].kind, 'config-only');
  const result = await applyPlan({ root, plan: planned, confirm: true });
  assert.equal(result.ok, true);
  assert.equal((await readFile(patchFile)).toString('utf8'), '\uFEFF' + bomAfter);
  const rolled = await rollbackApply({ root, journalId: result.applied[0].journalId, confirm: true });
  assert.equal(rolled.ok, true);
  assert.ok((await readFile(patchFile)).equals(before), 'rollback must restore the BOM and every byte');
});

test('concurrent applies: one wins, and the loser never removes the winner\'s backup or journal', async (t) => {
  for (let attempt = 0; attempt < 4; attempt += 1) {
    const root = await makeFixture(t);
    const patchFile = path.join(root, 'profiles', 'alpha', 'cordis.patch.yml');
    const before = await readFile(patchFile);
    const { planned } = await plannedFor(root);
    const action = planned.actions[0];
    const settled = await Promise.allSettled([
      applyPlan({ root, plan: planned, confirm: true }),
      applyPlan({ root, plan: planned, confirm: true }),
    ]);
    const winners = settled.filter((entry) => entry.status === 'fulfilled');
    assert.equal(winners.length, 1, 'exactly one concurrent apply may report success');
    const loser = settled.find((entry) => entry.status === 'rejected');
    assert.ok(loser.reason instanceof ApplyError, 'the loser must fail with an ApplyError, not a raw fs error');
    assert.equal((await readFile(patchFile)).toString('utf8'), PATCH_AFTER);
    assert.ok((await readFile(path.join(root, action.backupRef))).equals(before), 'the winner\'s exact backup must survive the loser');
    const journalFile = path.join(root, '.mugendai', 'journal', action.journalId + '.json');
    const journal = JSON.parse(await readFile(journalFile, 'utf8'));
    assert.equal(journal.state, 'verified');
    const rolled = await rollbackApply({ root, journalId: action.journalId, confirm: true });
    assert.equal(rolled.ok, true, 'the surviving journal and backup must still roll back');
    assert.ok((await readFile(patchFile)).equals(before));
  }
});
test('CLI: plan -> dry-run -> confirm -> execute journal rollbackCmd', async (t) => {
  const root = await makeFixture(t);
  const patchFile = path.join(root, 'profiles', 'alpha', 'cordis.patch.yml');
  const before = await readFile(patchFile);
  const planDir = await mkdtemp(path.join(os.tmpdir(), 'mgd-apply-plan-'));
  t.after(() => rm(planDir, { recursive: true, force: true }));
  const planFile = path.join(planDir, 'plan.json');
  const generated = await execFileAsync(process.execPath, [RUN_CLI, '--root', root, '--plan'], { windowsHide: true, maxBuffer: 4 * 1024 * 1024 });
  await writeFile(planFile, generated.stdout, 'utf8');
  const dry = JSON.parse((await execFileAsync(process.execPath, [APPLY_CLI, '--root', root, '--plan', planFile], { windowsHide: true })).stdout);
  assert.equal(dry.dryRun, true);
  assert.ok((await readFile(patchFile)).equals(before));
  assert.equal(existsSync(path.join(root, '.mugendai')), false);
  const applied = JSON.parse((await execFileAsync(process.execPath, [APPLY_CLI, '--root', root, '--plan', planFile, '--confirm'], { windowsHide: true })).stdout);
  assert.equal(applied.ok, true);
  assert.equal(applied.dryRun, false);
  assert.equal(applied.applied.length, 1);
  assert.equal((await readFile(patchFile)).toString('utf8'), PATCH_AFTER);
  const rolled = await execAsync(applied.applied[0].rollbackCmd, { cwd: root, windowsHide: true, maxBuffer: 4 * 1024 * 1024 });
  const rollbackResult = JSON.parse(rolled.stdout);
  assert.equal(rollbackResult.ok, true);
  assert.ok((await readFile(patchFile)).equals(before), 'the command stored in the journal must actually roll back');
});

test('a profile named home is planned against its own patch, not the home patch', async (t) => {
  const root = await makeFixture(t, { patch: null });
  const dir = path.join(root, 'profiles', 'home');
  await mkdir(dir, { recursive: true });
  await writeFile(path.join(dir, 'package.json'), JSON.stringify({ name: 'home', dsh: { profile: { bundles: [] } } }) + '\n');
  const patchFile = path.join(dir, 'cordis.patch.yml');
  await writeFile(patchFile, ['- id: dup', '  value: 1', '- id: keep', '  value: 2', '- id: dup', '  value: 3', ''].join('\n'));
  const { planned } = await plannedFor(root);
  assert.equal(planned.actions.length, 1);
  assert.equal(planned.actions[0].target, 'profiles/home/cordis.patch.yml', 'a profile named home must not be remapped to the home patch');
  assert.equal(planned.actions[0].blastRadius, 'profile');
  assert.match(planned.actions[0].beforeSha256 || '', /^[0-9a-f]{64}$/, 'the before hash must come from the profile patch itself');
  const result = await applyPlan({ root, plan: planned, confirm: true });
  assert.equal(result.applied.length, 1);
  assert.equal(result.applied[0].target, 'profiles/home/cordis.patch.yml');
  assert.equal(await readFile(patchFile, 'utf8'), ['- id: keep', '  value: 2', '- id: dup', '  value: 3', ''].join('\n'));
  assert.equal(existsSync(path.join(root, 'cordis.patch.yml')), false, 'apply must not invent a home patch file');
});

test('a real home patch and a profile named home get one action each with distinct targets', async (t) => {
  const root = await makeFixture(t, { patch: null });
  const dir = path.join(root, 'profiles', 'home');
  await mkdir(dir, { recursive: true });
  await writeFile(path.join(dir, 'package.json'), JSON.stringify({ name: 'home', dsh: { profile: { bundles: [] } } }) + '\n');
  const profilePatch = path.join(dir, 'cordis.patch.yml');
  const homePatch = path.join(root, 'cordis.patch.yml');
  await writeFile(profilePatch, ['- id: pdup', '  value: 1', '- id: pdup', '  value: 2', ''].join('\n'));
  await writeFile(homePatch, ['- id: hdup', '  value: 1', '- id: hdup', '  value: 2', ''].join('\n'));
  const { planned } = await plannedFor(root);
  assert.equal(planned.actions.length, 2);
  assert.deepEqual(planned.actions.map((action) => action.target).sort(), ['cordis.patch.yml', 'profiles/home/cordis.patch.yml']);
  assert.deepEqual(planned.actions.map((action) => action.blastRadius).sort(), ['host', 'profile']);
  const result = await applyPlan({ root, plan: planned, confirm: true, allowHostScope: true });
  assert.equal(result.applied.length, 2);
  assert.equal(await readFile(profilePatch, 'utf8'), ['- id: pdup', '  value: 2', ''].join('\n'));
  assert.equal(await readFile(homePatch, 'utf8'), ['- id: hdup', '  value: 2', ''].join('\n'));
});

test('quoted patch ids with spaces stay distinct: no false duplicate, no deletion', async (t) => {
  const quoted = ['- id: "dup one"', '  value: 1', '- id: dup', '  value: 2', ''].join('\n');
  const root = await makeFixture(t, { patch: quoted });
  const patchFile = path.join(root, 'profiles', 'alpha', 'cordis.patch.yml');
  const before = await readFile(patchFile, 'utf8');
  const { report, planned } = await plannedFor(root);
  assert.equal(report.conflicts.some((conflict) => conflict.id === 'patch-duplicate-row'), false, 'different quoted ids are not duplicates');
  assert.equal(planned.actions.length, 0);
  const result = await applyPlan({ root, plan: planned, confirm: true });
  assert.equal(result.applied.length, 0);
  assert.equal(await readFile(patchFile, 'utf8'), before, 'apply must not delete a row with a different quoted id');
  assert.equal(existsSync(path.join(root, '.mugendai')), false);
});

test('a quoted id repeated with its full value is still deduped', async (t) => {
  const patch = ['- id: "dup one"', '  value: old', '- id: keep', '  value: 1', "- id: 'dup one'", '  value: last', ''].join('\n');
  const after = ['- id: keep', '  value: 1', "- id: 'dup one'", '  value: last', ''].join('\n');
  const root = await makeFixture(t, { patch });
  const patchFile = path.join(root, 'profiles', 'alpha', 'cordis.patch.yml');
  const { planned } = await plannedFor(root);
  assert.equal(planned.actions.length, 1);
  assert.ok(planned.actions[0].beforeSha256, 'the quoted-duplicate plan must point at the file evidence');
  const result = await applyPlan({ root, plan: planned, confirm: true });
  assert.equal(result.ok, true);
  assert.equal(await readFile(patchFile, 'utf8'), after);
});

test('a changed file whose duplicate conflict is still reported fails verification and rolls back', async (t) => {
  const root = await makeFixture(t);
  const patchFile = path.join(root, 'profiles', 'alpha', 'cordis.patch.yml');
  const before = await readFile(patchFile);
  const { report, planned } = await plannedFor(root);
  const tampered = JSON.parse(JSON.stringify(report));
  for (const entry of tampered.evidence) if (entry.ref === 'profiles/alpha/cordis.patch.yml') entry.sha256 = 'f'.repeat(64);
  let calls = 0;
  const detect = async () => { calls += 1; return calls === 1 ? report : tampered; };
  await assert.rejects(
    () => applyPlan({ root, plan: planned, confirm: true, detect }),
    (error) => error instanceof ApplyError && error.code === 'verify-failed',
  );
  assert.ok((await readFile(patchFile)).equals(before), 'a residual conflict must roll the change back');
});
test('archive retires a rolled-back journal and backup, after which the same plan applies again', async (t) => {
  const root = await makeFixture(t);
  const patchFile = path.join(root, 'profiles', 'alpha', 'cordis.patch.yml');
  const before = await readFile(patchFile);
  const { planned } = await plannedFor(root);
  const action = planned.actions[0];
  const journalFile = path.join(root, '.mugendai', 'journal', action.journalId + '.json');
  const first = await applyPlan({ root, plan: planned, confirm: true });
  assert.equal(first.ok, true);
  await rollbackApply({ root, journalId: action.journalId, confirm: true });
  await assert.rejects(() => applyPlan({ root, plan: planned, confirm: true }), isCode('backup-exists'), 'the audit trail still blocks the same plan');

  const dry = await archiveJournal({ root, journalId: action.journalId, now: '2026-12-24T00:00:00.000Z' });
  assert.equal(dry.dryRun, true);
  assert.ok(existsSync(journalFile), 'a dry-run archive must not move anything');
  assert.ok(existsSync(path.join(root, action.backupRef)));

  const archived = await archiveJournal({ root, journalId: action.journalId, confirm: true, now: '2026-12-24T00:00:00.000Z' });
  assert.equal(archived.ok, true);
  assert.equal(archived.dryRun, false);
  assert.equal(archived.schema, 'mugendai.apply-archive/1');
  assert.ok(existsSync(path.join(root, archived.archived.journal)), 'archived journal is kept');
  assert.ok(existsSync(path.join(root, archived.archived.backup)), 'archived backup is kept');
  assert.equal(existsSync(journalFile), false);
  assert.equal(existsSync(path.join(root, action.backupRef)), false);
  const listed = await listJournals({ root });
  assert.equal(listed.journals.length, 0, 'the archived journal is no longer an active journal');

  const second = await applyPlan({ root, plan: planned, confirm: true });
  assert.equal(second.ok, true, 'after archiving the same plan must apply again');
  assert.equal(second.applied.length, 1);
  assert.equal(await readFile(patchFile, 'utf8'), PATCH_AFTER);
  assert.ok(existsSync(journalFile), 'a fresh journal now exists at the same id');
  const rolledAgain = await rollbackApply({ root, journalId: action.journalId, confirm: true });
  assert.equal(rolledAgain.ok, true);
  assert.ok((await readFile(patchFile)).equals(before));
});

test('archive refuses a verified journal and a target that moved after rollback', async (t) => {
  const root = await makeFixture(t);
  const patchFile = path.join(root, 'profiles', 'alpha', 'cordis.patch.yml');
  const { planned } = await plannedFor(root);
  const action = planned.actions[0];
  const applied = await applyPlan({ root, plan: planned, confirm: true });
  assert.equal(applied.ok, true);
  await assert.rejects(() => archiveJournal({ root, journalId: action.journalId, confirm: true }), isCode('journal-not-rolled-back'), 'a verified journal is not an audit trail to archive');
  await rollbackApply({ root, journalId: action.journalId, confirm: true });
  await writeFile(patchFile, PATCH + '# edited after rollback\n');
  await assert.rejects(() => archiveJournal({ root, journalId: action.journalId, confirm: true }), isCode('archive-stale'), 'a target that no longer matches the rolled-back bytes must not be archived');
  const journalFile = path.join(root, '.mugendai', 'journal', action.journalId + '.json');
  assert.ok(existsSync(journalFile), 'a refused archive moves nothing');
  assert.ok(existsSync(path.join(root, action.backupRef)));
});

test('CLI: archive --confirm retires the rolled-back journal', async (t) => {
  const root = await makeFixture(t);
  const { planned } = await plannedFor(root);
  const action = planned.actions[0];
  await applyPlan({ root, plan: planned, confirm: true });
  await rollbackApply({ root, journalId: action.journalId, confirm: true });
  const dry = JSON.parse((await execFileAsync(process.execPath, [APPLY_CLI, 'archive', '--root', root, '--journal-id', action.journalId], { windowsHide: true })).stdout);
  assert.equal(dry.dryRun, true);
  const archived = JSON.parse((await execFileAsync(process.execPath, [APPLY_CLI, 'archive', '--root', root, '--journal-id', action.journalId, '--confirm'], { windowsHide: true })).stdout);
  assert.equal(archived.schema, 'mugendai.apply-archive/1');
  assert.equal(archived.dryRun, false);
  assert.equal(existsSync(path.join(root, '.mugendai', 'journal', action.journalId + '.json')), false);
});
test('journals lists state read-only: verified, interrupted prepared, rolled-back and invalid', async (t) => {
  const root = await makeFixture(t);
  const patchFile = path.join(root, 'profiles', 'alpha', 'cordis.patch.yml');
  const before = await readFile(patchFile);
  const { planned } = await plannedFor(root);
  assert.deepEqual((await listJournals({ root })).journals, [], 'no journal directory yet');
  const result = await applyPlan({ root, plan: planned, confirm: true });
  const journalFile = path.join(root, '.mugendai', 'journal', result.applied[0].journalId + '.json');
  let listed = await listJournals({ root });
  assert.equal(listed.schema, 'mugendai.apply-journal-list/1');
  assert.equal(listed.journals.length, 1);
  assert.equal(listed.journals[0].state, 'verified');
  assert.equal(listed.journals[0].needsAttention, false);
  assert.equal(listed.journals[0].target, 'profiles/alpha/cordis.patch.yml');
  assert.equal(listed.journals[0].rollbackCmd, result.applied[0].rollbackCmd);

  // Simulate a crash after the target write but before verification.
  const journal = JSON.parse(await readFile(journalFile, 'utf8'));
  journal.state = 'prepared';
  delete journal.verifiedAt;
  await writeFile(journalFile, JSON.stringify(journal, null, 2) + '\n');
  const snapshot = await readFile(journalFile);
  listed = await listJournals({ root });
  assert.equal(listed.journals[0].state, 'prepared');
  assert.equal(listed.journals[0].needsAttention, true, 'an interrupted journal must stand out');
  assert.ok((await readFile(journalFile)).equals(snapshot), 'listing must not modify the journal');

  // The rollback command carried by the interrupted journal still restores the bytes.
  const rolled = await rollbackApply({ root, journalId: result.applied[0].journalId, confirm: true });
  assert.equal(rolled.ok, true);
  assert.ok((await readFile(patchFile)).equals(before));
  listed = await listJournals({ root });
  assert.equal(listed.journals[0].state, 'rolled-back');
  assert.equal(listed.journals[0].rollbacks, 1);
  assert.equal(listed.journals[0].needsAttention, false);

  await writeFile(path.join(root, '.mugendai', 'journal', 'ffffffffffffffff.json'), '{not json');
  listed = await listJournals({ root });
  assert.equal(listed.journals.some((entry) => entry.journalId === 'ffffffffffffffff' && entry.state === 'invalid'), true, 'a broken journal is reported, not thrown');
  const cli = JSON.parse((await execFileAsync(process.execPath, [APPLY_CLI, 'journals', '--root', root], { windowsHide: true })).stdout);
  assert.equal(cli.schema, 'mugendai.apply-journal-list/1');
  assert.equal(cli.journals.length, 2);
});
