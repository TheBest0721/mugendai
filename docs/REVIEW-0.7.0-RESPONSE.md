# Response to the 0.7.0 independent review

The review of 0.7.0 listed 12 findings. Each was reproduced on this checkout
before anything changed; the one that did not reproduce stays in the table with
the experiment that settled it.

| # | Finding | Reproduced | Disposition |
| --- | --- | --- | --- |
| 1 | The manifest covered 17 files; `adapters/dsh` was outside the hash check | yes: a comment added to `adapters/dsh/lib.mjs` still left `check` reporting OK | fixed in 0.7.1: the adapter is a manifest module (22 files) and `test/manifest-coverage.test.mjs` fails on an unlisted shipped script |
| 2 | The lock ships with the package, so `check` proves internal consistency only | yes: edit a file, `check --update-lock`, `check` passes | fixed in 0.7.1: `verify-artifact --file <tgz> --expect <sha256>` |
| 3 | A host with a P0 still reported PASS and exit 0 | yes: `DSH_HOME=<missing> l4` printed `RESULT: PASS`, exit 0 | fixed in 0.7.1: `PASS (host: N P0)` and exit 3 |
| 4 | Declared scripts are not in the package | yes: installed package has no `scripts/`; `npm run version:check` exits 1, and `npm test` ran **zero tests and exited 0** | fixed in 0.7.2: `scripts/` ships; `npm test` goes through `scripts/run-tests.mjs`, which fails with a clear message when tests are not shipped (the tarball still may not carry tests) |
| 5 | Adapter output was not validated against its schema | yes: a report with the wrong schema read as 0 conflicts and passed | fixed in 0.7.2: the step fails on a schema mismatch, with a test that fakes a drifted adapter |
| 6 | Hashes break on a checkout with CRLF | **no**: `git clone -c core.autocrlf=true` then `check` reported OK over 22 files | no change: `.gitattributes` already pins `text=auto eol=lf`. A tool that rewrites EOLs after checkout can still break a tree; that is the edit, not the checkout |
| 7 | The empty-host step was not isolated: it still wrote the real state directory | yes by code: `probeWritable()` used the real home | fixed in 0.7.2: `doctor({ dshHome, mugendaiHome })`; the step injects both and no longer rewrites the environment |
| 8 | Redaction dropped bundle names while keeping profile names | yes: `redact()` omitted `bundles` | fixed in 0.7.2: bundle names are kept and scrubbed; profile names are scrubbed too |
| 9 | `check --json` reported `lock` meaning "lock enforced" | yes | fixed in 0.7.2: the field is `lockEnforced` |
| 10 | The session walk was unbounded | yes: `countFiles(sessionsDir, Infinity)` | fixed in 0.7.2: capped at 20000 with `truncated` |
| 11 | A deterministic fingerprint can be correlated across hosts | yes: the hash had no salt | 0.7.2 adds `MUGENDAI_FINGERPRINT_SALT`; default stays empty so existing reports do not change |
| 12 | `--manifest --json` read `--json` as the manifest path | yes: exit 70, "manifest not found: ...\--json" | fixed in 0.7.2: a following token that starts with `--` is not a value |

## What was not taken from the patch

The patch was not applied. The same findings were repaired here, so the tests
and the wording are this project's; the patched tarball the review produced
(sha256 b49c89c8...) is an artifact of that review, not a release of this
package. Fixes 1-3 (P0) shipped in 0.7.1; 4-12 in 0.7.2, except 6, which did not
reproduce.

## How to re-run the evidence

    git clone -c core.autocrlf=true <repo> /tmp/crlf && cd /tmp/crlf && node bin/mugendai.mjs check
    npm pack && node bin/mugendai.mjs verify-artifact --file mugendai-<v>.tgz --expect <sha256>
    DSH_HOME=<missing> node bin/mugendai.mjs l4; echo $?
    node --test "test/*.test.mjs"
