# Release runbook

This is the only supported release path. It assumes a local Windows checkout and Git Bash or PowerShell.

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
10. Create a GitHub Release for the tag. Use Conventional Commits for the notes.
11. Verify the artifact in a temp directory: npm pack, then install the tarball into an empty DSH_HOME, run doctor and check.

## Rollback

- Before push: git reset --soft HEAD~1, fix, recommit.
- After push: do not rewrite history. Delete the tag locally and remotely if it is wrong, revert the release commit, and publish a new patch version.
- If the tarball is bad: mark the GitHub Release as withdrawn, publish a new patch, and note the reason in the release notes.

## Never

- Never put credentials, tokens, absolute local paths, or real usernames in this document or in the package.
- Never run npm publish while package.json has private: true.
- Never tag a commit that has not passed CI.
