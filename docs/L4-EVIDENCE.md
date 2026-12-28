# L4 evidence: an outside user installs the package

The procedure is docs/L4-PROTOCOL.md. This file holds the rows: a version is L4
for a platform only when a row below says so.

No **L4** run is recorded yet. The tooling is ready in v0.7.0 (`mugendai l4`), and the
return path is .github/ISSUE_TEMPLATE/l4-report.yml. A clean-host run is recorded
below; it is deliberately not counted as L4.

| Date | User (as they asked to be named) | OS / Node | Version | Channel | Result | Notes |
| --- | --- | --- | --- | --- | --- | --- |

## What a row means

- "Result" is the report's own verdict: PASS, FAIL, or PARTIAL (name the steps
  that ran). A partial run is still evidence, labelled as partial.
- A FAIL row stays in the file after it is fixed; the fix is a new row, not an
  edit. Do not overwrite the observation.
- One row is one person on one platform and one version. It is L4 for exactly
  that combination, not "cross-platform support".
- Quoting the user's report is fine; editing it is not. Link the issue.

## Clean-host run in a virtual DSH (L2+, not L4)

The levels call a pass on the author's machine L2. A virtual DSH is a fresh DSH
home with the same host build and the same installed plugins, and none of the
author's sessions. It is a real host: DSH creates it, boots it and writes to it.
It is still the same author, machine, account and OS, so this run is **L2+
(clean host)** — not L3 (another machine) and not L4 (an independent operator).

| Date | Environment | Host home | Profiles | Version | Result |
| --- | --- | --- | --- | --- | --- |
| 2026-12-13 | win32 x64, Node v24.21.0, 16 CPU | `.dsh-virtual/deep-ptc-preview-4CDhs1/.dsh` | 1 (`virtual`), 18 deps, 19 bundles | 0.7.2 | `l4` PASS, exit 0 |

- `doctor`: exit 2, 0 P0, 2 warnings (`session-format` zstd; `dsh-version` unknown).
- `l4`: package-integrity PASS (22 files, 0 issues), empty-host PASS (exit 2, 0 P0,
  2 warnings), real-host OBS (exit 2, 0 P0, 2 warnings), adapter-probe PASS
  (`mugendai.conflict-report/1`).
- Adapter conflicts: `session-compressed` and `host-version-unknown` only — both
  environment observations. None of the five injected classes
  (`bundle-duplicate`, `file-dep-missing`, `patch-duplicate-row`,
  `patch-row-replaced`, `bundle-patch-missing`) fired.
- The five classes are also pinned one fixture at a time by
  `test/conflict-injection.test.mjs`; that test is what proves isolation, and the
  virtual run is what proves the probe stays quiet on a host it did not create.

What this run adds: the probe was pointed at a home produced by DSH itself, not
by `mkdtemp`, and reported no class it was not designed to report. What it does
not add: an independent operator, non-administrator privileges, another OS, or
desktop-only surfaces. Those remain L4's job.
