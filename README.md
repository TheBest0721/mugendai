# Mugendai

> **Disclaimer.** Mugendai is an independent open-source project. It is not
> affiliated with, endorsed by, or sponsored by Bushiroad Inc., KADOKAWA, or
> the BanG Dream! franchise. Related names are trademarks of their owners;
> references are nominative and for inspiration only.

Mugendai（無限大）是一个可组合的开发流程内核。v0 只有一个东西：**环境探针**。
它回答一个问题——「这台机器上的 DSH 能不能装、装了会不会坏」。

## 为什么先做探针

不同人的 DSH 装法差别很大：有的只装核心，有的装了几十个插件；有的用 npm 版，
有的用 file: 指向旧目录的 tarball；有的沙箱可用，有的直接失败。先探再装，比装完再猜便宜。

## 快速开始

```bash
node bin/mugendai.mjs doctor                    # 人读摘要
node bin/mugendai.mjs doctor --json             # 机器读
node bin/mugendai.mjs doctor --json --redact    # 脱敏，可外发
node bin/mugendai.mjs feedback --export         # 反馈样本（不含路径/用户名/内容）
node bin/mugendai.mjs l4 --json                 # 外部验证报告（脱敏，可直接回传）
node bin/mugendai.mjs verify-artifact --file mugendai-0.7.4.tgz --expect <sha256>   # 发布件核对
```

退出码：doctor 0 通过 / 2 有告警 / 1 有阻断项；check 0 通过 / 1 有阻断项；l4 0 通过 / 3 工具通过但主机有 P0 / 1 有失败步骤；verify-artifact 0 匹配 / 1 不匹配；用法错误 64，清单读不了 70。

## 安装与自检

发布用的 tarball 是自包含的：`npm pack` 出的 tgz 装进空目录后能独立跑 `doctor`、`check` 和适配层 `probe`。这条由 `test/pack-install.test.mjs` 守护。

```bash
npm pack
npm install --prefix <tmp>/mgd ./mugendai-*.tgz
node <tmp>/mgd/node_modules/mugendai/bin/mugendai.mjs check --json   # 退出 0，issues 为空
```

## 验证

`.github/workflows/ci.yml` 在 Ubuntu 与 Windows 上各跑 Node 22 和 24：语法检查、版本一致性、`check`、全部测试，以及 tarball 装进空目录后的安装链，全部跑在同一个提交上。第二台机器（GitHub runner）的证据与边界见 [docs/L3-EVIDENCE.md](https://github.com/TheBest0721/mugendai/blob/main/docs/L3-EVIDENCE.md)。

L4（外部用户真实使用）尚未完成。包内自带一条命令的报告器，外部用户装好之后运行：

```bash
mugendai l4 --json     # 四步自检，脱敏，可直接贴回 issue
```

四步分别是安装包自检、空 DSH home、本机环境、适配层 probe。判定口径、三条安装通道与回传格式见 [docs/L4-PROTOCOL.md](https://github.com/TheBest0721/mugendai/blob/main/docs/L4-PROTOCOL.md)。

新机（另一台干净机器）上要验证什么、怎么跑、什么算通过、结果记在哪里，统一见 [docs/NEW-MACHINE-VALIDATION.md](https://github.com/TheBest0721/mugendai/blob/main/docs/NEW-MACHINE-VALIDATION.md)。

## 它读什么、不读什么

只读：~/.dsh（profiles / sessions / skills / storages）与自身状态目录。
不读：.credentials.yaml、任何 key、任何会话正文。
不写：不写 profile、不装插件、不发网络请求。
环境变量：MUGENDAI_DSH_VERSION（覆盖宿主版本）、MUGENDAI_FINGERPRINT_SALT（给指纹加盐，默认空）。

## v0 的边界

- 没有插件形态，没有网络上报，没有自动修复；
- 只做探测与导出，不改任何东西；
- 反馈是**手动导出**的 JSON，脱敏后由你决定发给谁。

## 命名

产品名 Mugendai，代码标识 mugendai，口头简称 mgd（不进标识）。

## License

Code: MIT. Methodology docs: CC BY 4.0. Schemas and fixtures: MIT. See LICENSES.md for the path mapping and THIRD_PARTY_NOTICES.md for third-party code (none currently).

## Methodology

The host-agnostic method, conflict schema, toy-host fixture and conformance runner live in methodology/. Start with methodology/METHODOLOGY.md; porting notes are in methodology/PORTING.md. The methodology does not import the kernel or any adapter.

Implementation status: the reference implementation performs detection, report validation, a dry-run `plan` and a read-only `verify` (methodology/PORTING.md §2.2–2.3). `apply` is specified but not implemented.

## DSH adapter

adapters/dsh is an optional read-only probe. It reads profiles, bundles, file: dependencies, patch row ids, sessions and profile backups; it does not install, write a profile or load JavaScript hooks. Run node adapters/dsh/probe.mjs --home <DSH_HOME> [--patch <file>]. The adapter is disposable: deleting it must not change the methodology conformance result.
