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

## Reproduce

    curl -s -H 'User-Agent: mugendai' \
      'https://api.github.com/repos/TheBest0721/mugendai/actions/runs?branch=main&per_page=1'

The latest run id and its `head_sha` say which commit was checked; append
`/jobs` to the run URL for the four per-OS, per-Node results. A green run on
the commit being released is the precondition in docs/RELEASE.md.
