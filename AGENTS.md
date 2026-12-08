> 章程：系统层工作区/_analysis\质变原则.md（首行指针，改动前先读）

# Mugendai 项目约定

- 本项目只放可组合内核与适配层；插件源码、实验脚本不放系统层 系统层工作区/。
- 内核（lib/）必须是纯 Node、零依赖、无 DSH import，能在任何 Node 22+ 上跑。
- 适配层（未来 plugin/）只做三件事：注册命令、读配置、调用内核；不得复制内核语义。
- 任何对外名称集中在 docs/brand.json；改名只动这一处。
- 提交前跑 node bin/mugendai.mjs doctor，确认没把环境搞坏。
