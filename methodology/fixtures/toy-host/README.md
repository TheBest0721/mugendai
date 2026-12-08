# Toy host

A host-agnostic fixture. No DSH paths, no credentials, no real state.

- host.json declares no version, so the conformance must report host-version-unknown.
- profiles/alpha declares a missing file: dependency and a dependency into archive/.
- profiles/alpha lists the bundle "core" twice, so the conformance must report bundle-duplicate. The same bundle name in different profiles is normal.
- expected.json is the expected conflict id set.

Run: node methodology/conformance/run.mjs --root methodology/fixtures/toy-host
