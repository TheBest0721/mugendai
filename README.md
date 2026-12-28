# Mugendai

> **Disclaimer.** Mugendai is an independent source-available project. It is not
> affiliated with, endorsed by, or sponsored by Bushiroad Inc., KADOKAWA, or
> the BanG Dream! franchise. Related names are trademarks of their owners;
> references are nominative and for inspiration only.

> **License — source-available, not OSI-approved.** Code and schemas/fixtures use
> MITNC-1.0 (the "MIT + NO CLAUDE License": MIT-style terms except Anthropic, PBC);
> methodology docs use CC BY 4.0. See [LICENSES.md](LICENSES.md). This is an early
> v0 project: read「v0 的边界」below before adopting it.

Mugendai（無限大）是一个可组合的开发流程内核。主线是**环境探针**：它回答一个问题——
「这台机器上的 DSH 能不能装、装了会不会坏」。另有一层可选的、宿主无关的 methodology
（冲突报告 schema、plan/verify 与一个有边界的 apply 试点）；它不接入默认 CLI，只在显式
`--root` 时手动运行，见下文 Methodology。

## 为什么先做探针

不同人的 DSH 装法差别很大：有的只装核心，有的装了几十个插件；有的用 npm 版，
有的用 file: 指向旧目录的 tarball；有的沙箱可用，有的直接失败。先探再装，比装完再猜便宜。

## 快速开始

以下命令从源码 checkout 运行；从发布 tarball 解压后，把 `bin/mugendai.mjs` 换成 `package/bin/mugendai.mjs`（见下文「免 npm 的 tarball 路径」）。

```bash
node bin/mugendai.mjs version                    # 版本（0.8.9）
node bin/mugendai.mjs check                      # 清单/锁自检：OK — 26 file(s), 0 issue(s)
node bin/mugendai.mjs check --json               # { ok, manifest, files[], hashes, issues[], lockEnforced }
node bin/mugendai.mjs doctor                    # 人读摘要
node bin/mugendai.mjs doctor --json             # 机器读
node bin/mugendai.mjs doctor --json --redact    # 脱敏，可外发
node bin/mugendai.mjs feedback --export         # 反馈样本（不含路径/用户名/内容）
node bin/mugendai.mjs l4 --json                 # 外部验证报告（脱敏，可直接回传）
node bin/mugendai.mjs verify-artifact --file mugendai-0.8.9.tgz --expect <完整 64 位 sha256，见 L4-PROTOCOL>   # 发布件核对
```

`check --json` 的字段：`ok`（布尔）、`files`（已校验的文件路径）、`issues`（空数组即无阻断项）、`lockEnforced`（锁是否生效）。`verify-artifact --expect` 必须是完整 64 位 hex sha256；格式不对或缺少参数退出 64。

退出码：doctor 0 通过 / 2 有告警 / 1 有阻断项；check 0 通过 / 1 有阻断项；l4 0 通过 / 3 工具通过但主机有 P0 / 1 有失败步骤；verify-artifact 0 匹配 / 1 不匹配 / 70 文件读不了 / 64 摘要格式不对或用法错误；清单读不了 70。

## 安装与自检

发布用的 tarball 是自包含的：`npm pack` 出的 tgz 装进空目录后能独立跑 `doctor`、`check` 和适配层 `probe`。这条由 `test/pack-install.test.mjs` 守护。

