# Evidence levels

Status: trial | License: MITNC-1.0 (machine-readable spec; see LICENSES.md)

| Level | Definition | Proves | Does not prove | Cost |
| --- | --- | --- | --- | --- |
| L0 | Declaration only | That a claim was made | Anything about behavior | Minutes |
| L1 | Same-host rerun | Idempotence on this machine and state | A clean environment; other machines | Minutes |
| L2 | Zero-state rebuild | Behavior after clearing the profile, home and dependencies | OS or hardware differences | 1-2 hours first time |
| L3 | Different machine | Environment differences (OS, version, permissions) | An independent operator; L4 | About 1 hour per release |
| L4 | External replication | Real independent use | Nothing beyond the observed use | Ongoing |

Evidence kinds:

- `file-hash` hashes the bytes on disk; a verifier must be able to recompute it with `sha256sum <file>`. Never hash a re-serialised object and call it a file hash.
- `doc`, `test` and `command-output` hash the canonical text of that artifact, not a path.

Rules:

- Label the highest level actually reached, not the intended one.
- A gate that only proves L1 must say so; do not call it L3.
- The package install path is **L2 on one machine**: the tarball is installed into an empty prefix with an empty DSH home and a fresh clone, then doctor/check/probe run there (see `_analysis/isolated/verify-install.mjs` and `test/pack-install.test.mjs`). This proves zero-state installability on this OS, not on another machine.
- Host observation and the toy-host conformance remain **L1**: same host, same state.
- L3 (a different machine) is done: docs/L3-EVIDENCE.md records the runs. L4 (external replication) is not done. Do not claim cross-machine compatibility from L2 results.
- A failure at any level belongs in the evidence, not only in a chat message.
