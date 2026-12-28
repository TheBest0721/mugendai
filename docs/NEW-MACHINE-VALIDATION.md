# Mugendai 新机验证手册

> 更新：2026-12-29（Asia/Shanghai）
> 基线：公开 v0.8.9（2026-12-29 发布）；2026-12-23 的新机实测记录是 v0.7.3。
> 适用：一台新装机器上的干净 DSH 环境（按 DSH 0.3.0-rc.4 + deep-ptc 2.9.9 写；历史会话 0 或 2 都可以，0 不是门槛）。
> 2026-12-23 实测：非管理员新机按本手册跑出 l4 exit 0、summary.status=pass、hostP0=0（记 L3，不是 L4）；证据在 [docs/L3-EVIDENCE.md](L3-EVIDENCE.md) 的「New machine — 2026-12-23 (v0.7.3)」。
>
> 本文是新机验证的唯一操作清单：做什么、每一步看什么、什么算通过、结果记在哪里。聊天记录里的零散说法，或其它文档里的旧版本命令，不应覆盖这里的基线；版本变了先改第 3 节。

## 五分钟 quickstart

第一次用的人先做这四步；详细步骤、判读与证据口径在 §5。

1. 下载 `mugendai-0.8.9.tgz`（62,446 B），**先用系统哈希工具**核对 §3 的完整 SHA-256：Windows `Get-FileHash -Algorithm SHA256 .\mugendai-0.8.9.tgz`；Linux 把 §3 的 64 位摘要写进 `printf "%s  mugendai-0.8.9.tgz\n" <摘要> | sha256sum -c -`；macOS 把 `sha256sum` 换成 `shasum -a 256 -c -`。不匹配就停。
2. 解压（不需要 npm）：`tar -xzf mugendai-0.8.9.tgz`，再跑 `node package/bin/mugendai.mjs version` → `0.8.9`，`node package/bin/mugendai.mjs check` → `OK — 26 file(s), 0 issue(s)`。
3. 跑 `node package/bin/mugendai.mjs l4 --json`，保存输出（已脱敏）。退出码 0 = 工具和宿主都通过（`summary.status` 为 `pass`）；3 = 工具通过但宿主有 P0；1 = 有步骤失败。读数看 `summary` 与 `steps[]`。
4. 要回传就按 [L4 issue 模板](https://github.com/TheBest0721/mugendai/issues/new?template=l4-report.yml) 贴 `l4 --json` 的输出与你的 OS / Node / DSH 版本。作者自己跑记 L3，不是 L4（§4）。

只要 Node 22+ 与 `tar`。npm `--prefix` 的路径见 §5.1；只读范围与写盘见 §5 与 §6。

## 1. 先看结论

- **0 对话不是故障**。新机、新 DSH home 本来就没有历史会话；不需要为它删插件（deep-ptc 也不必删）。0 会话只说明这台机器是干净宿主，不是 Mugendai 的缺陷，也不提升证据等级。
- **现在要做的是补新机证据**：用公开安装包在干净 DSH 上走一次 `verify-artifact` → 安装 → `l4 --json`，并记录新宿主上的 `doctor` / adapter-probe 观察。
- **作者自己在新机上跑，仍然是 L3**。L4 必须是“不是作者、也不共享作者 checkout 的独立用户”在自己机器上的真实使用；[docs/L4-EVIDENCE.md](L4-EVIDENCE.md) 还是空表，L4 仍未完成。
- 公开可下载的最新版是 **v0.8.9**（2026-12-29 发布）。2026-12-23 的新机实测是在 v0.7.3 上完成的，保留为 v0.7.3 的 L3 证据；要声称 v0.8.9 的新机结果，须用 v0.8.9 的 Release 资产重新跑一次并记新行。

## 2. 验证目标

一次合格的新机验证回答三件事：

1. **发布物在新机装得上、自检得过**：同一份公开 tarball，经过字节核对，在用户自己的前缀里能安装；`version` / `check` 正常；`l4` 的 `package-integrity` 与 `empty-host` 都 pass。
2. **Mugendai 对这台新宿主的观察是对的**：DSH 0.3.0-rc.4、deep-ptc 2.9.9 的新机 profile（0 或非 0 个会话）下，`doctor` 和 adapter probe 不崩、不误报 P0；warning / conflict 能逐项解释。
3. **证据可以追溯**：记录 OS / Node、Mugendai 版本、渠道、SHA-256、`l4` 四项 verdict、退出码，以及 warning / conflict id。不是只留一句“跑通了”。

这不是重做整个项目验收：不要求在新机重跑全量 `npm test`（测试数随 main 变化，以 CI 结果为准），也不是 L4 外部复现。范围与不做的事见第 6 节。

## 3. 当前基线（2026-12-29 快照）

| 项目 | 当前值 | 备注 |
|---|---|---|
| 公开最新 Release | v0.8.9（tag `v0.8.9`） | https://github.com/TheBest0721/mugendai/releases/tag/v0.8.9 |
| 公开资产 | `mugendai-0.8.9.tgz`，62,446 B，SHA-256 `4f043fc9aa086e46f7fb88672b9cf5a9ea825d42e350a38a11f07d10517d6754` | 下载后以 `verify-artifact` 复核 |
| 前一公开版本 | v0.8.8（tag `v0.8.8`，commit `5010f02`） | 上一轮已发布 |
| 前一公开资产 | `mugendai-0.8.8.tgz`，61,731 B，SHA-256 `b58a8765dc84e1d5be4ca674548d0a1a58291251df0a8258d17869b1dc5112f1` | 上一轮已发布，仅作对照 |
| 新机实测版本 | v0.7.3（tag `v0.7.3`，commit `512606c`） | 2026-12-23 的新机 L3 实测就是这一版 |
| 新机 DSH | 0.3.0-rc.4 | rc.4 发布说明：仅 Bash 工具参数兼容性优化 |
| 新机 deep-ptc-mode | 2.9.9 | 2.9.9 的 `engines.dsh` 是 `>=0.3.0-rc.1`，覆盖 rc.4 |
| L4 证据 | 无 | `docs/L4-EVIDENCE.md` 是空表 |
| L3 现状 | CI 四 job 的 L3 已有；非管理员第二台机有 v0.7.3 一行（2026-12-23） | 不能把旧行当新版本证据 |

若执行时 Release 页面显示的资产名或 digest 与上面不同，以页面的正式资产为准，并先更新这张表；不要用过期 SHA。

## 4. 证据等级：先定“这台新机算哪一级”

| 等级 | 定义（见 [evidence-levels.md](../methodology/spec/evidence-levels.md)） | 在这台新机上的含义 |
|---|---|---|
| L1 | 同机重跑 | 同一台机器、同一状态的重复，不证明别的机器 |
| L2 | 零状态重建 | 在同一台机器清 home / profile 后重来 |
| L3 | 另一台机器 | 不同机器 / 权限 / 版本；**作者本人或同作者操作的新机 → L3** |
| L4 | 外部复现：真实独立使用 | 不是作者、不共享 checkout 的独立用户自己安装并使用 → L4 |

判定规则：

- “新机”满足 different machine 的条件，所以作者跑记 **L3**，不是 L4。L4-PROTOCOL 明写：同一作者在第二台机器上仍是 L3。
- “0 会话”只是 clean-host 的现场条件，不会把 L3 变成 L4。
- `docs/L4-EVIDENCE.md` 没有 L4 行：作者代跑的新机证据应加到 `docs/L3-EVIDENCE.md`，并在 Notes 写清 DSH / deep-ptc / 0 会话。
- 若新机交给独立用户操作，他应使用 L4 issue 模板回传 `mugendai l4 --json`（免 npm 通道用 `node package/bin/mugendai.mjs l4 --json`）、本来想做什么、哪里意外；维护者在 L4-EVIDENCE 加一行并链接 issue。一个人、一台机器、一个版本 = 一行；一行也只是该版本在该平台的 L4，不是“跨平台支持”。

## 5. 新机验证流程（按顺序执行）

### 5.0 开始前

工具要求：Node >= 22；npm 随 Node 提供；能访问 GitHub 下载 Release asset。Windows 示例按 PowerShell 7（`pwsh`）写，macOS / Linux 用等价 shell；若只有 Windows PowerShell 5.1，见 5.1 的实测兼容注意。

先记下（第 5.6 节模板也会用到）：

- OS、架构、CPU 数、`node -v`。
- DSH 版本 `0.3.0-rc.4`、deep-ptc-mode `2.9.9`。
- profile 数、session 文件数（照实记；0 是常见值，但不是门槛）。
- 执行者是否管理员。**非管理员不需要提权**：用用户目录 prefix 安装即可（下节命令）。
- DSH home：默认 `~/.dsh`；若设置了 `DSH_HOME`，记下实际路径。Windows 里是 `$env:DSH_HOME`。
- 若 `node` / `npm` 不在 PATH：用 DSH 自带 `node.exe` 的完整路径；若它旁边没有 npm，可把官方 npm tarball 解压到临时目录，用 `node <npm 目录>\npm-cli.js install ...`。不要提权，也不要改 PATH。

边界：本手册的 `doctor` / `check` / `l4` / `probe` 命令只读 DSH home（profiles / sessions / skills / storages）；只写 `~/.mugendai` 和临时目录，不联网、不写 profile、不装插件，也不调用 opt-in 的 `apply` 试点。不要为了验证去动 DSH 配置或删插件。

### 5.1 取公开物、核对字节、安装（Windows / PowerShell 7）

```powershell
$version = '0.8.9'
$tarball = Join-Path $env:TEMP "mugendai-$version.tgz"
Invoke-WebRequest -Uri "https://github.com/TheBest0721/mugendai/releases/download/v$version/mugendai-$version.tgz" -OutFile $tarball
if ((Get-FileHash -Algorithm SHA256 $tarball).Hash.ToLower() -ne '4f043fc9aa086e46f7fb88672b9cf5a9ea825d42e350a38a11f07d10517d6754') { throw 'SHA-256 mismatch — stop' }

$prefix = Join-Path $env:LOCALAPPDATA 'mgd-0.8.9'
New-Item -ItemType Directory -Force -Path $prefix | Out-Null
npm install --prefix $prefix $tarball

$mgd = Join-Path $prefix 'node_modules/mugendai/bin/mugendai.mjs'
node $mgd version
node $mgd verify-artifact --file $tarball --expect 4f043fc9aa086e46f7fb88672b9cf5a9ea825d42e350a38a11f07d10517d6754
node $mgd check
```

> 2026-12-23 新机实测注意：该机只有 Windows PowerShell 5.1，且 Node/npm 不在 PATH。用 `>` 重定向写 JSON 在 5.1 会得到 UTF-16；请用 `| Out-File -Encoding utf8`，或用 Node 的 `spawnSync` 执行等价命令并以 UTF-8 写文件。Node 用 DSH 自带路径，npm 用临时解压的官方包；不要提权或改 PATH。

macOS / Linux：

```sh
set -e
curl -LO https://github.com/TheBest0721/mugendai/releases/download/v0.8.9/mugendai-0.8.9.tgz
if command -v sha256sum >/dev/null 2>&1; then
  echo "4f043fc9aa086e46f7fb88672b9cf5a9ea825d42e350a38a11f07d10517d6754  mugendai-0.8.9.tgz" | sha256sum -c -
else
  echo "4f043fc9aa086e46f7fb88672b9cf5a9ea825d42e350a38a11f07d10517d6754  mugendai-0.8.9.tgz" | shasum -a 256 -c -
fi
npm install --prefix "$HOME/.local/mgd-0.8.9" ./mugendai-0.8.9.tgz
MGD="$HOME/.local/mgd-0.8.9/node_modules/mugendai/bin/mugendai.mjs"
node "$MGD" version
node "$MGD" verify-artifact --file ./mugendai-0.8.9.tgz --expect 4f043fc9aa086e46f7fb88672b9cf5a9ea825d42e350a38a11f07d10517d6754
node "$MGD" check
```

看结果：

- `version` → `0.8.9`。
- `verify-artifact` → `OK — sha256 4f043fc9aa086e46f7fb88672b9cf5a9ea825d42e350a38a11f07d10517d6754`，退出码 0。不匹配退出 1；文件读不了退出 70；摘要不是 64 位 hex 退出 64；都要停下来记失败，不要继续。
- `check` → `OK — 26 file(s), 0 issue(s)`，退出码 0。
- 为什么还要 `verify-artifact`：包内锁只证明包内部自洽；**外部 SHA-256** 才证明拿到的是发布的那一份字节。
- 安装用用户前缀，不改 PATH、不要求管理员；非管理员账号正好走这条 L3 变体路线。

### 5.1b 免 npm 的极简路径（Node + tar）

只有 Node 22+ 与 `tar` 也能验证：不需要 npm、不改 PATH、不需要管理员。

```powershell
$version = '0.8.9'
$tarball = Join-Path $env:TEMP "mugendai-$version.tgz"
Invoke-WebRequest -Uri "https://github.com/TheBest0721/mugendai/releases/download/v$version/mugendai-$version.tgz" -OutFile $tarball
if ((Get-FileHash -Algorithm SHA256 $tarball).Hash.ToLower() -ne '4f043fc9aa086e46f7fb88672b9cf5a9ea825d42e350a38a11f07d10517d6754') { throw 'SHA-256 mismatch — stop' }

$dir = Join-Path $env:TEMP "mgd-$version"
New-Item -ItemType Directory -Force -Path $dir | Out-Null
tar -xzf $tarball -C $dir

$mgd = Join-Path $dir 'package/bin/mugendai.mjs'
node $mgd version
node $mgd verify-artifact --file $tarball --expect 4f043fc9aa086e46f7fb88672b9cf5a9ea825d42e350a38a11f07d10517d6754
node $mgd check --json
node $mgd l4 --json
```

macOS / Linux 等价：

```sh
set -e
curl -LO https://github.com/TheBest0721/mugendai/releases/download/v0.8.9/mugendai-0.8.9.tgz
if command -v sha256sum >/dev/null 2>&1; then
  echo "4f043fc9aa086e46f7fb88672b9cf5a9ea825d42e350a38a11f07d10517d6754  mugendai-0.8.9.tgz" | sha256sum -c -
else
  echo "4f043fc9aa086e46f7fb88672b9cf5a9ea825d42e350a38a11f07d10517d6754  mugendai-0.8.9.tgz" | shasum -a 256 -c -
fi
mkdir -p /tmp/mgd-0.8.9 && tar -xzf mugendai-0.8.9.tgz -C /tmp/mgd-0.8.9
MGD=/tmp/mgd-0.8.9/package/bin/mugendai.mjs
node "$MGD" version
node "$MGD" verify-artifact --file ./mugendai-0.8.9.tgz --expect 4f043fc9aa086e46f7fb88672b9cf5a9ea825d42e350a38a11f07d10517d6754
node "$MGD" check --json
node "$MGD" l4 --json
```

要点：npm tarball 的顶层目录是 `package/`；这条路径没有 `npm install`，所以不需要 npm，也不写 prefix。`verify-artifact` 仍要先核对公开 SHA；若 `tar` 不可用或解压失败，停下来记失败。Mugendai 运行时依赖为 0，不需要 `node_modules`。

`test/pack-install.test.mjs` 守护这条路径：对 `npm pack` 的 tgz 做 tar 解包后，直接跑 `version`、`verify-artifact`、`check` 与隔离 `l4`。


### 5.2 在新宿主上跑 doctor 和 l4

```powershell
node $mgd doctor --json > .\mgd-doctor.json
$doctorExit = $LASTEXITCODE
node $mgd l4 --json > .\mgd-l4.json
$l4Exit = $LASTEXITCODE
Write-Output "doctor exit=$doctorExit; l4 exit=$l4Exit"
```

- `doctor --json` 是未脱敏的：含绝对路径和指纹。**只在本机保存**；给外部看用 `doctor --json --redact` 或 `l4 --json`。
- `l4 --json` 已脱敏，是回传的正式报告。写文件时，Windows PowerShell 5.1 请改用 `| Out-File -Encoding utf8 .\mgd-l4.json`（旧版重定向会写 UTF-16）。
- 没有 DSH_HOME 环境变量时默认 `~/.dsh`；DSH 数据在别处的话，先在终端设 `DSH_HOME`。

### 5.3 判读：四项 step 与退出码

`l4 --json` 的关键字段：`schema` 应为 `mugendai.l4-report/1`；`kit.version`；`host`；`steps[]`；`summary`；`summary.status`。`steps[]` 的顺序固定为四步：

| step id | 通常 verdict | 通过判据 | 在新机的预期 |
|---|---|---|---|
| `package-integrity` | pass | 安装包 `check` 没有阻断项 | `0 issue(s) over 26 file(s)` |
| `empty-host` | pass | 新造的空 home 上 doctor 0 个 P0，且 exit 0 或 2 | exit 2（有 warning）是正常的，exit 0 也可以 |
| `real-host` | observe | 只观察、从不判失败 | 取你真实 DSH home 的 doctor exit / P0 / warning |
| `adapter-probe` | pass | probe 输出通过 `mugendai.conflict-report/1` 的完整校验 | schema 正确；conflict 数及 id 见处理记录 |

`summary` 字段：

- `summary.ok`：只有某步 `fail` 才为 false。
- `summary.status`：`pass` / `pass-with-host-p0` / `fail`。
- `summary.hostP0`：real-host 的 P0 数；`failed` / `skipped` / `observed`：对应 step id 的数组。
- `summary.warnings` / `summary.conflicts`：real-host 的 warning 数 / adapter-probe 的 conflict 数；该步没有报数时为 `null`，不是 0。人读的 PASS 同时打印这两个计数；PASS 只表示没有步骤 fail，不是“主机干净”的保证。

`l4` 退出码：**0** 工具和宿主都通过；**3** 工具通过但宿主有 P0（status 会是 `pass-with-host-p0`）；**1** 有步骤失败。

- 退出 3 不是 Mugendai 失败：照实记宿主 P0 的检查 id / detail，不要删插件来“修”。
- `empty-host`、`package-integrity` 或 `adapter-probe` 出现 `fail`：保存完整 JSON，按失败记录，停止后续步骤。
- adapter 缺席时 `adapter-probe` 是 `skipped`（缺口，不判失败）；正式发布包里 adapter 应该在。
- `adapter-probe` 的 pass 只表示 report 通过 schema 校验，不等于 0 conflict；conflict 要逐条读。

**空宿主 / 无 DSH 时你应看到什么（2026-12-28 隔离实测）**

- `DSH_HOME` 指向一个存在的空目录：`l4 --json` 退出 0；`summary` 为 `{ "ok": true, "status": "pass", "hostP0": 0, "warnings": 2, "conflicts": 1, "failed": [], "skipped": [], "observed": ["real-host"] }`；`empty-host` = pass（exit 2, 0 P0, 2 warning）；`real-host` = observe（exit 2, 0 P0, 2 warning）；`adapter-probe` = pass（1 conflict）。`doctor --json` 的两条 warning 是 `dsh-profile`（no profile）与 `dsh-version`（unknown）。空宿主有 warning 是正常的，不代表失败。
- 连 `DSH_HOME`（默认 `~/.dsh`）都不存在：`l4 --json` 退出 3，`summary.status` 为 `pass-with-host-p0`、`hostP0: 1`；`real-host` 的 detail 是 `exit 1, 1 P0, 2 warning(s) — dsh-home: DSH home not found (env DSH_HOME or ~/.dsh)`。这不是 Mugendai 失败，也不是 L4 证据（宿主本就没有 DSH）；换到装了 DSH 的机器按 5.1 重跑。

### 5.4 这台新机的宿主观察：rc.4 + deep-ptc 2.9.9 + 会话数

以下都是观察项，不新增门槛，以新机实际输出为准。旧机上曾见到的 `host-version-unknown`、`profile-backup`、`session-compressed` 只是参考。

- **0 会话**：`dsh.sessions.total` == 0 正常；**2026-12-23 实测是 2 个 zstd 会话 / 1 profile**，也是正常。不要把它作为失败，也不用为了凑数据先开对话，更不要删会话。
- **宿主版本识别**：doctor 与 adapter 按同一优先级读：`MUGENDAI_DSH_VERSION` → `profiles/<name>/node_modules/@deepseek-ai/{dsh,dsh-app-boot}/package.json` → `$DSH_HOME/dsh-runtimes/*/runtime.json` 的 `desktopVersion`（无则 `version`；doctor 每个 profile 的 `dshVersionSource` 会写明来源）。都没有才是 `dsh-version`（P3）unknown / `host-version-unknown`：这是“未知不猜”，不是失败。若确认 DSH 是 0.3.0-rc.4，可设 `$env:MUGENDAI_DSH_VERSION = '0.3.0-rc.4'` 做对照（同时影响 doctor 和 adapter）。若该条消失，分别记录 before / after。
- **`session-format`（P2）**：有 zstd 压缩会话时告警；0 会话应不出现。**`profile-baks`（P2）** 是看到 profile 备份的观察，不是阻断。**`dsh-profile`（P1）** 是 profile 缺失——注意“0 会话”不等于“0 profile”。
- **P0 项**（如 `dsh-home`、`tmp-writable`、`local-dep:<profile>`）：属于宿主 / 权限问题，照实记录，不把它当 Mugendai 的失败。不要删插件来试。
- **adapter probe 的 `conflicts[]`**：逐项记 id 和数量。重点看新增插件栈有没有弄出 `bundle-duplicate`、`file-dep-missing`、`patch-duplicate-row`、`patch-row-replaced`、`bundle-patch-missing`、`session-scan-truncated` 等；看到什么记什么，怀疑误报就保留 detail / evidence，不要清理 profile。

注：如果新机上已经用真实 DSH 开了对话，`session` 数就不再是 0；记录实际数字即可，“0 会话”不是硬性验收条件。

2026-12-23 实测摘要：l4 exit 0、summary.status=pass、hostP0=0；warnings 是 `session-format` + `dsh-version`，conflicts 是 `session-compressed` + `host-version-unknown`；只设 `MUGENDAI_DSH_VERSION` 后两条版本类告警消失。完整记录见 [docs/L3-EVIDENCE.md](L3-EVIDENCE.md) 的新机行。

### 5.5 可选：在新机上重跑已发布的 v0.8.9

v0.8.9 已经是公开产物；按 5.1 的版本与 SHA 直接跑即可，不需要候选传递。

1. 若只是验证 v0.8.9，用 5.1 的命令（`$version = '0.8.9'` 与 Release 的 SHA）。
2. 记录里写清 `0.8.9 @ v0.8.9`，以及渠道=GitHub Release。
3. 只有当运行的是未发布字节（例如本地重打包）时，才标 candidate，并注明 commit 与“未发布”，不能算公开渠道证据。

旧候选包 `be55a397…f7bc` 只是 2026-12-22 的历史候选，不再是发布物；核对公开资产请用上面的 SHA。

### 5.6 记录结果

把下面模板填完，放在交接记录或 issue 里（可直接复制）：

```text
日期与时区：
操作者 / 证据等级（L3 / L4）：
OS / arch / CPU：
Node 版本：
Mugendai 版本（l4 kit.version）：
渠道（GitHub Release / 候选传递 / 其它）：
文件名 / 字节数 / SHA-256 / verify-artifact 退出码：
DSH 版本 / deep-ptc-mode 版本：
profiles 数 / session 文件数（0 也写）：
doctor 退出码；P0 数；warning 数；检查 id：
l4 退出码；summary.status；summary.ok；hostP0；summary.warnings；summary.conflicts；failed / skipped / observed：
steps：
  package-integrity: __
  empty-host: __ (exit __, P0 __, warnings __)
  real-host: __ (exit __, P0 __, warnings __)
  adapter-probe: __ (schema __, conflicts __)
conflicts 明细（id × 数量）：
异常 / 意外 / 未做：
证据链接（issue 或报告路径）：
```

落在哪里：

- **作者自己在新机跑**：在 [docs/L3-EVIDENCE.md](L3-EVIDENCE.md) 加一行（沿用该表的列；Notes 写 DSH rc.4 / deep-ptc 2.9.9 / 会话数（实测 2）/ 关键 warning）。
- **外部用户跑**：请他按 [`.github/ISSUE_TEMPLATE/l4-report.yml`](https://github.com/TheBest0721/mugendai/issues/new?template=l4-report.yml) 发 issue（`l4 --json` 的完整 JSON——全局安装用 `mugendai l4 --json`，免 npm 通道用 `node package/bin/mugendai.mjs l4 --json`；加上“本来想做什么” + “什么让你意外”）。然后维护者在 [docs/L4-EVIDENCE.md](L4-EVIDENCE.md) 加一行并链接 issue。不要改写用户原文。
- **失败也记**：失败是新行 / 新 issue，不覆盖旧行；写明哪一步、退出码、detail 第一行。

### 5.7 常见误判 / 不要做的事

- 不要为了“0 对话”删 deep-ptc 插件。没有必要；删了也换不回历史会话。
- 不要把作者在新机上的结果称作 L4。只能称 L3。
- 不要把 `l4` 退出 3 当作工具失败。那表示工具通过，但宿主有 P0。
- 不要把 adapter-probe 的 `conflicts > 0` 直接当失败。pass 是 schema 有效；先逐条读 conflict 的 id、severity 与 evidence。
- 不要只留“PASS”，却不记版本 / 渠道 / SHA / exit / warning id。
- 不要用 source checkout 或现场 `npm pack` 的新包冒充“公开发布物验证”。公开渠道就下载 Release asset；否则单列为候选。
- 不要从单台机器推“跨平台支持”。一行只覆盖该人、该平台、该版本。
- 不要顺手修 profile、删备份、删压缩会话；本手册的验证命令是只读探针，这次只观察，不调用 opt-in 的 `apply` 试点。
- 不要把 v0.7.3 的新机结果写成 v0.8.9 的证据：版本 / SHA 要逐字对上；v0.8.9 需要针对它的新跑行。

## 6. 不在本次范围 / 还开着的事

- `apply` 试点已在 0.8.0 实现、0.8.1–0.8.3 加固（白名单 patch 重复行、显式 `--confirm`、备份/journal/回滚），但不在新机验收入口；这次验证只涉及检测、dry-run plan 与 verify 的报告路径，不要对真实 DSH home 运行 `apply`。
- L5（钩子内部错误 fail-closed）、L6（本地与 push 侧 tag 守卫）、L7（verify-artifact 读不了退出 70）已在 0.8.0 关闭（0.8.1–0.8.3 保持）；L9（文档新鲜度）是持续维护。它们都不是新机验收入口。
- 不重跑全量 `npm test`：CI 已在 Ubuntu / Windows × Node 22 / 24 覆盖；除非你改了代码。新机默认只按第 5 节跑发布物安装链和 l4。
- 新机验证不改 GitHub 远端、tag、Release、npm、ruleset；发布另按 docs/RELEASE.md。
- 不做 L4；需要外部独立用户真实使用，0 对话的新机不能替代外部用户。

## 7. 依据文档（背景，不改变本手册的步骤）

- [docs/L4-PROTOCOL.md](L4-PROTOCOL.md) — L4 的完整流程、渠道与回传格式
- [docs/L3-EVIDENCE.md](L3-EVIDENCE.md) — 现有 L3 行
- [docs/L4-EVIDENCE.md](L4-EVIDENCE.md) — L4 空表与 clean-host 说明
- [methodology/spec/evidence-levels.md](../methodology/spec/evidence-levels.md) — L1–L4 定义
- [docs/DSH-ASSUMPTIONS.md](DSH-ASSUMPTIONS.md) — adapter 对 DSH 目录结构的假设
- [README.md](../README.md) — 公开入口、命令与退出码
- 实现：`bin/mugendai.mjs`（l4 四步与退出码）、`lib/l4.mjs`（`mugendai.l4-report/1` 字段）

文档更新时：先核对 `package.json` / `mugendai.json` / `mugendai.lock.json` 的版本、[GitHub Release](https://github.com/TheBest0721/mugendai/releases) 的资产与 digest；再改第 3 节和 5.1 节的 SHA。不要把旧 SHA 留成“通用值”。
