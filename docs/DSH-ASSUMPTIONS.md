# DSH assumptions used by the adapter

Checked against the upstream documentation on 2026-12-10. Each row says what the adapter assumes, where it assumes it, and what the upstream source actually says. When the source does not promise it, the row says so and the probe keeps reporting the observation instead of a guess.

## Sources

- Architecture: https://github.com/deepseek-ai/deepseek-harness/blob/master/docs/architecture.md
- Profile loading and composition: https://github.com/deepseek-ai/deepseek-harness/blob/master/packages/boot/app-boot/README.md
- Plugin manager (bundles, `dsh.profile.bundles`, installs): https://github.com/deepseek-ai/deepseek-harness/blob/master/packages/boot/plugin-manager/README.md
- Session persistence and the on-disk layout: https://github.com/deepseek-ai/deepseek-harness/blob/master/packages/session/session-persistence-jsonl/README.md
- Package manifest fields: https://github.com/deepseek-ai/deepseek-harness/blob/master/packages/util/package-manifest/README.md

## Confirmed assumptions

| Assumption | Where the adapter uses it | Upstream statement |
| --- | --- | --- |
| The harness home holds `profiles/<name>`. | `probe.mjs --home`, `adapters/dsh/lib.mjs` | "A profile lives at `$DSH_HOME/profiles/<name>`" (app-boot README, Profiles). |
| A profile declares its bundles in `package.json` under `dsh.profile.bundles`. | bundle-duplicate probe | "Each declares itself in its own `package.json` under a `dsh` field: `dsh.profile` lists a profile's bundles" (architecture, Profiles and bundles); the plugin manager "changes `package.json`'s ordered `dsh.profile.bundles` list". |
| A profile keeps a `cordis.patch.yml`. | row ids only (`patch-duplicate-row`, `patch-row-replaced`) | "keeps the user's own `cordis.patch.yml`" (architecture); profile layer applies after bundles. |
| Session logs live under the harness home and are zstd-compressed JSONL named `session[.vN].jsonl.zstd`. | session-compressed probe | The JSONL backend documents `<root>/--<normalized-cwd>--/<encoded-id>/session.vN.jsonl.zstd` for released formats v0–v3. Observed on this machine: `session.v4.jsonl.zstd`, so the probe matches by suffix `.jsonl.zstd` instead of a fixed version. |
| Bundles and out-of-tree plugins are installed as profile dependencies. | file-dep-missing / file-dep-archive | The plugin manager installs and removes external bundles for the current profile and manages bundle dependencies with pnpm; `file:` / `link:` are pnpm specifiers. The exact resolution rule is npm/pnpm semantics, not a DSH promise. |

## Not promised upstream

| Assumption | How the adapter handles it |
| --- | --- |
| The home is `~/.dsh` when `DSH_HOME` is unset. | `DSH_HOME` is the documented name; the `~/.dsh` default is observed locally, not quoted from a doc. The probe prints the resolved home so the reader can see which one it used. |
| The host version is readable from `profiles/*/node_modules/@deepseek-ai/{dsh,dsh-app-boot}/package.json`, or from `$DSH_HOME/dsh-runtimes/*/runtime.json` (`desktopVersion`, else `version`). | Not documented as a storage location (both are observed local layouts). The probe reports `host-version-unknown` instead of guessing, and honours `MUGENDAI_DSH_VERSION`; doctor records the source per profile. |
| Profile backups are named `*.bak*`. | Only observed on this machine. The probe reports their presence as `info`, never as a blocker. |
| `file:../..` specs that point into `archive/` or `Gravestone/` are stale. | Heuristic. The conflict says "points into an archive directory" and lists the spec; it does not claim the archive is unused. |

## Known gaps

1. **Patch rows are counted, not interpreted.** The probe reads `profiles/<name>/cordis.patch.yml`, hashes it, extracts row ids and reports `patch-duplicate-row` when one id is declared twice (the later row silently wins). It does not apply or diff the patch, so a row replaced with a surprising value is still invisible; the conflict class has an implementation only for the duplicate case.
2. **Bundle manifests are read only where the bundle is installed.** For each bundle in a profile, the probe resolves `node_modules/<name>/package.json` and checks that every `dsh.bundle.patch` target exists (`bundle-patch-missing`). Bundles the installation provides — `dsh-base`, `dsh-web-app` on the live profiles — are absent from profile `node_modules` and are deliberately skipped; resolving them against the profile would report a false positive on every host.
3. **Patch rows are compared by id within one profile's layer stack; their values are not interpreted.** The architecture applies the profile's bundles, its `cordis.patch.yml`, the home patch, then `--patch` overlays, and a patch row replaces the earlier row with the same id in that one profile's stack. Rows declared by two different profiles are never compared: two profiles are independent compositions, not layers of one stack. The probe reads the profile patch, the home patch and every `--patch` file named on its command line, hashes each, reports duplicate ids inside one layer and ids that a later layer replaces within that profile's stack. An invocation overlay exists only for that invocation, so it is analysed only when passed; values are never parsed, so a row replaced with a surprising value is still invisible.
4. **Session format versions are matched by suffix, and the walk has a cap.** Matching by suffix is deliberate, because the upstream list of released formats grows (v4 is already in use here) and a fixed version list would silently stop counting. Both doctor and the adapter stop walking the session tree at 20,000 files; doctor sets `sessions.truncated: true`, while the adapter emits `session-scan-truncated` and words any compressed count from that scan as a lower bound. The adapter sorts entries by path so the capped sample is deterministic. The bound is a local resource policy, not an upstream DSH contract.

## Correction history

- 2026-12-10: profile evidence was labelled `file-hash` but hashed a re-serialised JSON object. It now hashes the bytes on disk, and `test/adapter-dsh.test.mjs` pins that a whitespace-only change moves the hash.
- 2026-12-11: the adapter gained `--patch <file>` overlays and the `patch-row-replaced` conflict, closing the half of gap 3 that was observable; values are still not parsed, and the gap text says so.
- 2026-12-19: fixed a cross-profile false positive (0.7.2 review M2). The probe used to compare row ids across every profile as one stack; it now builds one stack per profile (profile patch -> home patch -> overlays) and never compares two profiles' rows with each other.
- 2026-12-22: the toy-host conformance implementation now hashes raw file bytes rather than `JSON.stringify(parsedJson)`; formatting-only edits are visible to `file-hash`. Plan ids disambiguate same-basename owner labels. The adapter session walk is ordered and capped at 20,000 files with an explicit truncated observation; doctor's cap is covered by a low-threshold regression.
