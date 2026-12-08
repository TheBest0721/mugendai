# References and prior art

These projects informed Mugendai's design. The list is curated to direct influences, not exhaustive; no source code was copied. Each entry states the license, what was adopted, and what was not.

## 1. ripgrep — MIT OR Unlicense
URL: https://github.com/BurntSushi/ripgrep
Adopted: split a workspace only when a component has independent consumers or publishable artifacts; release checklist for cross-package order.
Not adopted: the 9-crate layout (Mugendai has no external library consumers).

## 2. bat — MIT OR Apache-2.0
URL: https://github.com/sharkdp/bat
Adopted: single package with feature flags; CI that tests the minimum feature set and toolchain.
Not adopted: Rust-specific build machinery.

## 3. fzf — MIT
URL: https://github.com/junegunn/fzf
Adopted: a release gate that checks version consistency across files before tagging.
Not adopted: duplicating the version in six places (Mugendai prefers one source).

## 4. lazygit — MIT
URL: https://github.com/jesseduffield/lazygit
Adopted: retract for mistakenly published versions; a short VISION and an explicit no-PR stance for a solo project.
Not adopted: vendored dependencies and monthly release cadence.

## 5. unocss — MIT
URL: https://github.com/antfu/unocss
Adopted: fixed versioning across a workspace; build graph ordering; dependency catalog.
Not adopted: the monorepo itself (no independent publishable yet).

## 6. p-queue — MIT
URL: https://github.com/sindresorhus/p-queue
Adopted: single package; Node version matrix in CI.
Not adopted: no release workflow (we want a documented one).

## 7. bubbletea — MIT
URL: https://github.com/charmbracelet/bubbletea
Adopted: major-version import path and retract for bad tags.
Not adopted: Go-specific module layout.

## 8. dsh-plugin-tool-management — MIT
URL: https://github.com/ouli-1242/dsh-plugin-tool-management
Adopted: layered configuration, evidence/compatibility matrix, host-adapt contract, daily canary against the declared host range.
Not adopted: the eight-page panel and 23 model tools (out of scope for Mugendai v0.3).

## Specifications
- DSH plugin documentation (installed package): bundle manifest, Config, effects, extension points. Used as the authoritative host contract; no code copied. See the DSH repository for its license.
- Cargo Workspaces, pnpm Workspaces, Changesets, Conventional Commits, Semantic Versioning, GitHub Flow, ADR (Nygard): cited in the research report; no code copied.

For the full research bibliography, see _analysis/Mugendai-形态与定制接口-研究-20261209.md §9.
