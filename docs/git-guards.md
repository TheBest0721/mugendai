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
| `reference-transaction` | A non-fast-forward move of a branch that would drop published commits. A branch deletion that would orphan commits no other ref reaches. Moving or deleting an existing tag. | `ALLOW_REF_REWRITE=1` / `ALLOW_REF_DELETE=1` / `ALLOW_TAG_REWRITE=1` |
| `pre-push` | A non-fast-forward push to a branch, deleting a remote branch, or moving/deleting an existing remote tag. | `ALLOW_FORCE_PUSH=1` / `ALLOW_REMOTE_DELETE=1` / `ALLOW_TAG_REWRITE=1` |

`reference-transaction` is the load-bearing guard: `--no-verify` cannot skip
it, and it sees the branch pointer move whether the cause was `rebase`,
`reset --hard`, `commit --amend`, `branch -f` or a deletion. `pre-rebase`
exists to fail earlier with a clearer message. `pre-push` covers the case where
history was already rewritten before the guard was installed.

Local work is not blocked: fast-forward commits, merges, amending unpublished
commits, deleting fully merged branches and creating a new tag all pass. An
existing tag is pinned: `reference-transaction` refuses moving or deleting it,
and `pre-push` refuses moving or deleting it on a remote.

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
ALLOW_REF_DELETE=1 git tag -d ...         # allow deleting one local tag
ALLOW_TAG_REWRITE=1 git tag -f ...        # allow moving one local tag
ALLOW_FORCE_PUSH=1 git push --force-with-lease ...
ALLOW_REMOTE_DELETE=1 git push --delete ...
ALLOW_TAG_REWRITE=1 git push --force ... refs/tags/...  # allow moving one remote tag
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
- **`pre-rebase` is conservative when Git could fast-forward.** It refuses when the candidate replay range overlaps published commits, because the hook cannot know whether the replay will rewrite hashes. A same-base `--exec` replay may only fast-forward; `git rebase --no-verify` lets that harmless case through, and `reference-transaction` still judges the actual ref move. A true `--onto` rewrite with `--no-verify` is refused, as the tests pin.
- **A refused rebase can leave a detached HEAD.** When `reference-transaction` rejects the final move, `refs/heads/main` (and every published commit) is unchanged, but Git may leave `HEAD` detached at the replayed commits. Run `git rebase --abort` (or switch back to the untouched branch) before doing anything else; the true-rewrite regression checks that abort restores the original tip on `main`.
- **The ref guard resolves a zero old value from the ref itself.** `git
  update-ref -d` and `git branch -D` pass an all-zero old value to the hook, so
  the deletion check reads the ref directly at the prepared state.
- **Windows has no executable bit.** Git for Windows runs the shebang; on POSIX
  `install` sets the mode and `check` verifies it.
- **Git failures fail closed.** The hooks check the exit status of every Git
  query they rely on. A corrupt repository or a failing `git` makes the guard
  refuse with `FAIL-CLOSED`; it never reads empty output as permission to
  proceed. Expected lookup misses (for example a missing upstream commit or a
  detached HEAD) remain explicit, narrow cases.
- **Tag protection is local and push-side only.** The hooks pin tags in this
  clone and stop this clone from moving/deleting remote tags. The server-side
  ruleset still targets `refs/heads/main`; it does not cover tags. A clone
  without hooks, or a direct server-side tag change, is outside these hooks.
- **Server-side rules are the only protection for other clones.** Enable a
  GitHub ruleset on `main` that blocks force pushes and deletions; the hooks
  protect this working copy, not the remote.
  **Status 2026-12-19: ACTIVE.** The author created ruleset `Protect main history`
  (id 29929384) in the GitHub web UI: target `refs/heads/main`, enforcement
  active, rules `deletion` + `non_fast_forward`, bypass list empty. API readback
  the same day: `GET /rulesets` returns it, `GET /branches/main` says
  `protected:true`, `GET /rules/branches/main` lists deletion and non_fast_forward.
  (Before that a token POST returned 403 Resource not accessible by personal
  access token; the web step was the workaround.)
- **The hooks are not shipped to npm consumers.** `package.json#files` does not
  include `.githooks`; they are development guards for this checkout.

## Tests

```sh
node --test test/git-guards.test.mjs
```

The tests build throwaway repositories under the OS temp directory and assert
refuse/allow for: a replay range overlapping published commits, a harmless
fast-forward replay through `--no-verify`, a true `--onto` rewrite refused even
with `--no-verify` (branch ref unchanged, detached HEAD abort restores it),
rebasing local-only commits, `reset --hard` over a published
commit, deleting a branch with unique commits, deleting a merged branch, an
ordinary commit, each rewrite/delete/force-push escape with its refusal, a force
push with and without its escape, local and remote tag moves/deletes with their
escapes, git-query failures on all three hooks, and the installer round-trip plus
config-lock failure paths. They never touch a real repository.
