# L4 evidence: an outside user installs the package

The procedure is docs/L4-PROTOCOL.md. This file holds the rows: a version is L4
for a platform only when a row below says so.

No run is recorded yet. The tooling is ready in v0.7.0 (`mugendai l4`), and the
return path is .github/ISSUE_TEMPLATE/l4-report.yml.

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
