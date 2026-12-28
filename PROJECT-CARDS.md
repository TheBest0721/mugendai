<!-- deep-ptc:project-cards v1 next=R5,F109,Q72,T54 -->
# Project cards

> Maintained by Deep PTC in DeepSeek Harness: edit in a Deep PTC conversation, view 特点卡片 / Project cards.
> User-approved settings guide this project. Features and requirements are records that can be checked and corrected.

## Mugendai 已实现能力
<!-- card id=features kind=features rev=32 updated=2026-12-28T19:59:08.040Z -->

- **F69** 发布物自包含；pack-install 测试覆盖打包→安装→断言全链。
- **F70** 新克隆可验证（eol=lf、toy-host 夹具入库）。
- **F71** 适配层 provenance：版本读 package.json，detection.command 可复跑，--redact 可导出。
- **F72** 隔离安装 harness：40 项断言。
- **F73** 宿主配置健壮性：BOM、bundles 类型、dsh-app-boot、文件 home、深会话、长路径。
- **F74** 契约与锁：manifest 根目录、路径逃逸防护、锁版本漂移、失败不覆盖锁。
- **F75** 隐私：整段 spec 擦除、凭据不导出、tarball 扫描。
- **F76** 差分验证：10 固定种子 + 独立 400 种子模糊。
- **F77** 跨版本/跨形态：Node 22/24、空格+中文路径、全局 shim、升降级。
- **F78** 发布与 CI：glob 限定、只读权限、超时、语法检查。
- **F79** 可观测性：坏清单显式报告、日志失败不吞结果、env 覆盖一致。
- **F80** 报告聚合：affected[] 明细，40×20 从 1086KB 降到 131KB。
- **F81** DSH 假设有据可查：docs/DSH-ASSUMPTIONS.md 带官方引用。
- **F82** 证据可信：file-hash 按磁盘字节。
- **F83** 补丁层可观测：profile 与 home patch 顶层重复行报 patch-duplicate-row。
- **F84** 虚拟 DSH 只读证据：doctor exit 2 仅 P3、probe 2 条、4067 文件不变。
- **F85** bundle patch 校验：已安装 bundle 的 dsh.bundle.patch 缺失报 bundle-patch-missing；安装自带的 bundle 跳过。
- **F86** 公有远端 + CI：GitHub TheBest0721/mugendai，v0.6.1 的 Node 22/24 均绿。
- **F87** 跨平台 CI：ubuntu-latest 与 windows-latest × Node 22/24 全绿；L3 证据落盘 docs/L3-EVIDENCE.md；修复 GitHub runner 用户名 'runner' 造成的 pack-install 误报。
- **F88** 补丁覆盖层可观测：probe 接受 --patch（可重复），按层比较行 id，报 patch-duplicate-row 与 patch-row-replaced；值仍不解析，边界写进 DSH-ASSUMPTIONS。
- **F89** methodology plan/verify 已实现：plan 产出 dry-run 动作（config-only 仅限 patch 重复行，其余 none 带 reason），verify 只读比对 evidence 并输出 pass/comparisons/evidence；导出面 3→5，63 测试。
- **F90** 外部验证报告器：`mugendai l4` 把安装包自检、空 DSH home、本机环境、适配层 probe 四步汇总成 mugendai.l4-report/1，脱敏后可直接回传；适配层缺席记为 skipped 而非失败。
- **F91** 非管理员安装路径：`npm install --prefix <用户目录>` + 直接调用 bin 即可，无需管理员、不改 PATH；已本地验证（四步 PASS）并写入 docs/L4-PROTOCOL.md 与 L3-EVIDENCE.md（列为 L3 变体，非 L4）。
- **F92** 三项 P0 修复（0.7.1）：adapters/dsh 纳入清单哈希（17→22 文件，新增覆盖率测试）；新增 verify-artifact 按发布哈希核对字节（0 匹配/1 不匹配/64 用法错）；主机有 P0 时 l4 输出 PASS (host: N P0) 并退出 3。
- **F93** 复核遗留项修复（0.7.2）：doctor 注入 dshHome/mugendaiHome（空主机不再写真实状态目录）、适配层输出按 schema 校验、scripts/ 随包发布且移除空跑的 test 脚本、脱敏保留 bundle 名、check --json 改 lockEnforced、会话遍历封顶 20000、指纹可加盐、--manifest 不再吞后随 flag；docs/REVIEW-0.7.0-RESPONSE.md 记录 12 项处置。
- **F94** 0.7.2 已发布（tag 7a588ea，GitHub Release 488232184）：git 守卫（.githooks 三钩子 100755 + scripts/git-guards.mjs，10 自测）；五类冲突隔离注入测试（6 条）；虚拟 DSH 干净宿主 L2+ 证据（l4 PASS）；中英 release notes；103 测试在 Node 22/24 全绿；CI run 50347830040 四 job 绿（dcf65bc 修了 Linux hook 可执行位）。
- **F95** 0.7.3：按 qwen4-max 复核修 6 项中危（M1 --redact 擦 spec；M2 patch-row-replaced 按 profile 独立栈；M3 verify 删目标判 fail；M4 overlay 不产假 target；M5 l4 用 validateReport；M6 scripts 3 文件进 manifest → 25 文件）；109 测试 Node 22/24 全绿；Release 488294912，tag 512606c，asset sha256 0239e27f…e056。main ruleset Protect main history（id 29929384）已生效：deletion + non_fast_forward、bypass 空、protected:true。
- **F96** 0.7.4 已发布（2026-12-23）：tag be0a342，GitHub Release 493177799，asset 39,550 B / sha256 4af7c730…d43e；5 项低危 L1/L2/L3/L4/L8 关闭，118 测试在 Node 22/24 全绿；CI run 51111211742 四 job 绿；隔离安装与 verify-artifact 通过；README、L4-PROTOCOL、新机手册同步到 0.7.4。
- **F97** 0.8.0 已发布（2026-12-23）：tag v0.8.0→c1f49c5，GitHub Release 493226748，asset 47,806 B / sha256 edc9bd0e…6dbbb；L5/L6/L7 关闭（钩子 fail-closed、本地+push 侧 tag 守卫、verify-artifact 读不了退出 70）；apply 白名单试点（备份/journal/原子写/verify 失败自动回滚/可执行 rollback）；136 tests / 135 pass / 1 skip 在 Node 22/24 全绿；CI run 51119048705 四 job 绿；隔离安装与公开下载 verify-artifact 通过。
- **F98** 0.8.1 加固（2026-12-23）：对 v0.8.0 的对抗性复核修 5 条真实缺陷并带 8 条回归（136→144）。apply 并发只清理自己创建的 backup/journal、EEXIST→ApplyError backup-exists/journal-exists；BOM 不再遮住 patch 首行（内核+adapter+apply 端到端）；file-hash 按原始字节（含 --patch overlay）；validateManifest/validateReport/verify 对畸形输入返回错误不抛异常。双 Node 143 pass/1 skip；CI run 51248929114 四 job 绿；tag v0.8.1→e59963b，Release 494021145，asset 49,085 B sha256 611b9a39…72d5f8，下载回读 verify-artifact exit 0。
- **F99** 0.8.2 加固（2026-12-24）：第二轮对抗复核修 2 缺陷并补只读 journals。引号 id 带空格被截断→误删（共享 patchRowId：plain/单/双引号，读不出不计数）；名为 home 的 profile 被 plan 指向顶层 patch→冲突带 target、blastRadius 由 target 推、profile patch 证据 id 改 E-patch-profile-*；新 apply.mjs journals --root 只读列出 state/needsAttention/rollbackCmd（mugendai.apply-journal-list/1）。双 Node 152 tests/151 pass/1 skip；CI 51380462010 四 job 绿；tag v0.8.2→c69e06a，Release 494878921，asset 51,259 B sha256 75a91f16…1bf9d3，下载回读 verify-artifact exit 0。
- **F100** 0.8.3 加固（2026-12-24）：第三轮对抗复核。verify 现在要求 after 报告不再列被处理 target 的 patch-duplicate-row（kind: conflict 证据）；写入路径 fsync（backup/journal/atomic rename/journal 状态/archive；Windows 目录 fsync 跳过）；新 apply.mjs archive --journal-id --confirm 仅退役 state=rolled-back 且 target==beforeSha 的 journal+backup 到 .mugendai/archive/，之后同一 plan 可再 apply；文档化孤儿 .mugendai.bak。双 Node 157 tests/156 pass/1 skip；CI 51385684674 四 job 绿；tag v0.8.3→ec8ab86，Release 494911499，asset 52,927 B sha256 076e511f…6fa3a，下载回读 verify-artifact exit 0。
- **F101** 0.8.4 发布（2026-12-24）：MITNC-1.0（MIT+NO CLAUDE，source-available）首次进入正式发布物；代码与 schema/fixtures 为 MITNC-1.0，package license=LicenseRef-MITNC-1.0，methodology 文档仍 CC BY 4.0。三 pack 一致 54,832 B/33 entries，sha256 7e096fdb…c9b69；verify-artifact、隔离安装四步 PASS；双 Node 157 tests/156 pass/1 skip；CI 51400703147 四 job 绿；tag v0.8.4→37fd4e2；Release 495004881，公开下载回读通过。
- **F102** 0.8.5 诊断摩擦包（2026-12-24）：l4 summary 显式 warnings（real-host）/conflicts（adapter-probe）计数（unknown=null，不假0），human PASS/FAIL 均带计数并限定 PASS；doctor 与 adapter 同源版本识别（env → profile dsh/dsh-app-boot → dsh-runtimes/*/runtime.json desktopVersion/version；来源标识不含目录名、歧义/无源不猜；零 profile、坏 profile、env 优先级全覆盖）；README 许可口径改为 source-available 与 MITNC-1.0 一致；免 npm Node+tar 路径入文档并 pack-install 冒烟；test/syntax.test.mjs 在 CI 的 npm test 里逐个 node --check 全部 shipped .mjs（含 apply.mjs；PAT 无 workflow scope 故未改 workflow 文件）。真实宿主识别 0.3.0-rc.3（6 profiles），l4 summary {warnings:2,conflicts:3}；临期 FlyRouter/SCNet 两轮独立复核抓出 5 条缺陷均修复并终审 PASS。三 pack 一致 56,645 B/33 entries sha256 93be14ee…d4ccd；双 Node 172 tests/171 pass/1 skip；CI 51418984600 四 job 绿；tag v0.8.5→b7779fe；Release 495120073，asset 930005155，公开下载回读与 verify-artifact 通过。
- **F103** 0.8.6 候选（2026-12-24，未发版，main 28e7cfe+b0697b6）：诊断主线加固 — redact 边界感知替换+POSIX 绝对路径兜底（不再把 /home/alice 裁成 ~ice，也不漏 /opt/...）、probe --home 缺值 exit64、command 参数引号；doctor/adapter 版本来源统一 trim 校验（空白不遮蔽 runtime 回退）、fingerprint 纳入 runtime-only 版本；非对象 manifest/dependencies 视为 malformed；state-dir 报实际测试路径；文档修 npm 渠道未上线（404）、免 npm 命令形态、陈旧 v0.8.4 digest、0.7.0 占位、通道/角色表述。8 条新回归（172→180），双 Node 180 tests/179 pass/1 skip；check OK 26 files/0 issues。
- **F104** 0.8.6 已发布（2026-12-25）：tag v0.8.6→cbb34fd；GitHub Release 496427503 / asset 935881709；mugendai-0.8.6.tgz 57,706 B / 33 entries，sha256 b5bf1d46…73502；qiniu delta VERDICT PASS（27,063 tokens）；双 Node 180 tests/179 pass/1 skip；CI 51636109898（run 72）四 job 绿；隔离安装全链 PASS；公开下载回读 verify-artifact exit 0；Release body 与 notes 精确一致。诊断主线加固：redact 边界、probe --home exit64、cleanVersion、fingerprint runtime-only、quoteArg、非对象 manifest、state-dir 路径；文档同步 0.8.6。
- **F105** redact() 边界加固（v0.8.6 之后 main，v0.8.7 候选未发版）：四轮 SCNet 独立对抗复核（FAIL 4/5/2/2）→ 修非 ASCII/空格/~<>/UNC//server/单反斜杠根/标点前导 POSIX/file URL/URL 内路径（known home、spec、空格 URL 路径、大小写 scheme、smb）/dshVersion；known token 用 NUL 哨兵、URL 回调 scrubPaths→known→scrubPaths；接受 and/or 邻接 over-redaction。test/redaction-boundary.test.mjs 14 tests；双 Node 194 tests/193 pass/1 skip；commits 2800f07→15a1120→ebeb842；CI 51641362980 / 51642490999 / 51643145813 均四 job 绿；最后修复后无独立 verdict（未验证）。
- **F106** 0.8.7 已发布（2026-12-25）：tag v0.8.7→ece45c5；GitHub Release 496556361 / asset 936494618；mugendai-0.8.7.tgz 60,302 B / 33 entries，sha256 b1daec7e…d83116；redact() 边界在 v0.8.6 之后又经 SCNet/qiniu 多轮独立复核（final4–final11），全部 findings 已修并带先红后绿回归；test/redaction-boundary.test.mjs 33 tests；双 Node 213 tests/212 pass/1 skip；CI 51657190508（run 86，ece45c5）四 job 绿；隔离安装全链 PASS；公开下载回读 verify-artifact exit 0；Release body 与 notes 精确一致；最终 SCNet final11 PASS（8,696 tokens，静态 trace）。
- **F107** 0.8.8 已发布（2026-12-28）：AGY 6 批复核（b1 冷读→b2 声明审计→b3/b4 delta→b5 终审→b6 must_fix 确认，PASS 0.97，702,532 tokens）。validateReport 改为读 conflict-report.schema.json 子集校验（$ref/enum/type/required/additionalProperties/items/minItems/date-time + Object.hasOwn）；l4 scrub 覆盖 URL/UNC/POSIX/NUL/相邻路径且不吞 / 与 glob；adapter 缺 home 仍尊重 MUGENDAI_DSH_VERSION、session-compressed 带计数；README 去自指摘要，docs 对齐（hash 先于安装、写盘、DSH_HOME、empty-host、issue URL、空宿主样例）；231 tests/230 pass/1 skip 双 Node 绿；三个 pack 同 sha b58a8765…112f1（61,731 B/33 entries）；隔离安装 ok；CI 52234453085（ea00cbb）与 52235099958（5010f02）四 job 绿；tag v0.8.8→5010f02；Release 500417978 / asset 956534747，bodyExactMatch，公开下载 verify exit 0。
- **F108** 0.8.9 首次使用者路径文档摩擦包（2026-12-29）：README 许可提示移顶部（MITNC-1.0 source-available 非 OSI + CC BY 4.0）+ 定位措辞（探针主线 + 可选 methodology 层）；快速开始加 version/check 与 check --json 字段（ok/files/issues/lockEnforced）+ verify-artifact 退出 64；说明 tarball 随带维护脚本与 toy-host 夹具（lock 哈希、check 校验、默认不调用、git-guards 显式 install 才改 .git/config）；NMV 顶部五分钟 quickstart（OS 哈希 → tar → version/check → l4 → issue 模板 URL）；L4-EVIDENCE L2+ 表加 Version 列（2026-12-13 行为 0.7.2）；test/review-night13.test.mjs 6 条对旧 HEAD 先红 6 fail 后绿；公开 v0.8.8 首次路径隔离实测两条通道（tar 免 npm、npm --prefix）都过；双 Node 237 tests / 236 pass / 1 skip；check 26 files / 0 issue；pack×3 62,446 B / 33 entries sha 4f043fc9…6754；CI 52373205057（da5e617）与 52373509438（22779b0）四 job 绿；tag v0.8.9→22779b0；Release 501398181 / asset 960582859；公开下载回读 verify-artifact exit 0。


## Mugendai 待满足需求
<!-- card id=requirements kind=requirements rev=28 updated=2026-12-28T19:59:08.264Z -->

- **Q51** [done] 虚拟/真实 DSH 侧验证已完成。
- **Q52** [done] GitHub 公有远端与 CI 已跑绿（v0.6.1：test 22/24 均 success）。
- **Q53** L2、L3 已完成：L3 为 Ubuntu/Windows × Node 22/24 全绿（run 48599302405），证据见 docs/L3-EVIDENCE.md；L4（外部使用）仍未做。
- **Q54** [done] 作者与历史已统一为 HansFun。
- **Q55** [done] probe 大报告已聚合。
- **Q56** [done] methodology 文档只承诺 detect。
- **Q57** [done] bundle 自身 dsh.bundle.patch 已在已安装 bundle 上校验并报 bundle-patch-missing（v0.6.2）。
- **Q58** [done] v0.7.2 已发布（2026-12-19）：tag 7a588ea、GitHub Release 488232184，正文与 notes 一致；CI run 50347830040 四 job 绿。
- **Q59** [done] GitHub main ruleset 已配置并验证（2026-12-19）：Protect main history id 29929384，target refs/heads/main，enforcement active，deletion + non_fast_forward，bypass 空；/branches/main protected:true；docs/git-guards.md 已更新。
- **Q60** [done] v0.7.4 已发布（2026-12-23）：tag `v0.7.4` → `be0a342`，GitHub Release 493177799，asset sha256 `4af7c730…d43e`；CI run 51111211742 四 job 绿；本地双 Node 118/118；公开下载复算与 verify-artifact 通过；12-23 非管理员新机 v0.7.3 已记 L3（非 L4）。仍开放：L4 外部用户（Q53）、L5/L6/L7/L9、apply。
- **Q61** v0.8.0 之后的下一阶段：用公开 v0.8.0 asset 补新机 L3 行；L4 仍需独立外部用户（Q53）；npm 渠道需作者决定去 private 并授权；GitHub ruleset 是否扩到 tags 待定；apply 接入 DSH 适配器需另行授权。Q60 当时开放的 L5/L6/L7/apply 已在 v0.8.0 关闭/实现。
- **Q62** v0.8.1 之后的下一阶段：用公开 v0.8.1 asset 补新机 L3 行；L4 仍需独立外部用户（Q53）；npm 渠道需作者决定去 private 并授权；GitHub ruleset 是否扩到 tags 待定；apply 接入 DSH 适配器需另行授权。v0.8.1 已加固 apply 并发（只清理自有 backup/journal）与 BOM/字节哈希/校验器健壮性。
- **Q63** v0.8.2 之后的下一阶段：用公开 v0.8.2 asset 补新机 L3 行；L4 仍需独立外部用户（Q53）；npm 渠道需作者决定去 private 并授权；GitHub ruleset 是否扩到 tags 待定；apply 接入 DSH 适配器需另行授权。可选后续：目录 fsync 的崩溃持久性、回滚后安全再 apply（本轮只加只读 journals 列表与文档）。
- **Q64** v0.8.3 之后的下一阶段：用公开 v0.8.3 asset 补新机 L3 行；L4 仍需独立外部用户（Q53）；npm 渠道需作者决定去 private 并授权；GitHub ruleset 是否扩到 tags 待定；apply 接入 DSH 适配器需另行授权。本轮已补 fsync 持久性与 archive（回滚后安全再 apply）；仍开放：更主动的恢复策略、真实宿主验证。
- **Q65** v0.8.4 之后的下一阶段：MITNC-1.0 已随 0.8.4 发布；用公开 v0.8.4 asset 补新机 L3 行；L4 仍需独立外部用户（Q53）；npm 渠道需作者决定去 private 并授权；GitHub ruleset 是否扩到 tags 待定；apply 接入 DSH 适配器需另行授权。仍开放：更主动的恢复策略、真实宿主验证。
- **Q66** v0.8.5 之后的下一阶段：用公开 v0.8.5 asset 补新机 L3 行；L4 仍需独立外部用户（Q53）；npm 渠道需作者决定去 private 并授权；GitHub ruleset 是否扩到 tags 待定；apply 接入 DSH 适配器需另行授权。本轮完成诊断摩擦包（l4 计数/限定 PASS、版本源、README 许可口径、免 npm 路径、CI 语法覆盖）；因 PAT 无 workflow scope 未改 ci.yml，改由 npm test 的 syntax.test.mjs 对全部 shipped .mjs 跑 node --check。仍开放：更主动恢复策略、真实宿主验证。
- **Q67** v0.8.5 之后的下一阶段（v0.8.6 候选已备在 main，未发版）：外部证据仍为 0（0 issue/PR/fork，v0.8.5 下载 1）；本地已修诊断主线 7 条（SCNet-Max 额度复核）+文档 6 条（FlyRouter 额度复核），8 新回归，双 Node 180/179/1。下一步：作者拍板 npm/许可/ruleset；用公开资产补 L4/L3；若要发 v0.8.6 需 delta 复核与全量发布仪式；apply 相关按法官对账暂停。
- **Q68** v0.8.6 之后的下一阶段：main ebeb842 是 v0.8.7 候选（redact 边界四轮复核修复，未 bump）；若要发 v0.8.7 需最终 delta 复核 + bump/notes/pack×3/双 Node/CI/tag/Release/公开回读；外部证据仍为 0（L4 空、无 v0.8.6 新机 L3 行）；npm registry 仍 404/private（作者拍板）；MITNC 与 ruleset(tags) 待作者；apply 按 AGY 对账暂停；最后修复后无独立 verdict 是未验证项。
- **Q69** v0.8.7 之后的下一阶段（2026-12-25）：v0.8.7 已发布（tag→ece45c5，Release 496556361，asset 60,302 B sha256 b1daec7e…d83116，213 tests/212 pass/1 skip）；redact() 边界最终独立复核 SCNet final11 PASS。下一步：用公开 v0.8.7 asset 补新机 L3 行；L4 仍需独立外部用户（仍空）；npm 渠道/许可采用/ruleset(tags) 待作者拍板；apply 按 AGY 对账暂停；后续若再改 redact()，需再取独立 verdict。
- **Q70** v0.8.8 之后（2026-12-28，night12 复核）：L4 仍需独立外部用户；没有 v0.8.8 新机 L3 行；npm 渠道 / MITNC / ruleset(tags) 仍待作者；apply 冻结；后续若改 redact() 需再取独立 verdict。本机是作者主机 MACBOOKPRO（非管理员），WSL 未装发行版、无 Docker/QEMU/VirtualBox/Windows Sandbox/Hyper-V 管理服务、无 E:\DSHworkspace、无网络盘或远程桌面入口，GitHub 0 issue → 本机无法取得新机 L3，不造行。已把 external-pilot 包刷新到 v0.8.8（_analysis/night12-20261228/external-pilot/，未发送）。下一步：作者在另一台新机按 docs/NEW-MACHINE-VALIDATION.md 用公开 v0.8.8 asset 实跑并记 L3；把外测包发给独立用户等 L4 issue。
- **Q71** v0.8.9 之后的下一阶段（2026-12-29，night13）：v0.8.9 已发布（tag→22779b0，Release 501398181，asset 960582859，62,446 B sha256 4f043fc9…6754，237 tests / 236 pass / 1 skip）；本轮补完首次使用者路径的文档摩擦并做隔离首次路径实测（两条通道都过，但只是作者本机，不是 L3/L4）。下一步：用公开 v0.8.9 asset 由作者在另一台新机按 docs/NEW-MACHINE-VALIDATION.md 补 L3 行；L4 仍需独立外部用户（仍空）；npm 渠道 / MITNC / ruleset(tags) 待作者；apply 继续冻结；后续若改 redact() 需再取独立 verdict。


## Mugendai 项目约定
<!-- card id=mugendai kind=setting category=conventions rev=1 updated=2026-12-08T18:59:38.999Z -->

- **R1** 内核 lib/ 必须是纯 Node、零依赖、无 DSH import，能在任何 Node 22+ 上跑。
- **R2** 适配层 adapters/* 只读配置与探测；可整体删除，删除后内核与 methodology 测试仍必须全绿。
- **R3** 发布物自包含：npm pack 的 tarball 装进空目录后，doctor、check、适配层 probe 必须能独立运行。
- **R4** 真实 ~/.dsh 与真实 ~/.mugendai 只读；任何安装/写入验证只在临时目录或虚拟环境里做。


## Completed tasks / 已完成任务
<!-- card id=tasks kind=tasks rev=53 updated=2026-12-28T11:30:03.398Z -->

- **T1** [done] 接着 handoff 继续 Mugendai：做隔离安装验证（用 virtual DSH 装 .tgz/目录，跑 pro — 隔离安装验证完成并修复 5 个缺陷，v0.4.1 已提交打 tag；12 测试、40 项断言在工作树与新克隆各跑一遍全绿。 (12/09)
- **T2** [done] 最严谨模式持续验证 Mugendai：系统跑边界/负向/跨平台/隐私/负载验证，找缺陷、修复、补回归测试，直到 08:0 — 夜间严谨验证完成：v0.4.2，12 类缺陷修复并全部带回归测试；40 测试在 Node 22/24 与新克隆全绿，40 项安装断言 ×2，400 种子差分模糊零分歧，报告与规格记录已落盘。 (12/09)
- **T3** [done] 继续对 Mugendai 做严谨验证，找缺陷并修复。 — 第二轮验证完成：新增 5 个缺陷修复（项目外文件哈希、锁被空写、静默跳过坏清单、env 不一致、日志失败吞报告），45 测试在 Node 22/24 与新克隆全绿，安装链 40/40，模糊 100 种子零分歧，发布 v0.4.3。 (12/09)
- **T4** [done] 实现 Q9：probe 大报告按 profile 聚合，降低报告体积同时保留逐项证据。 — Q9 完成：probe 按 (id, profile) 聚合，逐项明细进 affected[]；40×20 报告 1086KB→131KB、100×20 2713KB→326KB；schema/校验/文档/测试同步，46 测试在 Node 22/24 与新克隆全绿，发布 v0.5.0。 (12/09)
- **T5** [done] 按 B 处理 Q10：降级 PORTING/METHODOLOGY 文档，只承诺已实现的 detect，并补 plan/ — Q10 按 B 处理：PORTING/METHODOLOGY 只承诺 detect，plan/verify 写成 mugendai.plan/1 与 mugendai.verify/1 草案；README 加实现状态；导出面由测试固定；47 测试全绿，发布 v0.5.1。 (12/09)
- **T6** [done] 判断截图里连续的 /deep-ptc-project、/deep-ptc-brief 空白卡片是不是 bug，并给出依据 — 确认截图中的空卡片是 Deep PTC 内部命令行的显示残留：会话日志有 51 条 deep-ptc-project/brief 命令（全部 success），插件本意隐藏、宿主仍渲染出空行。属 DSH/插件层的外观缺陷，不影响 Mugendai 数据；2.8.3 同代码未修。 (12/10)
- **T7** [done] 继续 Mugendai 主线直到 08:00：核对 DSH 实际约定、推进 L2 证据与发布链路，发现问题即修复。 — 主线推进：官方文档核对成 docs/DSH-ASSUMPTIONS.md；修正 file-hash 证据语义；首次实现 profile/home patch 重复检测（修正了嵌套 id 误报）；如实标注 L2；发布 v0.6.0 与 v0.6.1，50 测试在 Node 22/24 与新克隆全绿。 (12/10)
- **T8** [done] 读 Mugendai-Q23 证据与项目侧待办 handoff，接着推进；已跑通的不重做。 — 本轮完成：Q23 虚拟实例证据、项目卡回写、AGENTS 路径清理；历史重写（作者统一、路径清除，备份已留）并推送公有仓库；CI 22/24 全绿；最后补上 bundle 自身 dsh.bundle.patch 校验并发布 v0.6.2。 (12/11)
- **T9** [done] 写好交接文档，便于开新对话继续 Mugendai。 — 交接文档已写入系统层工作区的 handoff/ 下（Mugendai-v0.6.2-交接.md）：当前状态、已完成、未完成、命令、备份恢复与口径。 (12/11)
- **T10** [done] 用 GitHub Actions ubuntu-latest runner 作为第二台机器采集 L3 证据（clone → npm test → check）。 — Ubuntu/Windows × Node 22/24 四个 job 全绿（run 48599993279）；第二台机器抓到并修复 pack-install 的 runner 用户名误报；证据落盘 docs/L3-EVIDENCE.md；52 测试、check 0 issue；发布手册与 README 同步跨平台口径。 (12/11)
- **T11** [done] 评估“GitHub Release 需要网页或令牌”这一判断：核实事实、列出可行路径、成本与风险，给出推荐。 — 评估完成：创建 Release 不需要新令牌（GCM 凭据可用，已创建 v0.6.2，id 477022580）；编辑/删除被 GitHub 500 挡住（直连/curl/PowerShell 均复现）；诊断时 token 被 verbose 打印，已建议撤销，notes 与草稿交由作者网页处理。 (12/11)
- **T12** [done] 告诉用户在 GitHub 设置里撤销 OAuth 授权（Git Credential Manager）的确切位置。 — 已给出撤销 Git Credential Manager OAuth 授权的直达链接（client id 0120e057bd645470c1ed）与侧栏路径（Integrations → Applications → Authorized OAuth Apps → ⋮ → Revoke），并说明撤销后 git push 需重新授权、gho_ 不在 PAT 页面。 (12/11)
- **T13** [done] 确认 OAuth 撤销已生效，并把“需重新授权才能 push”写进交接。 — 撤销已验证：旧 GCM token 调 GET /user 返回 401；交接已记录撤销结果与“push 需重新授权”。 (12/11)
- **T14** [done] 评估 Mugendai 为什么用 JavaScript、是否该换语言或混合开发，并给出适合目标的结论。 — 语言评估完成：在 DSH+npm 分发+只读 I/O 扫描的目标下 JS 仍最优（1,090 行、25.6KB、doctor 167ms 中 106ms 是 Node 启动）；对比了 TS、Rust+napi-rs、Go 单文件、WASM，给出混合开发边界与换语言触发条件。 (12/11)
- **T15** [done] 继续推进 Mugendai 主线：补上 --patch 覆盖层缺口（DSH-ASSUMPTIONS 已知缺口 3）。 — 补上 --patch 覆盖层：probe 支持可重复 --patch，按层比较行 id，报 patch-duplicate-row 与 patch-row-replaced；文档同步，54 测试与 check 全绿，真实 ~/.dsh 已产出该冲突；4 个提交待推送（token 已撤销）。 (12/11)
- **T16** [done] 检索并评估让 AI 安全推送代码到 GitHub 的方法，给出适合本项目的落地方案。 — 安全推送评估完成：对比了细粒度 PAT、GitHub App（1h token）、deploy key（单仓库）、OIDC、人推等方案，结论是权限范围+短生命周期+分支门禁+审计；对本仓库推荐“AI 只提交、人推送”或单仓库 7 天细粒度 PAT。 (12/11)
- **T17** [done] 实现 methodology 的 plan/verify，把 mugendai.plan/1 与 mugendai.verify/1 从草案变成可用导出。 — plan/verify 实现完成：plan 产出 dry-run 动作（patch 重复行→config-only，其余→none+reason），verify 只读比对 evidence 并以 evidence 表达失败；导出面 3→5，63 测试与 check 全绿，文档同步；3324e6b/83c4435 两个提交待推送（PAT 已删）。 (12/11)
- **T18** [done] 下一步就是 L4 外部验证；继续。 — L4 工具链就绪：mugendai l4 报告命令（72 测试全绿，装 tarball 后 PASS）、docs/L4-PROTOCOL.md、issue 反馈表单；版本 0.7.0 已提交，推送与 npm 发布待授权；L4 本身等一位非作者用户跑一次。 (12/11)
- **T19** [done] 我目前只有第二dsh可以充当样本，但只能非管理员权限。 — 定性为 L3 非管理员变体（非 L4，因为仍是作者本人操作）：验证并文档化免管理员安装路径（--prefix + 直接调 bin，实测四步 PASS），协议补 no-admin 一节与 L3 说明，CI run 48617907773 全绿；等那台机器实跑后补 L3-EVIDENCE 行。 (12/11)
- **T20** [done] 复核补丁怎么处理（逐条复现、只修 3 项 P0） — 0.7.1：三项 P0 均先在 0.7.0 上复现再修（适配层未纳入哈希、锁随包发布故 check 只证自洽、主机 P0 仍报 PASS），81 测试全绿，check 22 文件 0 issue；未直接采用外部补丁，9 项 P1/P2 未动。 (12/11)
- **T21** [done] 继续推进本机可做的 — 0.7.2：复核 12 项逐条复现，第 6 项（CRLF）不成立（.gitattributes eol=lf 已覆盖，autocrlf 克隆实测 check 通过），其余 8 项全部修复并带测试；87 测试全绿，安装包实测 scripts 可用；未采用外部补丁。 (12/12)
- **T22** [done] 接着 v0.7.2 的进度继续推进 Mugendai：补齐 0.7.x 的正式发布线，并复验发布物与基线。 (12/19)
- **T23** [done] 用新重置的 GitHub 凭据完成 v0.7.2 正式发布：推送本地 main 的 6 个提交、等 CI 全绿、创建 a (12/19)
- **T24** [done] 继续推进 Mugendai：完成 v0.7.2 发布后的收尾——提交未归档的 T23 记录、修正 README 里 0. (12/19)
- **T25** [done] Mugendai v0.7.2 只读异构复核 + 下一步推荐 — 只读复核完成：发布主张总体可信（103/103 复跑、tag 树 sha 逐字节一致、Release/CI 回读相符），发现 6 中危+9 低危「声称与证据差距」；推荐 ③ruleset 先行、②L4 并行、①apply 以修复 M3/M4 为前置，三项最小验收（含 apply 安全边界与回滚）已交付。 (12/19)
- **T26** [done] 按 qwen4-max 复核报告处置 v0.7.2 的 6 项中危发现并按它的顺序推进：先 GitHub ruleset (12/19)
- **T27** [done] 验证作者手动创建的 GitHub main ruleset（deletion + non_fast_forward，by (12/19)
- **T28** [done] 从此刻起自主推进 Mugendai 主线，最迟 2026-12-22 07:50（Asia/Shanghai）停止并交付 — Mugendai v0.7.4 本地候选完成：5项低危修复+9回归，双Node 118/118，tgz可复现且隔离安装通过；方舟/SCNet-Max临期调用均超时无正文，实测与未验证项已入晨报。 (12/22)
- **T29** [done] 写一份可直接接手并继续推进 Mugendai 的项目交接 handoff，交给新会话按「下一步」继续。 — 已写好可直接交由新会话续做的 Mugendai v0.7.4 待发布交接：五节齐全、路径与行号已核、失败尝试与发布授权边界已写明。 (12/22)
- **T30** [done] 把新机环境上验证 Mugendai 的要求整合成一份完整、可独立执行的中文手册，而不是散落在对话或多份文件里的零散要求。 — 新机验证手册已落盘并通过检查 (12/22)
- **T31** [done] 审核用户回传的三份新机验证文件（VALIDATION-REPORT.md、mgd-l4.json、adapter-con — 新机 L3 证据已核对、落表并修正手册 (12/23)
- **T32** [done] 按最新夜间任务形态（deep sleep）自主推进 Mugendai 主线：先对齐外部进度（GitHub main、Re (12/23)
- **T33** [done] 继续追加一轮夜间任务，继续推进 Mugendai，并把这一轮做得尽可能充分（不是只完成一个小收尾就提前结束）。 — Mugendai v0.8.0 已发布：关闭 L5/L6/L7，实现有边界的 apply 试点，双 Node 136 tests/135 pass/1 skip，CI 四 job 绿；夜班报告已落盘。 (12/23)
- **T34** [done] 按夜间任务形式继续推进 Mugendai：对 v0.8.0 做对抗性复核、先红后修、带回归并走补丁发布线（0.8.1）。 — v0.8.1 已发布：5 条真实缺陷修复（apply 并发 backup 被败方删除、BOM 遮住 patch 首行、file-hash 非磁盘字节、validateManifest 与 validateReport/verify 畸形输入抛异常），8 条新回归 136→144，双 Node 143 pass/1 skip，CI run 51248929114 四 job 绿，tag v0.8.1→e59963b，Release 494021145 / asset 49,085 B sha256 611b9a39…72d5f8，下载回读通过；夜班报告 _analysis/NIGHT-20261223-3.md。
- **T35** [done] 自主推进 Mugendai v0.8.0 之后的主线：对 v0.8.0（含新增 apply 写路径）做独立视角的对抗性复 (12/23)
- **T36** [done] 再开一轮夜间任务（v2）：对 v0.8.1 之后的 apply 生命周期做对抗复核，修真实缺陷并走 0.8.2 补丁发布线。 — v0.8.2 已发布：修 2 缺陷（引号 id 截断导致 apply 误删不同 id 行；名为 home 的 profile 被 plan 指向顶层 patch），补只读 journals 列表；8 条新回归 144→152，双 Node 151 pass/1 skip，CI 51380462010 四 job 绿，tag v0.8.2→c69e06a，Release 494878921 / asset 51,259 B sha256 75a91f16…1bf9d3，下载回读通过；夜班报告 _analysis/NIGHT-20261224.md。
- **T37** [done] 再开一轮夜间任务继续推进 Mugendai v0.8.1 之后的主线：对 v0.8.1 做下一轮对抗性复核，重点是 ap (12/24)
- **T38** [done] 夜间任务形式继续推进 Mugendai v0.8.2 之后的主线（v3）：对恢复/持久性边界做对抗复核并走 0.8.3 发布线。 — v0.8.3 已发布：修 R8（verify 只看哈希、冲突未消失也 pass）与 D1（写入路径 fsync），新 archive 命令；5 条新回归 152→157，双 Node 156 pass/1 skip，CI 51385684674 四 job 绿，tag v0.8.3→ec8ab86，Release 494911499 / asset 52,927 B sha256 076e511f…6fa3a，下载回读通过；夜班报告 _analysis/NIGHT-20261224-2.md。
- **T39** [done] 夜间任务形式继续推进 Mugendai v0.8.2 之后的主线：再做一轮对抗性复核，重点是上轮未改的恢复/持久性边界（ (12/24)
- **T40** [done] 把 Mugendai 的代码许可从 MIT 改成 MITNC-1.0（MIT + NO CLAUDE License，t (12/24)
- **T41** [done] 写一份 Mugendai 当前状态交接文档供新会话直接接手：放 _analysis/handoff/，包含可复制的交接词 (12/24)
- **T42** [done] 在工作区 D:\Zero\projects\mugendai 接着交接文档推进，发布 v0.8.4，把已在 main 的 (12/24)
- **T43** [done] 结合用户提供的 Mugendai 评价，判断项目是走偏了还是产品还不够完善，并对照当前 v0.8.4 的实际状态逐条核对 (12/24)
- **T44** [done] 若方向问题确需法官复核，按系统层《法官机制》走正式链路：准备自包含、只读、中立的法官审阅包，交用户手动粘贴到千问4max (12/24)
- **T45** [done] 按最新夜间任务形态（夜间接力：主动 HANDOFF、额度感知等待、不设周期戳空转；本段用 deep sleep 授权执行 (12/24)
- **T46** [done] 按最新夜间任务形态（夜间接力）继续推进 Mugendai v0.8.5 之后的主线：新会话接力、主动 HANDOFF、额 — 第七轮夜班完成：SCNet-Max 额度复核 7 条诊断主线缺陷 + FlyRouter 文档 6 条摩擦全修，8 条先红回归，双 Node 180 tests/179 pass，CI run 68/70 绿；v0.8.6 候选已推 main（未发版），报告+交接+F103/Q67 已落盘。 (12/24)
- **T47** [done] 继续推进 Mugendai 项目。 — v0.8.6 已发布（delta PASS、公开回读通过），main 到 daf8dbf（代码 ebeb842 的 redact 边界修复，v0.8.7 候选）；双 Node 194/193/1，CI 77 绿；报告/handoff/项目卡已落盘。 (12/25)
- **T48** [done] 从 2026-12-25 交接继续推进 Mugendai：先核对工作区与交接点，再按交接「下一步」第 1 条把 main (12/25)
- **T49** [done] 按最新夜间任务形态起草两段式夜间任务：第一段对话负责定稿第二段对话的提示词。 — 夜间两段式定界完成：第二段规范任务词与细则已交，去重切片=v0.8.7 外部冷启动实证 (12/25)
- **T50** [done] G1 开工快照与去重核对：确认 cwd=D:\Zero\projects\mugendai，读必读文件，存 git/ve (12/25)
- **T51** [done] 按 handoff 接续 C02：定 v1.7 处理 deep-ptc-wiki skill 绝对路径（同源豁免或禁 s — C02 v1.7 同源豁免轮结束：v1.7 预注册/重建/preflight/smoke PASS；pilot 5 格后 P15-C-k0 11 viol→按协议停（P47 4 格 valid）；σ/N 未做；新根因 R15 外部目录+v1.6 遗留，已写 handoff 交 v1.8；closeout PASS。 (12/27)
- **T52** [done] 接着 v0.8.7（main fc8ec16）继续推进 Mugendai 主线：清掉 night10 的遗留文档摩擦，并 (12/28)
- **T53** [done] 从 v0.8.8 发布交接继续：用公开 v0.8.8 Release asset 按 docs/NEW-MACHINE- (12/28)
