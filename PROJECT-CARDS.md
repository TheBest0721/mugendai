<!-- deep-ptc:project-cards v1 next=R5,F69,Q37,T8 -->
# Project cards

> Maintained by Deep PTC in DeepSeek Harness: edit in a Deep PTC conversation, view 特点卡片 / Project cards.
> User-approved settings guide this project. Features and requirements are records that can be checked and corrected.

## Mugendai 已实现能力
<!-- card id=features kind=features rev=6 updated=2026-12-10T15:49:00.930Z -->

- **F53** 发布物自包含：npm pack 产物装进空目录后 version/doctor/check/probe 均可运行；pack-install 测试覆盖打包→安装→断言全链。
- **F54** 新克隆可验证：.gitattributes 固定 eol=lf，toy-host 夹具入库；clone 后 check 0 issue、50 个测试全绿。
- **F55** 适配层 provenance：probe 的 subject.version 读 package.json，detection.command 可复跑，并支持 --redact 供导出。
- **F56** 隔离安装验证 harness：40 项断言覆盖临时/全局安装、空/缺失/冲突夹具、真实 ~/.dsh 只读重放、卸载。
- **F57** 宿主配置健壮性：BOM、bundles 非数组、dsh-app-boot 版本、--home 指向文件、深层会话、275 字符长路径都不再丢配置或崩溃。
- **F58** 契约与锁：--manifest 以清单所在目录为根；清单非法时不再读取项目外文件；锁版本漂移报 P1；校验失败不覆盖锁。
- **F59** 隐私：脱敏按完整依赖 spec 擦除（含带空格路径），feedback 导出不含凭据；tarball 扫描绝对路径与用户名。
- **F60** 差分验证：doctor 与 probe 在 10 个固定种子上结论一致，并有独立 400 种子模糊脚本。
- **F61** 跨版本/跨形态：Node 22 与 24、含空格+中文路径、全局 shim、原地升级与降级安装全部实跑通过。
- **F62** 发布与 CI：测试发现限定 test/*.test.mjs，CI 增加只读权限、超时、fail-fast 与适配层/方法学语法检查。
- **F63** 可观测性：损坏的 profile 清单显式报告，日志写失败不吞诊断结果，两个工具共享 MUGENDAI_DSH_VERSION 覆盖。
- **F64** 报告聚合：同一 (id, profile) 一条冲突 + affected[] 逐项明细；40×20 报告从 1086KB 降到 131KB，证据不丢。
- **F65** DSH 假设有据可查：docs/DSH-ASSUMPTIONS.md 逐条引用官方 architecture/app-boot/plugin-manager/持久化文档。
- **F66** 证据可信：kind=file-hash 按磁盘字节哈希（可复算），并测试“只改缩进也必须变哈希”。
- **F67** 补丁层可观测：读取 profile 与 home 的 cordis.patch.yml，顶层重复行 id 报 patch-duplicate-row；嵌套 config 的重复不误报。
- **F68** 虚拟 DSH 只读证据：对虚拟实例 home 跑 doctor exit 2（仅 P3 版本未知）与 probe（file-dep-archive、host-version-unknown），4067 个文件前后不变。


## Mugendai 待满足需求
<!-- card id=requirements kind=requirements rev=6 updated=2026-12-10T15:49:00.792Z -->

- **Q30** [done] 虚拟/真实 DSH 侧验证已完成：tgz 装空目录 EXIT=0，check 0 issue，卸载干净；对真实 ~/.dsh 与虚拟实例 home 只读探针，doctor 均 exit 2 仅告警、虚拟 home 4067 文件前后不变。
- **Q31** GitHub 远端与 CI 实跑一次 windows-latest + Node 22/24 矩阵；需要远端地址。
- **Q32** L2（单机零状态安装）已完成；L3（另一台机器）与 L4（外部使用）仍未做。
- **Q33** 作者占位 Mugendai Dev <dev@localhost> 换成真实姓名与邮箱；需要你提供。
- **Q34** [done] probe 大报告已按 (id, profile) 聚合。
- **Q35** [done] methodology 文档已只承诺 detect，附 plan/verify 草案。
- **Q36** bundle 自身的 dsh.bundle.patch 与 --patch 覆盖层仍未解析（安装自带的 bundle 不在 profile node_modules，需宿主侧信息）。


## Mugendai 项目约定
<!-- card id=mugendai kind=setting category=conventions rev=1 updated=2026-12-08T18:59:38.999Z -->

- **R1** 内核 lib/ 必须是纯 Node、零依赖、无 DSH import，能在任何 Node 22+ 上跑。
- **R2** 适配层 adapters/* 只读配置与探测；可整体删除，删除后内核与 methodology 测试仍必须全绿。
- **R3** 发布物自包含：npm pack 的 tarball 装进空目录后，doctor、check、适配层 probe 必须能独立运行。
- **R4** 真实 ~/.dsh 与真实 ~/.mugendai 只读；任何安装/写入验证只在临时目录或虚拟环境里做。


## Completed tasks / 已完成任务
<!-- card id=tasks kind=tasks rev=7 updated=2026-12-09T19:10:29.134Z -->

- **T1** [done] 接着 handoff 继续 Mugendai：做隔离安装验证（用 virtual DSH 装 .tgz/目录，跑 pro — 隔离安装验证完成并修复 5 个缺陷，v0.4.1 已提交打 tag；12 测试、40 项断言在工作树与新克隆各跑一遍全绿。 (12/09)
- **T2** [done] 最严谨模式持续验证 Mugendai：系统跑边界/负向/跨平台/隐私/负载验证，找缺陷、修复、补回归测试，直到 08:0 — 夜间严谨验证完成：v0.4.2，12 类缺陷修复并全部带回归测试；40 测试在 Node 22/24 与新克隆全绿，40 项安装断言 ×2，400 种子差分模糊零分歧，报告与规格记录已落盘。 (12/09)
- **T3** [done] 继续对 Mugendai 做严谨验证，找缺陷并修复。 — 第二轮验证完成：新增 5 个缺陷修复（项目外文件哈希、锁被空写、静默跳过坏清单、env 不一致、日志失败吞报告），45 测试在 Node 22/24 与新克隆全绿，安装链 40/40，模糊 100 种子零分歧，发布 v0.4.3。 (12/09)
- **T4** [done] 实现 Q9：probe 大报告按 profile 聚合，降低报告体积同时保留逐项证据。 — Q9 完成：probe 按 (id, profile) 聚合，逐项明细进 affected[]；40×20 报告 1086KB→131KB、100×20 2713KB→326KB；schema/校验/文档/测试同步，46 测试在 Node 22/24 与新克隆全绿，发布 v0.5.0。 (12/09)
- **T5** [done] 按 B 处理 Q10：降级 PORTING/METHODOLOGY 文档，只承诺已实现的 detect，并补 plan/ — Q10 按 B 处理：PORTING/METHODOLOGY 只承诺 detect，plan/verify 写成 mugendai.plan/1 与 mugendai.verify/1 草案；README 加实现状态；导出面由测试固定；47 测试全绿，发布 v0.5.1。 (12/09)
- **T6** [done] 判断截图里连续的 /deep-ptc-project、/deep-ptc-brief 空白卡片是不是 bug，并给出依据 — 确认截图中的空卡片是 Deep PTC 内部命令行的显示残留：会话日志有 51 条 deep-ptc-project/brief 命令（全部 success），插件本意隐藏、宿主仍渲染出空行。属 DSH/插件层的外观缺陷，不影响 Mugendai 数据；2.8.3 同代码未修。 (12/10)
- **T7** [done] 继续 Mugendai 主线直到 08:00：核对 DSH 实际约定、推进 L2 证据与发布链路，发现问题即修复。 — 主线推进：官方文档核对成 docs/DSH-ASSUMPTIONS.md；修正 file-hash 证据语义；首次实现 profile/home patch 重复检测（修正了嵌套 id 误报）；如实标注 L2；发布 v0.6.0 与 v0.6.1，50 测试在 Node 22/24 与新克隆全绿。 (12/10)
