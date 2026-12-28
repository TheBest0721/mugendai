# L4 protocol: an outside user installs the package

L4 in methodology/spec/evidence-levels.md is "external replication: real
independent use". L3 already covers a machine that is not the author's
(GitHub-hosted runners, docs/L3-EVIDENCE.md); it does not cover an independent
operator. This note is the procedure that turns one outside install into
recorded evidence, and it states what that evidence does and does not prove.

## Who counts as the outside user

- Someone who is not the author and does not share the author's checkout.
- One person, one machine, one version per record. CI is not a person; the same
  author on a second machine is L3, not L4 — however different the privileges.
  The CI runners run as administrators, so a non-admin second machine is a
  useful L3 variant, but it is still the author operating it.

## How the user gets the package

Four channels exist. **Channel 1 is not live yet** (the package is still private and the
registry returns 404, checked 2026-12-25). An outside user today should use
channel 2, 3 or 4.

1. **npm registry — not available yet.** This would be the mainstream channel
   for a Node CLI, but the package is still `private: true` and the registry
   returns HTTP 404 as of 2026-12-25, so `npx -y mugendai@0.8.8 l4` cannot
   work yet. Publishing needs the maintainer's account, `private: true` removed
   from package.json, and a release that has passed CI (docs/RELEASE.md); do
   not publish from a working tree that has not. Until then, skip this channel.

2. **GitHub Release asset** — no npm account, one URL:

       npm install -g https://github.com/TheBest0721/mugendai/releases/download/v0.8.8/mugendai-0.8.8.tgz

   v0.8.8 carries the packed tarball as a release asset (sha256
   b58a8765dc84e1d5be4ca674548d0a1a58291251df0a8258d17869b1dc5112f1).
   `npm install -g <URL>` fetches and installs in one step; to confirm the bytes
   before installing, download the URL (browser or `curl -L -O`), run the native
   hash command in "Confirm the bytes first", then `npm install -g ./mugendai-0.8.8.tgz`.

3. **No npm: Node + tar** — the smallest path on a machine that has Node 22+ and tar.
   First check the downloaded file with the operating system's own hash tool — in
   PowerShell `Get-FileHash -Algorithm SHA256 .\mugendai-0.8.8.tgz`, on Linux
   `sha256sum mugendai-0.8.8.tgz` and on macOS `shasum -a 256 mugendai-0.8.8.tgz` — and continue only if it prints
   `b58a8765dc84e1d5be4ca674548d0a1a58291251df0a8258d17869b1dc5112f1`. Then:

       tar -xzf mugendai-0.8.8.tgz
       node package/bin/mugendai.mjs verify-artifact --file mugendai-0.8.8.tgz --expect b58a8765dc84e1d5be4ca674548d0a1a58291251df0a8258d17869b1dc5112f1
       node package/bin/mugendai.mjs l4 --json

   There are zero runtime dependencies, so the extracted `package/` directory is
   runnable as is: no install step, no PATH change, no DSH profile write. The
   `l4 --json` report is printed to stdout (redirect it to a file if you want to
   send it). Disk side effects: the `empty-host` step creates a temporary
   directory under `os.tmpdir()` and removes it afterwards; the doctor write
   probe creates `~/.mugendai`, writes and deletes `~/.mugendai/.probe`, leaving
   an empty directory only when `~/.mugendai` was empty before. The tarball must
   still match the published digest before reporting (see "Confirm the bytes first").

4. **A tarball handed over directly** — zero infrastructure. The maintainer runs
   `npm pack`; the recipient then installs the tarball:

       [maintainer] npm pack
       [recipient]  npm install -g ./mugendai-0.8.8.tgz

   This is the fallback when neither of the above is available. It costs the
   maintainer the file transfer and gives the user no provenance beyond what
   they were told, which is why the channel is recorded in the evidence row.
   Before installing, check the handed-over tarball against the published sha256
   above with the native hash command in "Confirm the bytes first".

Node 22 or newer is the only requirement. The probe is local and offline; it
uses a temporary directory under `os.tmpdir()` for the `empty-host` step (removed
afterwards) and touches `~/.mugendai` only via the write probe: the `.probe`
file is removed again, and
the empty ~/.mugendai directory stays if it was empty before.

### No administrator rights

A global install is not required, and neither is a writable PATH. Install into a
directory the user owns and run the CLI from there:

    npm install --prefix "$env:LOCALAPPDATA\mgd" .\mugendai-0.8.8.tgz
    node "$env:LOCALAPPDATA\mgd\node_modules\mugendai\bin\mugendai.mjs" l4

On Linux and macOS the same shape works with a prefix under $HOME
    (`npm install --prefix "$HOME/.local/mgd" ./mugendai-0.8.8.tgz`). This path
writes only inside that prefix and ~/.mugendai, needs no administrator rights,
and leaves a system-wide Node installation untouched. It is the path to use when
the account is not an administrator, and the one CI does not cover: the runners
are administrators.

