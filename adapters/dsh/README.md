# DSH adapter

Status: read-only probe skeleton (P2). Disposable by design.

This adapter maps the DSH host layout to the host-agnostic methodology. It does not import the DSH kernel, does not load JavaScript hooks, does not install anything and does not write to a profile.

## What it reads

- profiles/*/package.json: bundles, dependencies and file: / link: specs.
- profiles/*/node_modules/@deepseek-ai/dsh/package.json: host version, if present.
- sessions/**: presence of .jsonl.zstd session files.
- profiles/*/*.bak*: profile backups.

## What it does not do

- No patch parsing, no plugin activation, no install, no network.
- No credentials, no session bodies.
- No writes to the host.

## Run

    node adapters/dsh/probe.mjs --home <DSH_HOME>

Without --home it uses DSH_HOME, then the user home .dsh. The output is a mugendai.conflict-report/1 document.

The same file ships inside the published tarball, and it runs unchanged from an installed copy:

    node node_modules/mugendai/adapters/dsh/probe.mjs --home <DSH_HOME>

The report records its own provenance: `detection.command` is the invocation above with the home as given, and `subject.version` is read from package.json, so both stay honest when the package version moves.

Before sharing a report outside the machine, add `--redact`. It replaces the home in `detection.command` with `<DSH_HOME>`, because an exported report must not carry an absolute path.

## Aggregation

Conflicts are grouped per (id, profile): a profile with thirty broken dependencies yields one `file-dep-missing` conflict whose `affected` array lists every dependency and its spec. Grouping keeps large hosts to a readable report without losing per-item evidence.

## Conflict mapping

| DSH observation | Conflict id |
| --- | --- |
| host version absent | host-version-unknown |
| profile package.json unreadable | profile-manifest-unreadable |
| patch row id declared twice (profile or home patch) | patch-duplicate-row |
| an installed bundle declares a missing patch file | bundle-patch-missing |
| same bundle name in two profiles | bundle-duplicate |
| file: / link: target missing | file-dep-missing |
| file: target under archive/ or Gravestone/ | file-dep-archive |
| .jsonl.zstd sessions present | session-compressed |
| profile .bak files present | profile-backup |
| DSH home missing | host-home-missing |

## Verification

    node test/pack-install.test.mjs     # the probe also runs from an installed tarball
    node test/host-edge-cases.test.mjs  # BOM, bad bundle lists, file homes, nested sessions
    node test/host-consistency.test.mjs # doctor and probe agree on generated hosts

## Deletion test

The methodology survives deleting this directory. The adapter test skips when adapters/dsh is absent; the methodology test copies methodology to a temporary directory with no adapters and still passes.
