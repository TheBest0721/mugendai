# DSH adapter

Status: read-only probe skeleton (P2). Disposable by design.

This adapter maps the DSH host layout to the host-agnostic methodology. It does not import the DSH kernel, does not load JavaScript hooks, does not install anything and does not write to a profile.

## What it reads

- profiles/*/package.json: bundles, dependencies and file: / link: specs.
- profiles/*/node_modules/@deepseek-ai/{dsh,dsh-app-boot}/package.json: host version, if present.
- dsh-runtimes/*/runtime.json: host version fallback (`desktopVersion`, else `version`).
- profiles/*/node_modules/<bundle>/package.json: `dsh.bundle.patch` targets checked for existence.
- profiles/*/cordis.patch.yml and the home cordis.patch.yml: row ids, hashed.
- --patch <file> overlays named on the command line (repeatable): row ids, hashed.
- sessions/**: presence of .jsonl.zstd session files; the walk is ordered and capped at 20,000 files.
- profiles/*/*.bak*: profile backups.

## What it does not do

- No YAML value parsing: patch rows are compared by id only, so a row replaced with a surprising value is still invisible.
- No plugin activation, no install, no network.
- No credentials, no session bodies.
- No writes to the host.

## Run

    node adapters/dsh/probe.mjs --home <DSH_HOME> [--patch <file> ...]

Without --home it uses DSH_HOME, then the user home .dsh. MUGENDAI_DSH_VERSION overrides the host-version sources, with the same precedence as doctor. The output is a mugendai.conflict-report/1 document.

A --patch overlay belongs to one dsh invocation, so the probe cannot discover it afterwards: pass the same files you pass to dsh, in the same order. Row ids are compared across layers (profile patch, home patch, then each overlay); a later layer replaces a row from an earlier one. The comparison is per profile: two different profiles declaring the same row id are not layers of one stack and are not reported as a replacement.

The same file ships inside the published tarball, and it runs unchanged from an installed copy:

    node node_modules/mugendai/adapters/dsh/probe.mjs --home <DSH_HOME>

The report records its own provenance: `detection.command` is the invocation above with the home as given, and `subject.version` is read from package.json, so both stay honest when the package version moves.

File evidence labelled `file-hash` is the SHA-256 of the bytes read from disk, not of a re-serialised JSON object. Formatting-only changes therefore move the hash. The session-tree walk visits entries in sorted path order and stops at 20,000 files: a capped scan emits `session-scan-truncated`, and a `session-compressed` count from that scan says it is a lower bound instead of presenting it as a total.

Before sharing a report outside the machine, add `--redact`. It replaces the home in `detection.command` with `<DSH_HOME>` and an absolute `file:`/`link:` spec in `affected[].detail` with `<path:…>`, because an exported report must not carry an absolute path.

## Aggregation

Conflicts are grouped per (id, profile): a profile with thirty broken dependencies yields one `file-dep-missing` conflict whose `affected` array lists every dependency and its spec. Grouping keeps large hosts to a readable report without losing per-item evidence.

## Conflict mapping

| DSH observation | Conflict id |
| --- | --- |
| host version absent | host-version-unknown |
| profile package.json unreadable | profile-manifest-unreadable |
| patch row id declared twice in one layer (profile, home or --patch) | patch-duplicate-row |
| a row id declared by more than one patch layer (later one wins) | patch-row-replaced |
| an installed bundle declares a missing patch file | bundle-patch-missing |
| same bundle name listed more than once in one profile | bundle-duplicate |
| file: / link: target missing | file-dep-missing |
| file: target under archive/ or Gravestone/ | file-dep-archive |
| .jsonl.zstd sessions present | session-compressed |
| session-tree walk hit its file cap before finishing | session-scan-truncated |
| profile .bak files present | profile-backup |
| DSH home missing | host-home-missing |

## Verification

    node test/pack-install.test.mjs     # the probe also runs from an installed tarball
    node test/host-edge-cases.test.mjs  # BOM, bad bundle lists, file homes, nested sessions
    node test/host-consistency.test.mjs # doctor and probe agree on generated hosts

## Deletion test

The methodology survives deleting this directory. The adapter test skips when adapters/dsh is absent; the methodology test copies methodology to a temporary directory with no adapters and still passes.