## What the user runs

The bare `mugendai` forms assume a global install (channel 2 or 4, or an npm
prefix on PATH). After channel 3 (the no-npm tar) they do not exist; run the
same subcommands through the extracted package:

    node package/bin/mugendai.mjs l4              # channel 3 — human summary
    node package/bin/mugendai.mjs l4 --json       # channel 3 — the report to send back

    mugendai l4              # global install only — human summary
    mugendai l4 --json       # global install only — the report to send back

Four steps, and what each one means:

| Step | What it does | Passes when |
| --- | --- | --- |
| package-integrity | `check` over the installed files against the shipped lock | 0 blocking issue |
| empty-host | `doctor` against a fresh, empty DSH home | exit 0 or 2, 0 P0 |
| real-host | `doctor` against the user's own environment | observed, never judged |
| adapter-probe | `adapters/dsh/probe.mjs --home <DSH_HOME> --redact` | a valid `mugendai.conflict-report/1` |

Exit codes:

| Code | Meaning |
| --- | --- |
| 0 | every step passed and the host has no P0 |
| 3 | the tool passed but the host has at least one P0 |
| 1 | a step failed: a defect in the package, or an environment it could not read |

A skipped adapter is a gap the report shows, not a failure: adapters are
disposable by contract (R2).

"real-host is observed, never judged" is deliberate: a user whose own DSH
install has a P0 is reporting a fact about their machine, not a defect in
Mugendai. But an observed fact still has to reach the exit code, or a reader who
sees PASS stops looking. 0.7.1 therefore returns 3 and prints
PASS (host: N P0); 0.7.0 returned 0 in that case, which the independent review of
that version called out (P0-3).

### What the summary counts mean

`summary.warnings` is the real-host doctor's warning count; `summary.conflicts`
is the adapter-probe conflict count. Each is a non-negative integer when the
step reported it and `null` when it did not — unknown is never written as 0.
`humanL4()` prints those counts on the PASS line and adds "not a clean bill"
when either count is non-zero or unknown: PASS means no step failed, not that
the host is clean. Old reports that lack the two summary fields still work:
the human view derives the counts from their steps.

### Confirm the bytes first

The lock inside the package proves internal consistency only: it ships with the
package and can be regenerated. The v0.8.8 release asset is identified by this
sha256:

    b58a8765dc84e1d5be4ca674548d0a1a58291251df0a8258d17869b1dc5112f1

Hash the downloaded file with the operating system's own tool before you unpack
or install it, and continue only if the digest matches:

    PowerShell:   Get-FileHash -Algorithm SHA256 .\mugendai-0.8.8.tgz
    Linux:        sha256sum mugendai-0.8.8.tgz
    macOS:        shasum -a 256 mugendai-0.8.8.tgz

After the tarball is in place, `verify-artifact` repeats the check against the
same digest from inside the package:

    mugendai verify-artifact --file mugendai-0.8.8.tgz --expect b58a8765dc84e1d5be4ca674548d0a1a58291251df0a8258d17869b1dc5112f1

With channel 3 use `node package/bin/mugendai.mjs verify-artifact --file ... --expect ...`.

Exit 0 is a match, 1 a mismatch, 70 an unreadable file, 64 a malformed digest. A package that matches
its published digest is the only version worth reporting against.

## What the user sends back

The `--json` report, pasted into the [L4 issue form](https://github.com/TheBest0721/mugendai/issues/new?template=l4-report.yml)
(.github/ISSUE_TEMPLATE/l4-report.yml), plus the two things no report can
derive: what they were trying to do, and what surprised them.

The report carries no absolute path, no username, no credential, no session
content: detail strings pass through `redact`/`scrub`, and the adapter runs
with `--redact`. It does carry the host shape (OS, arch, the full Node version,
CPU count), the profile count, warning/conflict counts and a fingerprint — that
shape is what makes the evidence checkable. It does not carry profile names or
a bundle count (those are in `doctor --json --redact`, not in the l4 report). A user who is uncomfortable with it can read
`lib/doctor.mjs` and `lib/l4.mjs` first, and may send only the steps they
choose; a partial report is still evidence, labelled as partial.

## What the maintainer records

One row per run in docs/L4-EVIDENCE.md:

| Date | User (as they asked to be named) | OS / Node | Version | Channel | Result | Notes |
| --- | --- | --- | --- | --- | --- | --- |

Rules:

- Label the highest level actually reached. One outside install is L4 for that
  version on that platform; it is not "cross-platform support".
- A failure is evidence too. Record it, fix it, and the next run is a new row;
  do not overwrite the failed row.
- Do not edit the user's report. Quote it, or link to the issue.

## What L4 does not prove

- Not behaviour on a platform nobody ran it on.
- Not the methodology's claims: those are L1/L2 evidence.
- Not a substitute for `test/pack-install.test.mjs`, which stays the regression
  guard for the install path on the author's machine and on CI.
