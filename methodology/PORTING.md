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

The reference implementation implements `detect`, `plan` (dry-run only) and `verify`. `apply` (methodology step 5) is still specified but not implemented; do not claim it.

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

Two decisions the draft left open: `afterSha256` stays null when the result is unknown (a guessed hash would be a lie), and a conflict without a defined reversible fix becomes a `none` action instead of being dropped, so the plan still accounts for it. `apply` is not implemented: a plan is always `dryRun: true`.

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
