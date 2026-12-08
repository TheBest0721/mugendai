<!-- deep-ptc:project-cards v1 next=R5,F15,Q11,T2 -->
# Project cards

> Maintained by Deep PTC in DeepSeek Harness: edit in a Deep PTC conversation, view 特点卡片 / Project cards.
> User-approved settings guide this project. Features and requirements are records that can be checked and corrected.

## Mugendai 已实现能力
<!-- card id=features kind=features rev=2 updated=2026-12-08T19:19:36.264Z -->

- **F5** 发布物自包含：npm pack 产物装进空目录后 version/doctor/check/probe 均可运行；pack-install 测试覆盖打包→安装→断言全链。
- **F6** 新克隆可验证：.gitattributes 固定 eol=lf，toy-host 夹具入库；clone 后 check 0 issue、40 个测试全绿。
- **F7** 适配层 provenance：probe 的 subject.version 读 package.json，detection.command 可复跑，并支持 --redact 供导出。
- **F8** 隔离安装验证 harness：40 项断言覆盖临时/全局安装、空/缺失/冲突夹具、真实 ~/.dsh 只读重放、卸载。
- **F9** 宿主配置健壮性：BOM、bundles 非数组、dsh-app-boot 版本、--home 指向文件、深层会话、275 字符长路径都不再丢配置或崩溃。
- **F10** 契约与锁：--manifest 以清单所在目录为根解析哈希与锁；锁版本漂移报 P1；能力策略识别反斜杠与盘符路径。
- **F11** 隐私：脱敏按完整依赖 spec 擦除（含带空格路径），feedback 导出不含凭据；tarball 扫描绝对路径与用户名。
- **F12** 差分验证：doctor 与 probe 在 10 个固定种子上结论一致，并有独立 400 种子模糊脚本。
- **F13** 跨版本/跨形态：Node 22 与 24、含空格+中文路径、全局 shim、原地升级与降级安装全部实跑通过。
- **F14** 发布与 CI：测试发现限定 test/*.test.mjs，CI 增加只读权限、超时、fail-fast 与适配层/方法学语法检查。


## Mugendai 待满足需求
<!-- card id=requirements kind=requirements rev=2 updated=2026-12-08T19:19:36.385Z -->

- **Q5** 在 virtual DSH 或真实 DSH 进程内完成一次装/卸验证（当前为临时目录等价隔离）。
- **Q6** GitHub 远端与 CI 实跑一次 windows-latest + Node 22/24 矩阵。
- **Q7** 推进 L2/L3 证据：probe 的 notClaimed/unknowns 与 methodology 的 L0–L4 对齐。
- **Q8** 把作者占位 Mugendai Dev <dev@localhost> 换成真实值。
- **Q9** 决定 probe 大报告是否按 profile 聚合（40 profiles × 20 缺失依赖会让报告超过 1MB）。
- **Q10** methodology 的 plan/verify 尚未实现，与 PORTING.md §2 的描述对齐或降级文档。


## Mugendai 项目约定
<!-- card id=mugendai kind=setting category=conventions rev=1 updated=2026-12-08T18:59:38.999Z -->

- **R1** 内核 lib/ 必须是纯 Node、零依赖、无 DSH import，能在任何 Node 22+ 上跑。
- **R2** 适配层 adapters/* 只读配置与探测；可整体删除，删除后内核与 methodology 测试仍必须全绿。
- **R3** 发布物自包含：npm pack 的 tarball 装进空目录后，doctor、check、适配层 probe 必须能独立运行。
- **R4** 真实 ~/.dsh 与真实 ~/.mugendai 只读；任何安装/写入验证只在临时目录或虚拟环境里做。


## Completed tasks / 已完成任务
<!-- card id=tasks kind=tasks rev=1 updated=2026-12-08T18:59:50.196Z -->

- **T1** [done] 接着 handoff 继续 Mugendai：做隔离安装验证（用 virtual DSH 装 .tgz/目录，跑 pro — 隔离安装验证完成并修复 5 个缺陷，v0.4.1 已提交打 tag；12 测试、40 项断言在工作树与新克隆各跑一遍全绿。 (12/09)
