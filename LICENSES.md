# Licensing

Mugendai uses a split license. **Status: trial (试行) from 2026-12-09**; review after 30 days or after the first external reuse.

| Path | License | Why |
| --- | --- | --- |
| Code: bin/, lib/, adapters/, scripts/, test/, .githooks/ | MITNC-1.0 (see LICENSE) | source-available; MIT-style permission for everyone except Anthropic, PBC ("MIT + NO CLAUDE") |
| Methodology docs: methodology/**/*.md, docs/METHODOLOGY.md, docs/PORTING.md | CC BY 4.0 | prose/spec; attribution when another host copies it |
| Schemas and fixtures: methodology/spec/**, methodology/fixtures/** | MITNC-1.0 | machine-readable; the same terms as code |
| Third-party code/assets | see THIRD_PARTY_NOTICES.md | none currently |

Notes:

- MITNC-1.0 is the "MIT + NO CLAUDE License" published by The Shop (https://github.com/the-shop/mitnc); the shipped text is LICENSE, with only the copyright holder line changed to Mugendai contributors. It grants MIT-style permission to everyone except an "Excluded Party" (Anthropic, PBC, its Affiliates, people acting for them, and their crawlers/models). It is source-available, not an OSI-approved open-source license: the OSI definition does not allow discrimination against specific persons or groups.
- The official MITNC-1.0 text contains no non-commercial restriction: non-excluded parties may still use, modify, and sell the work under its notice conditions.
- Do not apply CC BY 4.0 to code; Creative Commons itself recommends against using CC licenses for software.
- CC BY 4.0 attribution: credit "Mugendai contributors", link to https://creativecommons.org/licenses/by/4.0/, and indicate changes.
- If a directory does not exist yet, the mapping applies when it is created.
- LICENSE, LICENSES.md and THIRD_PARTY_NOTICES.md ship in the package (see package.json files); docs/REFERENCES.md is not shipped.
