import test from 'node:test';
import assert from 'node:assert/strict';
import { plan, verify, validateReport } from '../methodology/conformance/lib.mjs';

// plan/verify work on a conflict report, so the fixtures are reports rather than
// a host tree: the adapter is what produces a report, and the methodology must
// stay host-agnostic.

const sha = (ch) => ch.repeat(64);

function evidenceFor(ref, digest) {
  return { id: 'E-' + ref.replace(/[^a-z0-9]+/gi, '-'), kind: 'file-hash', ref, sha256: digest, capturedAt: '2026-12-11T00:00:00.000Z' };
}

function conflict(id, ownerRef, evidenceRef) {
  return {
    id,
    domain: 'patch',
    summary: 'synthetic conflict for plan/verify tests',
    detection: { command: 'node methodology/conformance/run.mjs --root fixture', exit: 0, stdoutSha256: sha('0'), sampledAt: '2026-12-11T00:00:00.000Z', repeatable: true },
    owner: { kind: 'user', ref: ownerRef },
    severity: 'warn',
    mugendaiCapability: { claim: 'reports the observation', status: 'verified', evidenceRef },
    advantage: { text: 'the observation is visible', scope: 'test fixture', evidenceRef, comparable: false },
    notClaimed: ['does not decide intent'],
    unknowns: ['whether the conflict is intentional'],
    reversible: { action: 'none', backupRef: null, rollbackCmd: null, blastRadius: 'read-only' },
    decision: { forModel: 'report it', forUser: 'confirm it' },
    affected: [{ ref: 'ui-chat', detail: 'declared 2 times' }],
  };
}

function report(conflicts, evidence) {
  return {
    schema: 'mugendai.conflict-report/1',
    generatedAt: '2026-12-11T00:00:00.000Z',
    subject: { name: 'mugendai', version: 'mugendai.methodology/1', contract: 'mugendai.contract/1' },
    host: { version: 'unknown', source: 'host.json' },
    conflicts,
    evidence,
  };
}

function patchReport(owner, digest) {
  const target = owner === 'home' ? 'cordis.patch.yml' : 'profiles/' + owner + '/cordis.patch.yml';
  const evidence = evidenceFor(target, digest);
  return { target, doc: report([conflict('patch-duplicate-row', owner, evidence.id)], [evidence]) };
}

test('a duplicate patch row becomes a dry-run config action with a rollback', () => {
  const { target, doc } = patchReport('alpha', sha('a'));
  const planned = plan(doc, { generatedAt: '2026-12-11T00:00:00.000Z' });
  assert.equal(planned.schema, 'mugendai.plan/1');
  assert.equal(planned.actions.length, 1);
  const action = planned.actions[0];
  assert.equal(action.kind, 'config-only');
  assert.equal(action.target, target);
  assert.equal(action.beforeSha256, sha('a'));
  assert.equal(action.afterSha256, null, 'an unknown result stays null');
  assert.equal(action.backupRef, target + '.mugendai.bak');
  assert.match(action.rollbackCmd, /rollback --journal-id/);
  assert.match(action.journalId, /^[0-9a-f]{16}$/);
  assert.ok(action.rollbackCmd.includes(action.journalId));
  assert.equal(action.blastRadius, 'profile');
  assert.equal(action.dryRun, true);
});

test('a home patch row is a host-scope action', () => {
  const { doc } = patchReport('home', sha('b'));
  const action = plan(doc).actions[0];
  assert.equal(action.target, 'cordis.patch.yml');
  assert.equal(action.blastRadius, 'host');
});

test('a conflict without a defined fix becomes a none action that says why', () => {
  const evidence = evidenceFor('host.json', sha('c'));
  const doc = report([conflict('host-version-unknown', 'host', evidence.id)], [evidence]);
  const action = plan(doc).actions[0];
  assert.equal(action.kind, 'none');
  assert.equal(action.target, null);
  assert.equal(action.backupRef, null);
  assert.equal(action.rollbackCmd, null);
  assert.equal(action.dryRun, true);
  assert.match(action.reason, /unknown/i);
});

test('every action is dry-run and every change carries a rollback', () => {
  const evidence = evidenceFor('cordis.patch.yml', sha('d'));
  const doc = report([
    conflict('patch-duplicate-row', 'home', evidence.id),
    conflict('file-dep-missing', 'alpha', evidence.id),
  ], [evidence]);
  const planned = plan(doc);
  for (const action of planned.actions) {
    assert.equal(action.dryRun, true);
    if (action.kind !== 'none') {
      assert.ok(action.backupRef, action.id + ' needs a backup');
      assert.ok(action.rollbackCmd, action.id + ' needs a rollback');
    }
  }
});

test('plan refuses an invalid report instead of inventing actions', () => {
  assert.throws(() => plan({ schema: 'nope' }), /valid conflict report/);
});

test('verify passes when the planned change happened and nothing else changed', () => {
  const before = patchReport('alpha', sha('a')).doc;
  const afterDoc = patchReport('alpha', sha('b')).doc;
  const planned = plan(before);
  const result = verify(planned, before, afterDoc);
  assert.equal(result.schema, 'mugendai.verify/1');
  assert.equal(result.pass, true);
  assert.equal(result.comparisons.length, 1);
  assert.equal(result.comparisons[0].ref, 'profiles/alpha/cordis.patch.yml');
  assert.equal(result.comparisons[0].changed, true);
  assert.equal(result.comparisons[0].expected, true);
});

