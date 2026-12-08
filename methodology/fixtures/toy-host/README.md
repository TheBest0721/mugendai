# Toy host

A host-agnostic fixture. No DSH paths, no credentials, no real state.

- host.json declares no version, so the conformance must report host-version-unknown.
- profiles/alpha declares a missing file: dependency and a dependency into archive/.
- profiles/alpha and profiles/beta both list the bundle "core", so the conformance must report bundle-duplicate.
- expected.json is the expected conflict id set.

Run: node methodology/conformance/run.mjs --root methodology/fixtures/toy-host