从 GitHub Release 下载 `mugendai-0.8.9.tgz` 后，**先用操作系统的哈希工具核对，再安装或解压**；完整 64 位 SHA-256、四条通道与签名口径见 [docs/L4-PROTOCOL.md](https://github.com/TheBest0721/mugendai/blob/main/docs/L4-PROTOCOL.md)：

```powershell
Get-FileHash -Algorithm SHA256 .\mugendai-0.8.9.tgz   # 与 L4-PROTOCOL 里的完整摘要比对
```

```sh
sha256sum mugendai-0.8.9.tgz        # Linux
shasum -a 256 mugendai-0.8.9.tgz    # macOS（自带的是 shasum）
```

安装到用户目录（不需要管理员）：

```bash
npm install --prefix <tmp>/mgd ./mugendai-0.8.9.tgz
node <tmp>/mgd/node_modules/mugendai/bin/mugendai.mjs check --json   # 退出 0，issues 为空
```

更轻的路径不需要 npm：只要 Node 22+ 和 `tar`，把已核对过的 tgz 解压后直接运行（`package/` 就是包）：

```bash
tar -xzf mugendai-0.8.9.tgz
node package/bin/mugendai.mjs verify-artifact --file mugendai-0.8.9.tgz --expect <完整 64 位 sha256，见 L4-PROTOCOL>
node package/bin/mugendai.mjs check --json
node package/bin/mugendai.mjs l4 --json
```

它不安装依赖、不改 PATH、不写 DSH profile；完整的新机步骤与核对 SHA 见 [docs/NEW-MACHINE-VALIDATION.md](https://github.com/TheBest0721/mugendai/blob/main/docs/NEW-MACHINE-VALIDATION.md)。

从源码 checkout 构建同样的 tarball：

```bash
npm pack
```

发布 tarball 还带三类维护脚本（`scripts/git-guards.mjs`、`scripts/run-tests.mjs`、`scripts/version-check.mjs`）与 `methodology/fixtures/toy-host/` 夹具（含一个 `archive/old.tgz`）。它们由 `mugendai.lock.json` 锁哈希、由 `check` 校验，所以随包发布以保持可复现与完整性：`git-guards` 只有显式 `install` 才改当前 clone 的 `.git/config`（`core.hooksPath`），且发布包里没有 `.githooks/`，只在源码 checkout 有用；`run-tests` 在缺 `test/` 的已安装包里直接报错退出；`version-check` 校验 package/manifest/lock 三处版本一致。默认的 `doctor` / `check` / `l4` / probe 不调用这些脚本，toy-host 夹具也不会被 `check` 运行。

## 验证

`.github/workflows/ci.yml` 在 Ubuntu 与 Windows 上各跑 Node 22 和 24：语法检查、版本一致性、`check`、全部测试，以及 tarball 装进空目录后的安装链，全部跑在同一个提交上。第二台机器（GitHub runner）的证据与边界见 [docs/L3-EVIDENCE.md](https://github.com/TheBest0721/mugendai/blob/main/docs/L3-EVIDENCE.md)。

L4（外部用户真实使用）尚未完成。包内自带一条命令的报告器，外部用户装好之后运行（免 npm 的 tarball 路径没有全局 `mugendai` 命令，用 `node package/bin/mugendai.mjs`）：

```bash
node package/bin/mugendai.mjs l4 --json   # 免 npm（GitHub Release tarball 解压后）
mugendai l4 --json                        # 已全局安装时
```

四步分别是安装包自检、空 DSH home、本机环境、适配层 probe。判定口径、四条安装通道与回传格式见 [docs/L4-PROTOCOL.md](https://github.com/TheBest0721/mugendai/blob/main/docs/L4-PROTOCOL.md)。

`l4 --json` 的 `summary` 带 `warnings` 与 `conflicts` 计数（该步无法给出时为 `null`，不是 0）。人读的 PASS 会同时打印这两个计数；PASS 只表示没有步骤 fail，不代表主机无告警/冲突。

新机（另一台干净机器）上要验证什么、怎么跑、什么算通过、结果记在哪里，统一见 [docs/NEW-MACHINE-VALIDATION.md](https://github.com/TheBest0721/mugendai/blob/main/docs/NEW-MACHINE-VALIDATION.md)。

## 它读什么、不读什么

默认命令不改 DSH 配置：不写 profile、不装插件、不发网络请求。它读 ~/.dsh（profiles / sessions / skills / storages；版本探测还读 dsh-runtimes/*/runtime.json，适配层 probe 另读 cordis.patch.yml 与已安装 bundle 的 package.json）与自身状态目录；不读 .credentials.yaml、任何 key、任何会话正文。

会写磁盘的地方（都可复跑、可删）：

- `doctor` / `l4` 的运行探测：在系统临时目录建一个探针目录（用完即删）；在 `~/.mugendai/.probe` 写一下再删掉，留下 `~/.mugendai` 目录。
- 显式子命令：`evidence` 追加 `~/.mugendai/evidence/evidence.jsonl`；`doctor --log` 追加 `~/.mugendai/logs/doctor.jsonl`；`check --update-lock` 重写清单旁的 `mugendai.lock.json`。
- 唯一会改 DSH 配置的 opt-in 写入口是 methodology 的 `apply` 试点（见下）：它只写显式 `--root` 指定的 host root，要求 `--confirm`，且只处理白名单里的 patch 重复行。

环境变量：`DSH_HOME`（DSH home，默认 `~/.dsh`）、`MUGENDAI_DSH_VERSION`（覆盖宿主版本）、`MUGENDAI_FINGERPRINT_SALT`（给指纹加盐，默认空）。

## v0 的边界

- 没有插件形态，没有网络上报，也没有自动修复；
- 默认只做探测与导出；apply 试点是显式、白名单、可回滚的 opt-in 写路径，只面向显式 root 的 patch 重复行；
- 反馈是**手动导出**的 JSON，脱敏后由你决定发给谁。

## 命名

产品名 Mugendai，代码标识 mugendai，口头简称 mgd（不进标识）。

## License

Code and schemas/fixtures: MITNC-1.0 (the "MIT + NO CLAUDE License" — MIT-style terms for everyone except Anthropic, PBC; source-available, not an OSI-approved open-source license). Methodology docs: CC BY 4.0. See [LICENSES.md](LICENSES.md) for the path mapping and THIRD_PARTY_NOTICES.md for third-party code (none currently).

## Methodology

The host-agnostic method, conflict schema, toy-host fixture and conformance runner live in methodology/. Start with methodology/METHODOLOGY.md; porting notes are in methodology/PORTING.md. The methodology does not import the kernel or any adapter.

Implementation status: the reference implementation performs detection, report validation, a dry-run `plan`, a read-only `verify`, and a bounded `apply` pilot for config-only `patch-duplicate-row` actions (methodology/PORTING.md §2.2–2.4). Other conflict classes remain plan-only.

### Safe apply pilot (0.8.0)

`apply` is no longer specification-only. The pilot is still dry-run by default and writes only with `--confirm`. It accepts only `config-only` actions for `patch-duplicate-row` on a profile or home patch; home-level actions also need `--allow-host-scope`. Before writing it re-detects and checks `beforeSha256`, refuses symlinks/path escapes, keeps an exact `.mugendai.bak` plus a journal, writes atomically, runs `verify`, and rolls back automatically when verification fails. The full whitelist, journal shape and rollback rules are in methodology/PORTING.md §2.4.

```bash
node methodology/conformance/run.mjs --root <toy-host-root> --plan > plan.json
node methodology/conformance/apply.mjs --root <toy-host-root> --plan plan.json             # dry-run
node methodology/conformance/apply.mjs --root <toy-host-root> --plan plan.json --confirm
node methodology/conformance/apply.mjs rollback --root <toy-host-root> --journal-id <id> --confirm
node methodology/conformance/apply.mjs journals --root <toy-host-root>                # read-only journal state
node methodology/conformance/apply.mjs archive --root <toy-host-root> --journal-id <id> --confirm   # retire a rolled-back journal
```

The runner needs the conformance fixture's `expected.json`; this is a methodology pilot, not a DSH-specific plan/apply CLI. Real `~/.dsh` was not written in this round.

0.8.1 hardening (post-release adversarial review): backup/journal creation is exclusive and doubles as the lock between concurrent appliers — the loser fails with `backup-exists` or `journal-exists` and removes only the artifacts it created itself, so the winner keeps its rollback-capable state. A leading BOM no longer hides the first top-level patch row (it is still preserved on write). `file-hash` evidence now hashes raw bytes even for non-UTF-8 files (profile/home patches and `--patch` overlays). Malformed manifests and reports become validation errors instead of exceptions.

0.8.2 hardening (second review): quoted patch ids are read whole — `"dup one"` and `dup` are different rows (previously ids were truncated at whitespace and apply could delete the wrong row); `patch-duplicate-row` conflicts carry their layer `target`, so a profile literally named `home` is planned against its own patch; `apply.mjs journals --root <root>` is a read-only journal listing with state, needsAttention and the rollback command.

0.8.3 hardening (third review): `verify` now fails if the after report still lists the `patch-duplicate-row` a plan addressed (a changed hash is not a verified fix). Backup, journal and the renamed target are fsynced where the platform allows (directory fsync is best-effort; Windows has none). `apply.mjs archive --root <root> --journal-id <id> --confirm` retires a rolled-back journal plus backup into `.mugendai/archive/`, so the same plan can be applied again; a verified journal or a target that moved after rollback is refused.

## DSH adapter

adapters/dsh is an optional read-only probe. It reads profiles, bundles, file: dependencies, patch row ids, sessions and profile backups; it does not install, write a profile or load JavaScript hooks. Run node adapters/dsh/probe.mjs --home <DSH_HOME> [--patch <file>] (add --redact before sharing the report). The adapter is disposable: deleting it must not change the methodology conformance result.
