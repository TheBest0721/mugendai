# Porting the methodology to another host

Status: trial | License: CC BY 4.0

## 1. Map the concepts

| Generic concept | What to find on the new host |
| --- | --- |
| host home | the directory that holds profiles and state |
| profile | a named composition of bundles and settings |
| bundle | a distributable set of plugin rows and code |
| patch | the user or profile layer that inserts or overrides rows |
| capability | a service, event, tool or slot the host actually provides |
| session | the durable log the host replays |

## 2. Implement three functions

- detect(env): read-only observations. Return host version or unknown, profiles, bundles, dependency specs, state directories and session format.
- plan(env): classify conflicts and produce the evidence object. Do not write.
- verify(env): rerun the probes and compare. Return pass or fail with evidence.

Prefer declarative probes over executable hooks. A probe is data: an id, a path, an assertion. Do not load arbitrary JavaScript from third parties.

## 3. Provide a fixture

Create a toy host with the same shape but no real credentials. Include at least one duplicate bundle, one missing file: dependency, one archive reference and one unknown version. Store the expected conflict ids in expected.json.

## 4. Run conformance

Run methodology/conformance/run.mjs --root <fixture>. It must exit 0 and print a report that validates against the schema. Then copy methodology to a temporary directory with no adapters and run it again; it must still pass.

## 5. Boundaries

- methodology must not import the adapter or the host kernel.
- The adapter maps host details to the generic concepts; it does not redefine the methodology.
- If a host cannot provide a concept, record it as unknown; do not invent a substitute.

## 6. Acceptance checklist

- detect returns observations, not guesses.
- every conflict has detection, evidenceRef, notClaimed and unknowns.
- the report validates against the schema.
- the toy host produces the expected conflict ids.
- deleting adapters does not change the result.
- no absolute path, credential or session body appears in the report.
