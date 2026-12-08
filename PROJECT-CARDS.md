<!-- deep-ptc:project-cards v1 next=R5,F5,Q5,T2 -->
# Project cards

> Maintained by Deep PTC in DeepSeek Harness: edit in a Deep PTC conversation, view 特点卡片 / Project cards.
> User-approved settings guide this project. Features and requirements are records that can be checked and corrected.

## Mugendai 已实现能力
<!-- card id=features kind=features rev=1 updated=2026-12-08T18:59:19.014Z -->

- **F1** 发布物自包含：npm pack 产物装进空目录后 version/doctor/check/probe 均可运行；由 test/pack-install.test.mjs 守护（pack→install→断言全链）。
- **F2** 新克隆可验证：.gitattributes 固定 eol=lf，toy-host 的 archive/old.tgz 夹具入库；clone 后 check 0 issue、npm test 12 pass。
- **F3** 适配层 provenance：probe 的 subject.version 读 package.json，detection.command 记录可复跑调用，不再有硬编码版本。
- **F4** 隔离安装验证 harness：_analysis/isolated/verify-install.mjs，40 项断言覆盖临时 prefix 安装、全局安装 shim、空/缺失/冲突夹具、真实 ~/.dsh 只读重放、卸载。


## Mugendai 待满足需求
<!-- card id=requirements kind=requirements rev=1 updated=2026-12-08T18:59:19.090Z -->

- **Q1** 在 virtual DSH 或真实 DSH 进程内完成一次装/卸验证（当前隔离为临时目录等价隔离）。
- **Q2** GitHub 远端与 CI 实跑一次 windows-latest + Node 22/24 矩阵。
- **Q3** 推进 L2/L3 证据：probe 的 notClaimed/unknowns 与 methodology 的 L0–L4 对齐。
- **Q4** 把作者占位 Mugendai Dev <dev@localhost> 换成真实值。


## Mugendai 项目约定
<!-- card id=mugendai kind=setting category=conventions rev=1 updated=2026-12-08T18:59:38.999Z -->

- **R1** 内核 lib/ 必须是纯 Node、零依赖、无 DSH import，能在任何 Node 22+ 上跑。
- **R2** 适配层 adapters/* 只读配置与探测；可整体删除，删除后内核与 methodology 测试仍必须全绿。
- **R3** 发布物自包含：npm pack 的 tarball 装进空目录后，doctor、check、适配层 probe 必须能独立运行。
- **R4** 真实 ~/.dsh 与真实 ~/.mugendai 只读；任何安装/写入验证只在临时目录或虚拟环境里做。


## Completed tasks / 已完成任务
<!-- card id=tasks kind=tasks rev=1 updated=2026-12-08T18:59:50.196Z -->

- **T1** [done] 接着 handoff 继续 Mugendai：做隔离安装验证（用 virtual DSH 装 .tgz/目录，跑 pro — 隔离安装验证完成并修复 5 个缺陷，v0.4.1 已提交打 tag；12 测试、40 项断言在工作树与新克隆各跑一遍全绿。 (12/09)
