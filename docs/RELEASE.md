# Release runbook

This is the only supported release path. It assumes a local checkout on Windows or Linux; the shell steps work in PowerShell, Git Bash or /bin/sh. CI runs the same checks on ubuntu-latest, so a Windows-only pass is no longer enough (docs/L3-EVIDENCE.md).

## Preconditions

- You are on main and the working tree is clean: git status --porcelain prints nothing.
- CI is green for the commit you are releasing.
- npm run version:check exits 0.

## Steps

1. Decide the next semantic version (for example 0.2.1 or 0.3.0).
2. Edit package.json version. This is the single source of truth.
3. Edit mugendai.json version to the same value.
4. Refresh the lock: node bin/mugendai.mjs check --update-lock
5. Verify: npm run version:check; npm run check; npm test
6. Inspect the package contents: npm pack --dry-run
7. Commit: chore(release): vX.Y.Z
8. Tag: git tag -a vX.Y.Z -m "mugendai vX.Y.Z"
9. Push: git push origin main; git push origin vX.Y.Z
10. Create a GitHub Release for the tag. Use Conventional Commits for the notes, archive them as docs/release-notes/<tag>.md, and write the body in two sections (Chinese, then English) as the host and the larger plugins do. docs/release-notes/v0.6.2.md is the worked example.
11. Verify the artifact in a temp directory (the tarball is self-contained; test/pack-install.test.mjs guards this):

        npm pack
        node bin/mugendai.mjs verify-artifact --file mugendai-<version>.tgz --expect <sha256>
        # exit 0: this file is the release. The lock inside cannot prove that; it ships with the package.
        npm install --prefix <tmp>/app ./mugendai-<version>.tgz --no-audit --no-fund
        node <tmp>/app/node_modules/mugendai/bin/mugendai.mjs version
        # prints <version>; anything else means the package is broken

        DSH_HOME=<tmp>/empty node <tmp>/app/node_modules/mugendai/bin/mugendai.mjs doctor --json
        # exit 2 on an empty home: warnings only, zero P0. exit 1 means a real blocker

        node <tmp>/app/node_modules/mugendai/bin/mugendai.mjs check --json
        # exit 0 and "issues": [] — installed files still match the packed lock

        node <tmp>/app/node_modules/mugendai/adapters/dsh/probe.mjs --home <dsh-home>
        # a mugendai.conflict-report/1 document; read-only

    Keep USERPROFILE/HOME pointed at a temp directory while running doctor: its state-dir check writes ~/.mugendai.

## Rollback

- Before push: git reset --soft HEAD~1, fix, recommit.
- After push: do not rewrite history. Delete the tag locally and remotely if it is wrong, revert the release commit, and publish a new patch version.
- If the tarball is bad: mark the GitHub Release as withdrawn, publish a new patch, and note the reason in the release notes.

## Never

- Never put credentials, tokens, absolute local paths, or real usernames in this document or in the package.
- Never run npm publish while package.json has private: true.
- Never tag a commit that has not passed CI.