test('verify fails when the planned change did not happen', () => {
  const before = patchReport('alpha', sha('a')).doc;
  const result = verify(plan(before), before, before);
  assert.equal(result.pass, false);
  assert.ok(result.evidence.some((entry) => entry.kind === 'comparison' && /did not happen/.test(entry.reason)));
});

test('verify reports a change outside the plan as evidence, not an exception', () => {
  const { target, doc: before } = patchReport('alpha', sha('a'));
  const extra = evidenceFor('cordis.patch.yml', sha('1'));
  before.evidence.push(extra);
  const afterDoc = patchReport('alpha', sha('b')).doc;
  afterDoc.evidence.push(evidenceFor('cordis.patch.yml', sha('2')));
  const result = verify(plan(before), before, afterDoc);
  assert.equal(result.pass, false);
  assert.ok(result.evidence.some((entry) => entry.ref === 'cordis.patch.yml' && /outside the plan/.test(entry.reason)));
  assert.ok(result.comparisons.some((entry) => entry.ref === 'cordis.patch.yml' && entry.expected === false));
});

test('verify reports a bad schema without throwing', () => {
  const result = verify({ schema: 'nope' }, null, null);
  assert.equal(result.pass, false);
  assert.ok(result.evidence.some((entry) => entry.kind === 'schema'));
});

test('verify fails when a file outside the plan disappears', () => {
  const before = patchReport('alpha', sha('a')).doc;
  before.evidence.push(evidenceFor('cordis.patch.yml', sha('7')));
  const afterDoc = patchReport('alpha', sha('b')).doc;
  const result = verify(plan(before), before, afterDoc);
  assert.equal(result.pass, false, 'a disappeared file is a change outside the plan');
  const gone = result.comparisons.find((c) => c.ref === 'cordis.patch.yml');
  assert.ok(gone && gone.expected === false && gone.afterSha256 === null && gone.changed === true);
  assert.ok(result.evidence.some((e) => e.ref === 'cordis.patch.yml' && /disappear|missing|removed|gone/i.test(e.reason || '')));
});

test('verify fails when the planned target is gone after the change', () => {
  const before = patchReport('alpha', sha('a')).doc;
  const afterDoc = report([], []);
  const result = verify(plan(before), before, afterDoc);
  assert.equal(result.pass, false, 'a deleted target is not a completed change');
  assert.ok(result.evidence.some((e) => e.kind === 'comparison' && e.ref === 'profiles/alpha/cordis.patch.yml' && /missing|gone|disappear/i.test(e.reason || '')));
});

test('verify fails when the after report still lists the patch-duplicate-row the plan addressed', () => {
  const { target, doc: before } = patchReport('alpha', sha('a'));
  before.conflicts[0].target = target;
  const afterDoc = patchReport('alpha', sha('b')).doc;
  afterDoc.conflicts[0].target = target;
  const result = verify(plan(before), before, afterDoc);
  assert.equal(result.pass, false, 'changed bytes with the conflict still present is not a verified fix');
  assert.ok(result.evidence.some((entry) => entry.kind === 'conflict' && entry.ref === target));
});
test('an invocation overlay duplicate is not planned against a fake host path', () => {
  const ev = evidenceFor('overlay/ov.yml', sha('e'));
  const doc = report([conflict('patch-duplicate-row', 'overlay/ov.yml', ev.id)], [ev]);
  const action = plan(doc).actions[0];
  assert.equal(action.kind, 'none');
  assert.equal(action.target, null);
  assert.equal(action.backupRef, null);
  assert.equal(action.beforeSha256, null);
});

test('two same-basename overlays get distinct stable plan action ids', () => {
  const ev = evidenceFor('overlay/ov.yml', sha('e'));
  const doc = report([
    conflict('patch-duplicate-row', 'overlay/ov.yml', ev.id),
    conflict('patch-duplicate-row', 'overlay/ov.yml', ev.id),
  ], [ev]);
  const actions = plan(doc).actions;
  assert.equal(actions.length, 2);
  const ids = actions.map((action) => action.id);
  assert.equal(new Set(ids).size, ids.length, 'plan action ids must be unique: ' + ids.join(", "));
  assert.equal(ids[1], ids[0] + '#2', 'the later collision keeps the natural id and adds an ordinal');
  assert.deepEqual(actions.map((action) => action.kind), ['none', 'none']);
});

test('malformed reports become schema errors instead of exceptions', () => {
  const { doc } = patchReport('alpha', sha('a'));
  const malformed = [
    ['null conflict', { ...doc, conflicts: [null] }],
    ['null evidence', { ...doc, evidence: [null] }],
    ['string evidence', { ...doc, evidence: 'not-an-array' }],
    ['string conflicts', { ...doc, conflicts: 'not-an-array' }],
  ];
  for (const [label, bad] of malformed) {
    let errors;
    assert.doesNotThrow(() => { errors = validateReport(bad); }, label + ' must not throw');
    assert.ok(Array.isArray(errors) && errors.length > 0, label + ' must be described');
    let result;
    assert.doesNotThrow(() => { result = verify({ schema: 'mugendai.plan/1', actions: [] }, bad, doc); }, label + ': verify must not throw');
    assert.equal(result.pass, false, label + ': verify must fail');
    assert.ok(result.evidence.length > 0);
  }
});
