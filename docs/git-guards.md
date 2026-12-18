# Git guards

Three Git hooks that stop the accident class behind
[INC-2026-1212](https://github.com/Iamliuxiaozhen/Operation-Historyfall): an
agent rewrote 22 commits, 19 of them already published, to fix one character in
a commit subject. The commands were permitted without a single approval because
a file sandbox governs files, not history.

The hooks are plain POSIX `sh`, depend on nothing but Git, and live in
`.githooks/` so they are reviewed and versioned with the code. They were written
for this repository from the incident report and Git's own hook semantics; that
repository carries no license, so none of its code was copied.

## What is refused

| Hook | Refuses | Escape, one command only |
|---|---|---|
| `pre-rebase` | A rebase whose rewrite set intersects commits reachable from any remote-tracking ref. | `git rebase --no-verify` |
| `reference-transaction` | A non-fast-forward move of a branch that would drop published commits. A branch deletion that would orphan commits no other ref reaches. | `ALLOW_REF_REWRITE=1` / `ALLOW_REF_DELETE=1` |
| `pre-push` | A non-fast-forward push to a branch, or deleting a remote branch. | `ALLOW_FORCE_PUSH=1` / `ALLOW_REMOTE_DELETE=1` |

`reference-transaction` is the load-bearing guard: `--no-verify` cannot skip
it, and it sees the branch pointer move whether the cause was `rebase`,
`reset --hard`, `commit --amend`, `branch -f` or a deletion. `pre-rebase`
exists to fail earlier with a clearer message. `pre-push` covers the case where
history was already rewritten before the guard was installed.

Local work is not blocked: fast-forward commits, merges, amending unpublished
commits and deleting fully merged branches all pass.

## Install, check, remove

```sh
node scripts/git-guards.mjs install    # sets core.hooksPath=.githooks for this clone
node scripts/git-guards.mjs check      # exit 0 only when the hooks are active
node scripts/git-guards.mjs uninstall  # unsets it again
```

Installing changes one local config value and nothing else; no hook is copied
into `.git/hooks`, no history is touched, no remote is contacted. If
`core.hooksPath` already points somewhere else, `install` refuses unless you
pass `--force`.

## Escapes

Every guard has exactly one narrow, documented escape, and the escape is tested
next to the refusal. A guard with no exit gets replaced by
`core.hooksPath=/dev/null`, which is worse than no guard.

```sh
git rebase --no-verify                    # skip pre-rebase only; ref guard still applies
ALLOW_REF_REWRITE=1 git reset --hard ...  # allow one non-fast-forward move
ALLOW_REF_DELETE=1 git branch -D ...      # allow deleting one branch with unique commits
ALLOW_FORCE_PUSH=1 git push --force-with-lease ...
ALLOW_REMOTE_DELETE=1 git push --delete ...
```

Never set these in a profile or a wrapper: they are meant to be typed once, for
one command, after reading why the guard fired.

## Deliberate limits

A guard that overstates itself is worse than no guard.

- **A determined process can turn all of it off** with
  `git -c core.hooksPath=/dev/null ...`. The hooks stop carelessness, not
  intent.
- **`pre-rebase` trusts remote-tracking refs.** Fetch before relying on it; a
  stale `origin/main` narrows its view.
- **The ref guard resolves a zero old value from the ref itself.** `git
  update-ref -d` and `git branch -D` pass an all-zero old value to the hook, so
  the deletion check reads the ref directly at the prepared state.
- **Windows has no executable bit.** Git for Windows runs the shebang; on POSIX
  `install` sets the mode and `check` verifies it.
- **Server-side rules are the only protection for other clones.** Enable a
  GitHub ruleset on `main` that blocks force pushes and deletions; the hooks
  protect this working copy, not the remote.
  **Status 2026-12-19: not configured.** A POST to `/repos/TheBest0721/mugendai/rulesets` returned
  `403 Resource not accessible by personal access token` (the token has no
  Administration permission); `GET /branches/main` still says `protected:false`
  and `GET /rulesets` is empty. Author step: GitHub Settings -> Rules -> Rulesets ->
  New branch ruleset, target `main`, enforcement Active, add *Restrict deletions*
  and *Block force pushes*, leave bypass empty. Update this note to active only
  after the readback says `protected:true`.
- **The hooks are not shipped to npm consumers.** `package.json#files` does not
  include `.githooks`; they are development guards for this checkout.

## Tests

```sh
node --test test/git-guards.test.mjs
```

The tests build throwaway repositories under the OS temp directory and assert
refuse/allow for: rebasing published commits, rebasing local-only commits,
`reset --hard` over a published commit, deleting a branch with unique commits,
deleting a merged branch, an ordinary commit, the rewrite escape, a force push
with and without its escape, and the installer round-trip. They never touch a
real repository.
