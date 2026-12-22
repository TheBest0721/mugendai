# Mugendai Methodology 1

Status: trial | Version: mugendai.methodology/1 | License: CC BY 4.0 (see LICENSES.md)

This document is host-agnostic. It describes how to deploy or extend an unknown host without breaking it, and how to report conflicts as evidence instead of opinions.

## 1. Problem

A deployment can fail in ways the installer never sees: a path that only exists on the author's machine, a bundle name that collides, a host API that moved, a profile patch that replaces more than intended. The method replaces assumptions with evidence: probe first, write only with a reversible plan, and report every conflict as an evidence object.

## 2. Principles

1. Probe before write. Read-only observation comes before any mutation.
2. Detect capabilities, not just version numbers. A version string does not prove an API exists.
3. Conflicts are evidence objects, not opinions. Every conflict carries a detection command, a result, and a scope.
4. Every advantage has evidence, scope, non-claims and unknowns. No evidence, no claim.
5. Writes are reversible. Journal before/after, keep backups, fail closed when a boundary file is unreadable.
6. Evidence levels are explicit (L0-L4). Never present a lower level as a higher one.
7. The adapter is disposable. The methodology must survive deleting any host-specific adapter.

## 3. Procedure

> Implementation status: the reference implementation performs steps 1, 2, 3 (dry-run plan), 6 (verify) and 7 (export), plus a bounded step 5 `apply` pilot for config-only `patch-duplicate-row` actions. See PORTING §2.2–2.4. Other conflicts stay plan-only; never present the pilot as a general repair.

1. Probe: read-only. Record host version or unknown, profiles, bundles, dependency specs, state directories, session format, and the observed patch layout.
2. Classify: map observations to the conflict classes in section 4. Do not infer a conflict without an observation.
3. Plan: for each conflict, produce detection evidence, our capability and its status, the advantage with scope, the non-claims, the unknowns, and reversible options.
4. Dry-run: show what would change. Do not write.
5. Apply: only when the host is understood. Journal before/after, keep a backup, and stop on an unreadable boundary file.
6. Verify: rerun the probes, compare the result, and append the evidence.
7. Export: redacted report. No absolute paths, credentials, or session bodies.

## 4. Conflict classes

1. Namespace: bundle or plugin name collision.
2. Patch: a patch row id that replaces an existing config.
3. Dependency: a file: or link: spec that is missing or points into an archive.
4. Version: host API or version drift.
5. Tool: two plugins registering the same tool name.
6. Skill: two skills with the same name.
7. MCP: a server or tool name collision.
8. Config: a settings namespace collision.
9. State: two tools writing the same state directory.
10. Prompt: both sides writing the same AGENTS.md or system prompt section.
11. Session: an unreadable or compressed session format.
12. Credentials, permissions, network: a secret on disk, a sandbox denial, or an unexpected egress path.

## 5. Evidence object

The wire format is spec/conflict-report.schema.json. `subject.version` identifies the artifact that produced the report: the methodology version (`mugendai.methodology/1`) for a conformance run, the product version for a host adapter probe.

Every conflict requires:

- detection: command, exit, stdoutSha256, sampledAt, repeatable.
- owner: host, user, or third-party, with a reference.
- severity: blocker, warn, or info.
- mugendaiCapability: claim, status (verified, unverified, not-applicable), evidenceRef.
- advantage: text, scope, evidenceRef, comparable.
- notClaimed: what this does not claim.
- unknowns: what was not tested.
- reversible: action, backupRef, rollbackCmd, blastRadius.
- decision: forModel and forUser.
- affected (optional): one entry per item the conflict covers, for aggregated conflicts. `ref` names the item (a dependency, a bundle) and `detail` keeps the observed value such as the file: spec. Aggregation must never drop the per-item refs.

## 6. Non-fabrication rules

R1 No evidence, no output. A claim without an evidenceRef is not rendered.
R2 Numbers need a command, a capture time, and repeatability; otherwise describe qualitatively and mark unverified.
R3 A comparison requires the same host version, profile, plugin set and sample time. Otherwise comparable is false; do not write faster, safer or better.
R4 Untested is unknown. Do not write zero or "not supported" without a test.
R5 Do not attribute a cause without evidence.
R6 Reports are generated from probes, not hand-written per environment.

## 7. Evidence levels

See spec/evidence-levels.md. L0 declaration, L1 same-host rerun, L2 zero-state rebuild, L3 different machine, L4 external replication.

## 8. Conformance

fixtures/toy-host is a host-agnostic fixture. conformance/run.mjs must produce the expected conflicts using only Node built-ins, with no import from a host adapter. Deleting adapters/ must not change the result. The deletion test is the survival test for this methodology.

## 9. Porting

See PORTING.md. Implement detect, plan and verify (or declarative probes), and the bounded apply pilot only after meeting its §2.4 safety rules. Provide a fixture and run conformance.

## 10. What not to copy

Host paths, patch shapes, engine ranges, command registration, credentials and panel code belong to an adapter. They are not part of the methodology and must not be imported by it.

## 11. Versioning

mugendai.methodology/1 is independent of the product version and the adapter version. A breaking schema change becomes /2 with a migration note; the old version stays readable for one cycle.
