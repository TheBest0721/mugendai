# Porting the methodology to another host

Status: trial | License: CC BY 4.0

## 1. Map the concepts

| Generic concept | What to find on the new host |
| --- | --- |
| host home | the directory that holds profiles and state |
| profile | a named composition of bundles and settings |
| bundle | a distributable set of plugin rows and code |
| patch | the user or profile layer that inserts or overrides rows |
| capability | a service, event, tool or slot the host actually provides |
| session | the durable log the host replays |

## 2. What to implement

The reference implementation implements `detect`, `plan` (dry-run document), `verify` and a bounded `apply` pilot (step 5) for config-only `patch-duplicate-row` actions. The pilot is not a general repair engine; see §2.4 for its whitelist and failure rules.

### 2.1 detect(env) — implemented

Read-only observations. Return host version or unknown, profiles, bundles, dependency specs, state directories and session format. The conformance runner calls only this function plus `validateReport`.

Prefer declarative probes over executable hooks. A probe is data: an id, a path, an assertion. Do not load arbitrary JavaScript from third parties.

Evidence labelled `file-hash` is the SHA-256 of the bytes on disk. Never hash a re-serialised parsed object and call it a file hash: whitespace-only edits would be invisible and an independent verifier would compute a different value.

### 2.2 plan(env) — implemented (dry-run only)

Input: a detection report and the host root. Output: a `mugendai.plan/1` document.

    {
      "schema": "mugendai.plan/1",
      "generatedAt": "<iso-8601>",
      "subject": { "name": "...", "version": "...", "contract": "..." },
      "actions": [
        {
          "id": "<stable id>",
          "kind": "none | config-only | restore-file",
          "target": "<host-relative path>",
          "beforeSha256": "<hex or null>",
          "afterSha256": "<hex or null>",
          "backupRef": "<path or null>",
          "rollbackCmd": "<command or null>",
          "blastRadius": "<read-only | profile | host>",
          "dryRun": true
        }
      ]
    }

Rules: no action without a conflict that justifies it; every action carries a rollback; the plan is rendered before anything is applied; an unknown stays unknown instead of becoming a guessed action.

The reference implementation maps conflicts like this:

| Conflict | kind | target |
| --- | --- | --- |
| patch-duplicate-row | config-only | the patch file the conflict names (`profiles/<owner>/cordis.patch.yml`, or `cordis.patch.yml` for the home) |
| every other conflict | none | null, with a `reason` that says why nothing is automated |

Only a persistent host file has a plan target. A duplicate in an invocation overlay (`owner.ref` = `overlay/<name>`) is not a host path, so it stays a `none` action with a reason saying so; it is never mapped to a made-up `profiles/overlay/...` path.

Two decisions the draft left open: `afterSha256` stays null when the result is unknown (a guessed hash would be a lie), and a conflict without a defined reversible fix becomes a `none` action instead of being dropped, so the plan still accounts for it. A plan is always a dry-run document (`dryRun: true`); `apply` consumes a plan only after the §2.4 checks.

Action ids are unique within one plan document. If two conflicts would produce the same natural id (for example two invocation overlays with the same basename), the first keeps that id and later collisions receive `#2`, `#3`, and so on in report order. That suffix is part of the deterministic id, not a random UUID.

### 2.3 verify(env) — implemented

Input: the plan and the before/after detection reports. Output: a `mugendai.verify/1` document.

    {
      "schema": "mugendai.verify/1",
      "pass": true,
      "comparisons": [ { "ref": "...", "beforeSha256": "...", "afterSha256": "...", "changed": false } ],
      "evidence": [ "<evidence object>" ]
    }

Rules: verify never writes; a failed comparison is evidence with a reason, not an exception.

The reference implementation compares the evidence refs the plan touches. Comparisons outside the plan are marked `expected: false`. `pass` is true only when every planned target changed and nothing outside the plan changed; schema problems and failed comparisons are evidence entries, never exceptions.

Deletion is a change. A planned target present in `before` and absent from `after` is evidence `the planned target is missing after the change` and `pass` is false; a ref present only in `before` is `disappeared outside the plan` (`expected: false`). Absence is never treated as unchanged.

### 2.4 apply(plan) — bounded pilot (0.8.0)

The pilot is the only write path. It is a methodology fixture command, not a DSH-specific CLI: the runner's generic detection supplies the host-shaped fixture, and the same module can accept another detector later. Real `~/.dsh` was not written while validating it.

**Whitelist and explicit selection.** Only `kind: config-only` actions whose conflict is `patch-duplicate-row` are executable. The target must be `cordis.patch.yml` (home scope) or `profiles/<one segment>/cordis.patch.yml` (profile scope). Overlay owners, unknown owners, absolute/`..` targets, unknown action kinds and non-dry-run plans are refused before any write. A home-scope action additionally needs `--allow-host-scope`. `apply` is dry-run unless `--confirm` is present; the plan must be `mugendai.plan/1` and every action must carry `dryRun: true`.

```sh
node methodology/conformance/run.mjs --root <toy-host-root> --plan > plan.json
node methodology/conformance/apply.mjs --root <toy-host-root> --plan plan.json             # dry-run
node methodology/conformance/apply.mjs --root <toy-host-root> --plan plan.json --confirm
node methodology/conformance/apply.mjs rollback --root <toy-host-root> --journal-id <id> --confirm
```

