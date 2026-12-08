# Licensing

Mugendai uses a split license. **Status: trial (试行) from 2026-12-09**; review after 30 days or after the first external reuse.

| Path | License | Why |
| --- | --- | --- |
| Code: bin/, lib/, scripts/, test/ | MIT (see LICENSE) | software; OSI-approved and frictionless to reuse |
| Methodology docs: methodology/**/*.md, docs/METHODOLOGY.md, docs/PORTING.md | CC BY 4.0 | prose/spec; attribution when another host copies it |
| Schemas and fixtures: methodology/spec/**, methodology/fixtures/** | MIT | machine-readable; keep reuse friction low |
| Third-party code/assets | see THIRD_PARTY_NOTICES.md | none currently |

Notes:

- Do not apply CC BY 4.0 to code; Creative Commons itself recommends against using CC licenses for software.
- CC BY 4.0 attribution: credit "Mugendai contributors", link to https://creativecommons.org/licenses/by/4.0/, and indicate changes.
- If a directory does not exist yet, the mapping applies when it is created.
- When the package becomes publishable, add LICENSE, LICENSES.md, THIRD_PARTY_NOTICES.md and docs/REFERENCES.md to the package files whitelist.
