# Response to the qwen4-max review of v0.7.2

v0.7.2 was reviewed read-only in a separate qwen4-max session on 2026-12-19.
The review confirmed the release (tag-to-bytes reproduction, 103 tests, the
executable-bit fix, CI and Release read-back) and reported six medium findings
and nine low ones. Every medium finding was reproduced on the unfixed tree
first, then fixed with a regression test. The low findings are not claimed fixed.

## Medium findings, disposition in 0.7.3

| # | Finding | Reproduced before fix | Disposition |
| --- | --- | --- | --- |
| M1 | `probe --redact` kept an absolute `file:` spec in `affected[].detail` | yes: a fixture with `file:<abs>\Secret Folder\my pkg` still carried the path after `--redact` | `probe.mjs` passes `redact` into `detectDshConflicts`; the spec detail becomes `<path:xxxxxx>` (the same placeholder shape doctor uses). Regression: `probe --redact also scrubs an absolute file: spec in affected detail` in `test/host-edge-cases.test.mjs`. |
| M2 | `patch-row-replaced` compared rows across profiles as one stack | yes: two profiles each declaring `id: shared` produced a replacement conflict | the adapter builds one stack per profile (profile patch -> home patch -> overlays) and compares only inside it; two profiles are independent. Regression: `the same row id in two different profiles is not a replacement`. |
| M3 | verify missed deletions: an outside-plan ref disappearing, and a planned target gone after | yes: both returned `pass: true` | a planned target present before and absent after is evidence `the planned target is missing after the change` and fails; a ref present only before is `disappeared outside the plan` with `expected: false`. Regressions: the two tests named `verify fails when ...`. |
| M4 | an overlay duplicate planned a non-existent target `profiles/overlay/<name>/cordis.patch.yml` | yes: `kind: config-only` with a fake target | `patchTargetFor` returns null for an owner containing a path separator; the action is `none` with a reason that says an invocation overlay is not a host file. Regression: `an invocation overlay duplicate is not planned against a fake host path`. |
| M5 | a conflict with drifted fields passed `adapter-probe` | yes: `conflicts: [{}]` was read as one valid conflict | `l4Probe` now calls `validateReport` from `methodology/conformance/lib.mjs`; shape errors fail the step. Regressions: `a report with the right schema string but a drifted conflict field still fails` and the old wrong-schema test. |
| M6 | `scripts/` ships but was outside the manifest (same class as the 0.7.1 adapter gap) | yes: the coverage test named three uncovered scripts | `mugendai.json` gains a `scripts` module over `scripts/run-tests.mjs`, `scripts/version-check.mjs`, `scripts/git-guards.mjs`; the coverage walk now includes `scripts`; `check` covers 22 -> 25 files. |

Tests were 103 at the unfixed tree: after adding the regressions and fixing the
code the suite is 109 pass / 0 fail (Node 24.21 and Node 22.14).

## Documentation that changed with the fixes

- `docs/DSH-ASSUMPTIONS.md` gap 3 + correction history: one stack per profile.
- `methodology/PORTING.md` 2.2/2.3: an overlay has no plan target; deletion is a change.
- `adapters/dsh/README.md`: per-profile comparison, and the extra redaction.
- `docs/L4-PROTOCOL.md`: channel 2 now points at a real Release asset and the
  old command examples say 0.7.2 instead of 0.7.0.

## Outside the six medium findings

- Release asset: `mugendai-0.7.2.tgz` was uploaded to Release 488232184
  (id 902348390, 36,328 B, digest sha256:8085ad9c...6459a) and the public download
  was hashed to the same value. The asset was rebuilt from the tag tree, not main.
- GitHub ruleset: NOT created. The authenticated POST to /rulesets returned
  `403 Resource not accessible by personal access token`; before the attempt
  `rulesets=[]` and `/branches/main` reported `protected=false`. Creating the
  ruleset or granting Administration permission remains an author action.
- Low findings L1-L9 from the review were not addressed in this round:
  git-guards escape coverage/wording, conformance toy-host file-hash, duplicate
  plan action ids for same-basename overlays, no session-cap regression, hook
  fail-open documentation, tag protection scope, verify-artifact unreadable
  exit code, install() error reporting, doc freshness. They are listed in the
  review paste and are not claimed as fixed.
- `apply` is still not implemented; this round only repairs the safety net it
  would rely on.
