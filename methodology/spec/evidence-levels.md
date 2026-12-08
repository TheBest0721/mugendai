# Evidence levels

Status: trial | License: MIT (machine-readable spec; see LICENSES.md)

| Level | Definition | Proves | Does not prove | Cost |
| --- | --- | --- | --- | --- |
| L0 | Declaration only | That a claim was made | Anything about behavior | Minutes |
| L1 | Same-host rerun | Idempotence on this machine and state | A clean environment; other machines | Minutes |
| L2 | Zero-state rebuild | Behavior after clearing the profile, home and dependencies | OS or hardware differences | 1-2 hours first time |
| L3 | Different machine | Environment differences (OS, version, permissions) | An independent operator; L4 | About 1 hour per release |
| L4 | External replication | Real independent use | Nothing beyond the observed use | Ongoing |

Rules:

- Label the highest level actually reached, not the intended one.
- A gate that only proves L1 must say so; do not call it L3.
- Current Mugendai P0 is L1: same-host, same state. The toy-host conformance is also L1.
- L2 and L3 are not done. Do not claim installability or compatibility from L1 results.
- A failure at any level belongs in the evidence, not only in a chat message.
