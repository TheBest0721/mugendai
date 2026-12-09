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

The reference implementation implements one function today. `plan` and `verify` are specified below but **not implemented**; do not claim them.

### 2.1 detect(env) — implemented

Read-only observations. Return host version or unknown, profiles, bundles, dependency specs, state directories and session format. The conformance runner calls only this function plus `validateReport`.

Prefer declarative probes over executable hooks. A probe is data: an id, a path, an assertion. Do not load arbitrary JavaScript from third parties.

### 2.2 plan(env) — draft, not implemented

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

### 2.3 verify(env) — draft, not implemented

Input: the plan and the before/after detection reports. Output: a `mugendai.verify/1` document.

    {
      "schema": "mugendai.verify/1",
      "pass": true,
      "comparisons": [ { "ref": "...", "beforeSha256": "...", "afterSha256": "...", "changed": false } ],
      "evidence": [ "<evidence object>" ]
    }

Rules: verify never writes; a failed comparison is evidence with a reason, not an exception.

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