The conformance runner needs the fixture's `expected.json`. The apply command returns a `mugendai.apply/1` result; the journal uses `mugendai.apply-journal/1`.

**Revalidation before write.** `apply` re-runs detection, validates the fresh report, regenerates the plan and requires every executable action's id, target and `beforeSha256` to match. Every target must be a regular file reached without symlink components, and its current bytes must still match `beforeSha256`. Missing, unreadable, non-regular or changed boundary files abort before any write; so do an existing backup or journal.

**What is changed.** Only top-level patch items are judged. A row id declared more than once has its earlier items removed and its last item kept, making “later wins” explicit. Non-duplicate items are not rewritten; nested `- id:` rows (indented) are not counted. Column-0 lines that do not fit the list shape, comments/blanks/document markers abort instead of being guessed. The file must be valid UTF-8; a BOM and original line endings are preserved. A leading BOM is encoding noise, not part of the first row's id: it is stripped before counting top-level rows, and the file's BOM is written back unchanged. A row id is read as a YAML scalar: plain, single-quoted or double-quoted (with `''` and JSON escapes inside quotes). A quoted id with spaces is one id — `"dup one"` and `dup` are different rows; an unreadable quoted shape is not counted and not rewritten. A `patch-duplicate-row` conflict names its layer's host-relative file in `target` (`cordis.patch.yml` or `profiles/<one segment>/cordis.patch.yml`); `plan` uses that instead of the owner label, because a profile may itself be called `home`.

**Backup, journal, atomic write.** Before writing, keep `<target>.mugendai.bak` with the exact original bytes and create `.mugendai/journal/<journalId>.json` exclusively with `{planId, target, beforeSha256, afterSha256, backupRef, ts, rollbackCmd}` (plus schema, id and state). Exclusive creation (`wx`) is also the lock between concurrent appliers: a caller that loses either race fails with `backup-exists` or `journal-exists` and removes only artifacts it created itself, never the owner's — otherwise the winner's backup would vanish and its rollback would be lost. The new bytes are written to a same-directory temporary file, synced, then renamed over the target.

**Post-write verification and rollback.** `apply` re-detects and calls `verify(plan, before, after)`. If verification fails, every applied action is rolled back and the command exits non-zero. The journal's `rollbackCmd` is a real executable command (not a description); `rollback` checks current bytes against `afterSha256` and the backup against `beforeSha256`, restores atomically, and appends a rollback record to the journal. A target changed after apply makes rollback refuse rather than overwrite it. `verify` also requires that the after report no longer lists a `patch-duplicate-row` for a planned target: a changed hash alone is not a verified fix (evidence `kind: "conflict"`).

**Journal status (read-only).** `node methodology/conformance/apply.mjs journals --root <root>` prints `mugendai.apply-journal-list/1` with one entry per journal: `journalId`, `target`, `state`, `ts`, `verifiedAt`, `rollbacks`, `rollbackCmd`, `needsAttention`. `needsAttention` is true when the state is `prepared` — an apply interrupted before verification; the carried `rollbackCmd` restores the bytes. Entries that are not valid journals are reported as `state: "invalid"` with an error. This command never writes. A completed rollback leaves the journal and backup as the audit trail and the existing-backup/journal guard still refuses the same plan; archive both deliberately before re-applying.

**Crash durability.** The backup and journal are fsynced before the target is replaced, and the atomic rename is followed by a best-effort directory fsync (POSIX supports it; Windows has no directory fsync, which is caught and skipped). This narrows the power-loss window; it is not a claim of atomicity across every filesystem.

**Archiving a rolled-back journal.** The audit trail keeps blocking the same plan. `node methodology/conformance/apply.mjs archive --root <root> --journal-id <id> --confirm` retires it: only state `rolled-back` with the target still at `beforeSha256` is accepted (otherwise `journal-not-rolled-back` / `archive-stale`), and the journal plus its backup (same sha required) move under `.mugendai/archive/<journalId>-<timestamp>.{json,bak}`. After that the same plan applies again. A `.mugendai.bak` left without a journal is a leftover from before the journal was written — no target write can have happened — so if it equals the current target bytes it can be removed by hand.

**Limits.** This is a pilot for one reversible conflict class; there is no general repair, no network action and no DSH-specific plan/apply CLI. Tests use temporary fixtures only. A host adapter that wants to expose it must pass its own detector and still obey the whitelist, explicit root, confirmation and rollback rules.

## 3. Provide a fixture

Create a toy host with the same shape but no real credentials. Include at least one duplicate bundle, one missing file: dependency, one archive reference and one unknown version. Store the expected conflict ids in expected.json.

## 4. Run conformance

Run methodology/conformance/run.mjs --root <fixture>. It must exit 0 and print a report that validates against the schema. Then copy methodology to a temporary directory with no adapters and run it again; it must still pass.

## 5. Boundaries

- methodology must not import the adapter or the host kernel.
- The adapter maps host details to the generic concepts; it does not redefine the methodology.
- If a host cannot provide a concept, record it as unknown; do not invent a substitute.

## 6. Acceptance checklist

- detect returns observations, not guesses.
- every conflict has detection, evidenceRef, notClaimed and unknowns.
- the report validates against the schema.
- the toy host produces the expected conflict ids.
- deleting adapters does not change the result.
- no absolute path, credential or session body appears in the report.
