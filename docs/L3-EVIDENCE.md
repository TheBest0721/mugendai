# L3 evidence: a clone on a second machine

The evidence levels call a pass on the author's machine L2. L3 means the same
suite ran on a clone that is not this machine. This note records how L3 was
reached and what it found.

## Method

GitHub-hosted runners are the second machine: a fresh VM, a fresh checkout of
the repository, no workspace state from the author. `.github/workflows/ci.yml`
runs the same steps a person runs locally:

    git clone https://github.com/TheBest0721/mugendai
    node --check <every shipped script>
    npm run version:check
    npm run check
    npm test

The matrix is `os: [ubuntu-latest, windows-latest]` x `node: [22, 24]`: four
jobs per commit. The Ubuntu jobs are the evidence that matters here — before
this change the suite had only ever run on Windows.

## Result

| Run | Commit | Windows 22 | Windows 24 | Ubuntu 22 | Ubuntu 24 |
| --- | --- | --- | --- | --- | --- |
| [48598898137](https://github.com/TheBest0721/mugendai/actions/runs/48598898137) | `4b28693` ci: add ubuntu to the matrix | pass | pass | **fail** | **fail** |
| [48599302405](https://github.com/TheBest0721/mugendai/actions/runs/48599302405) | `dafb6d1` test: fix the username scan | pass | pass | pass | pass |
| [48599993279](https://github.com/TheBest0721/mugendai/actions/runs/48599993279) | `5193075` docs: mark L3 done | pass | pass | pass | pass |

In the first run both Ubuntu jobs failed at `Run npm test` (step 15). In the
second run all fifteen steps of the Ubuntu job, `npm test` included, succeed.

## The defect the second machine found

`test/pack-install.test.mjs` asserted that the published tarball does not carry
the builder's username, using `text.includes(os.userInfo().username)`. GitHub's
Ubuntu runners run as `runner` — an ordinary English word that appears in
`README.md` and `methodology/PORTING.md`, both of which ship in the tarball.
On a clean package the assertion therefore failed with `(username)` offenders.

The fix keeps the intent and drops the false positive: a username is reported
only when it is a path segment (`/home/runner/...`, `C:\Users\runner\...`).
The scan also reports `/home/<name>/`, `/Users/<name>/` and drive-letter paths,
so it still catches a leak from a machine whose account is not `runner`.
`test/pack-install.test.mjs` pins both directions through `findLeaks`.

## Limits

- The runners are GitHub-hosted images (`ubuntu-latest`, `windows-latest`),
  selected by label and not pinned by digest; an image update can change the
  environment between runs.
- macOS is not in the matrix, so no Apple-specific behaviour is covered.
- L3 means "a machine that is not the author's". L4 (an independent user
  installing the package) is still open: the tarball install on the runners is
  the project testing itself, not an outside user. docs/L4-PROTOCOL.md is the
procedure for collecting that run.

## Non-administrator machine

The runners run as administrators. An install from a non-admin account is a
different condition: no system-wide prefix and no PATH write, which is exactly
where a "works on my machine" report usually comes from. `npm install
--prefix <user dir>` covers it without elevation; the procedure is in
docs/L4-PROTOCOL.md ("No administrator rights").

A run on the author's own second machine stays L3: it is a different machine,
not an independent operator.

| Date | Machine | OS / Node | Version | Steps | Result |
| --- | --- | --- | --- | --- | --- |
| 2026-12-11 | second personal machine, non-admin account | Windows x64 / Node 24.21.0 | 0.7.0 | 4/4 | PASS — 0 P0 on that host (3 warnings), 1 profile, adapter reported 3 conflicts |

What this row does not show, read before quoting it:

- `package-integrity` passed over **17 files**. `adapters/dsh/*.mjs` is not in the
  manifest, so the code that actually reads `~/.dsh` is not covered by the hash
  check. This is P0-1 in the independent review of the same version.
- A host with a P0 still produced `RESULT: PASS` and exit 0 in 0.7.0, because
  `real-host` is observed and never judged. On this run the host had 0 P0, so
  the point is untested here rather than contradicted. 0.7.1 changes it: exit
  3 and PASS (host: N P0) (review P0-3).
- The operator is the author, so this is L3 by definition and says nothing about
  an independent user.

## New machine — 2026-12-23 (v0.7.3)

| Date | Machine | OS / Node | Version | Steps | Result |
| --- | --- | --- | --- | --- | --- |
| 2026-12-23 | new machine, non-admin account | Windows x64 / Node 24.22.3 | 0.7.3 | 4/4 | PASS — 0 P0 on that host (2 warnings), 1 profile, adapter reported 2 conflicts; DSH 0.3.0-rc.4, deep-ptc 2.9.9, 2 sessions (not zero) |

The run followed `docs/NEW-MACHINE-VALIDATION.md`. The GitHub Release v0.7.3
tarball (37,793 B) matched the published SHA-256, was installed with
`npm install --prefix` under a non-admin user profile, and `l4 --json` exited 0
with `summary.status=pass`, `summary.ok=true`, `hostP0=0`. The steps were
pass / pass / observe / pass; `package-integrity` covered 25 files and `check`
reported 0 issues.

- Warnings: `session-format` (P2, 2 zstd sessions) and `dsh-version` (P3,
  unknown). With only `MUGENDAI_DSH_VERSION=0.3.0-rc.4` set for the child
  process, `dsh-version` and the adapter's `host-version-unknown` disappeared;
  `session-format` stayed, and `l4` stayed exit 0 / pass.
- Conflicts: `session-compressed` (info) × 1 and `host-version-unknown`
  (warn) × 1; both read-only with `reversible.action=none`. The adapter report
  passes the `mugendai.conflict-report/1` validator with 0 errors.
- The host had 2 sessions (not zero) and 1 profile. 0 sessions is not a
  requirement; no session or plugin was deleted to force a zero count.
- Environment deviations: PowerShell 7 was absent (the shell was Windows
  PowerShell 5.1), Node/npm were not on PATH, and the run used DSH's bundled
  Node v24.22.3 plus a temporary official npm package; no admin rights and no
  PATH change.
- Not done: v0.7.4 candidate smoke, full `npm test` (out of scope), and L4.
  The operator is not independently verified as an outside user, so this is
  recorded at L3 only. The 30 cross-file checks, the raw doctor JSON and
  `SHA256SUMS.txt` cited by the report were not in the three returned files
  and were not re-verified here; the two JSON reports were.
- SHA-256 of the returned reports (also kept in the local, gitignored
  `_analysis/new-machine-20261223/`): `mgd-l4.json`
  `4dccb06682db7637cd73238329e4822bdc81a3f0066caea433c95cd966f18b6d`;
  `adapter-conflicts.json`
  `2349fa927e41c08799b6a5e508d850b82a03630412b6ad2bf8aefa75e2a24013`.

## Reproduce

    curl -s -H 'User-Agent: mugendai' \
      'https://api.github.com/repos/TheBest0721/mugendai/actions/runs?branch=main&per_page=1'

The latest run id and its `head_sha` say which commit was checked; append
`/jobs` to the run URL for the four per-OS, per-Node results. A green run on
the commit being released is the precondition in docs/RELEASE.md.
