# LeagueBuddy AI 化改造执行方案（第一波 · 现在）

> 版本：v1.0 | 日期：2026-12-24
> 依据：《LeagueBuddy AI 化落地说明》（对齐稿，含文档作者四条修正）
> 用途：本方案可直接照着执行；每个任务包可独立派给一个子 Agent，最多 5 个并行。

## 0. 一句话目标

把「现在」这一波的三件实事做完——**字体发虚与界面质感**、**那 10% 问题的诊断包**、**安装包裁剪**，同时把后面 AI 化要用的**能力清单、事件清单和术语表**先在代码里定下来，后续波次直接往上接。

红线不变：不重构现有主流程、不动更新与发版链路、不让 AI 在用户端生成并运行代码、保证 90% 正常用户零回归。

## 1. 名词和概念（口径统一）

以后所有任务包、代码字段、提交信息、对话都用这一套叫法，不混用同义词。

| 名词 | 大白话解释 | 代码/配置里的写法 |
| --- | --- | --- |
| 能力（Capability） | 软件能做的一件具体事，比如「开始匹配」「接受对局」「查战绩」 | 名称 `domain.verb`，如 `lobby.startMatchmaking` |
| 风险等级（risk） | 这件事会不会动游戏或账号，分三档 | `read` 只读、`write` 写（动游戏）、`privileged` 特权（敏感/不可轻易做） |
| 事件（Event） | 游戏或软件里刚刚发生的一件事，只讲事实，不带建议 | 名称 `domain.entity.action`，如 `room.member_joined` |
| 事实（Fact） | 事件里带的具体内容，比如谁进房、领先多少金 | 事件的 `facts` 字段 |
| 触发规则（Trigger Rule） | 「发生什么事、满足什么条件时，按什么动作做」的配置 | 存 JSON；字段 `on` / `when` / `level` / `plan` |
| 动作等级（level） | 规则命中后怎么执行，分三档 | `remind` 只提醒、`confirm` 要确认、`pre-authorized` 已预授权 |
| 状态快照 | 一份写明「此刻是什么情况」的文件，AI 直接读 | `userdata/ai-state.json` |
| 事件流 | 按时间顺序记下「刚刚发生了什么」的流水账 | `userdata/ai-events.jsonl` |
| 能力清单 | 所有能力的总表，也是 AI 和 CLI 共用的说明书 | `core/ai/contracts.js` 里的 `CAPABILITIES` |
| 事件清单 | 所有事件的总表 | `core/ai/contracts.js` 里的 `EVENTS` |
| 术语表 | 本表，保证大家叫法一致 | 本文档 + `core/ai/contracts.js` 里的 `TERMS` |
| 护栏（Gate） | 动游戏之前必须过的一道门：总开关 + 日志 + 一键停止 | 在现有 `electron/send-gate.js` 和 IPC 调用处扩展 |
| 总开关 | 允许 AI/规则操作游戏的开关，默认关闭，用户自己开 | 设置项，只管 AI/规则发起的写操作 |
| 执行日志 | 每次自动操作留一行：什么时候、做了什么、结果、哪条规则触发 | `userdata/ai-actions.log` |
| 一键停止 | 一个按钮停掉所有自动操作 | 界面顶栏/设置，早于写能力全部开放 |
| MCP | 一种让别的 AI 软件接入的统一插头标准；本期不做，以后在能力清单上包一层只读服务 | 后置 |
| 子 Agent | 我派出去的并行干活的 AI，每人只改自己那部分文件 | 本方案第 3 节 |
| 独占写集 | 一个任务包允许改的文件范围，别人不许碰 | 第 3 节每个包列出 |
| 热点文件 | 多人共用的关键文件，只由我统一改，子 Agent 只能提变更请求 | 第 4 节列出 |
| 验收 | 怎么证明这个包做完了、没坏 | 每个包的「验收」 |
| 回滚 | 出问题怎么退回去 | 每个包独立提交，出问题按提交撤回 |
| 预演（dryRun） | 先只显示会做什么、不真做 | 本期不要求全覆盖 |

## 2. 第一波拆成 5 个并行任务包

五个包写集互不重叠，可同时派给 5 个子 Agent；我负责合并、跑测试、构建、打包和回写版本信息。

| 包 | 名称 | 主要改动 | 独占写集（别人不许碰） |
| --- | --- | --- | --- |
| P1 | 字体发虚修复 | 定位原因、统一字体栈与字号、出前后对比 | `src/styles/deck/tokens.css`、`base.css`、新增 `src/styles/deck/typography.css`、`tests/typography.test.js` |
| P2 | 界面质感统一 | 卡片、间距、层级、动效、悬停/按压反馈，逐页收拾 | `src/styles/deck/` 下除 `tokens.css`、`base.css` 外的页面样式文件；`src/components/` 仅限加 class（不改文案、不改逻辑） |
| P3 | 诊断包导出 | 设置页加「导出诊断包」，一键打包发给开发者 | `core/diagnostics.js`、`electron/diagnostics.js`、`electron/main.js`（仅诊断相关）、`electron/preload.js`（仅诊断相关）、新增 `src/components/DiagnosticExport.jsx`、`src/pages/SettingsPage.jsx`（仅插入导出区块）、新增 `tests/diagnostics-export.test.js` |
| P4 | 安装包裁剪 | 去掉用不到的语言包等，量出前后大小 | `tools/package-portable.mjs`、`tests/packaging.test.js`；`package.json` 的 build 配置只提变更请求，由我改 |
| P5 | 契约冻结 | 能力清单、事件清单、术语表落到代码 | 新增 `core/ai/contracts.js`、`tests/ai-contracts.test.js` |

### P1 字体发虚修复

- **目标**：找出高清屏文字发虚的真实原因并修掉，给 100% / 125% / 150% 三档缩放的修复前后截图对比。
- **先排查的四个嫌疑**（按可能性排序，用截图和代码验证，不拍脑袋）：
  1. 微软雅黑没有 600 字重，界面里大量 `font-weight: 600` 是浏览器合成的假粗体，中文最容易发虚；
  2. 存在小数像素字号（如 `10.5px`、`11.5px`），125% 缩放后落在半像素上；
  3. 125% / 150% 非整数系统缩放下的文字渲染；
  4. 文字被 `transform` / 缩放动画影响。
- **做法**：先出一份排查结论和对照图；再改 `tokens.css` / `base.css` 的字体栈和字重档位，必要时新增 `typography.css` 收口；字号统一为整数像素。
- **禁止**：不改页面布局、不改业务逻辑、不动 `battle.css` / `hextech.css`（对局页当前未挂载）。
- **验收**：截图对比可见文字更清晰；`npm test` 通过；不改动其他包的文件。
- **回滚**：该包 1 个提交，`git revert` 即可。

### P2 界面质感统一

- **目标**：按现有 Command Deck 风格把各页面收拾统一——卡片圆角/描边/底色一致、间距成体系、悬停与按压有反馈、过渡自然、滚动条一致、状态变化不突兀。
- **做法**：先盘点主要页面（客户端房间、选人、皮肤、战利品、战绩、每日签到下拉、设置），列出不一致处，再用共享样式类统一；可参考 3 个同类优秀工具的做法，但只借规则不抄代码。
- **禁止**：不改字体声明（`font-family` / `font-size` / `font-weight`，需要改就写进结果交给我转给 P1）；不改文案、不改业务逻辑、不改布局结构；不新增依赖。
- **验收**：主要页面截图前后对比；`npm run build` 通过；`npm test` 通过。
- **回滚**：独立提交，按文件撤回。

### P3 诊断包导出

- **目标**：用户遇到「双击没反应 / 黑屏 / 连不上」时，在设置页点一下就能导出一个压缩包发给我们；用户取消保存时不写文件。
- **压缩包内容**（全部经现有 `redactSensitive` 脱敏）：
  - `环境信息.txt`：版本、系统、缩放、路径、是否管理员等（复用 `collectEnvironment`）；
  - `startup.log`：主程序启动日志（截取最近部分）；
  - `启动器日志.txt`：外层启动器日志（存在才带）；
  - `错误归类.txt`：按 `core/error-catalog.js` 归类的常见问题说明；
  - `客户端日志尾部.txt`：最新一份 LeagueClient 日志最后若干行（存在才带，脱敏）；
  - `状态摘要.json`：当前连接阶段、是否开启自动接受/自动开始等开关（不带账号敏感信息）。
- **技术**：主进程用 `dialog.showSaveDialog` 让用户选保存位置；用 `archiver`（依赖树里已有 5.3.2，固定版本写进 `package.json`，由我改）打 zip；新增 IPC 和 preload 暴露；设置页放按钮和结果提示。
- **验收**：模拟点击能生成 zip 且内容齐全；取消保存不产生文件；单测覆盖脱敏与内容清单；`npm run build`、`npm test` 通过。
- **回滚**：独立提交；`main.js` / `preload.js` 改动单独一处，便于撤回。

### P4 安装包裁剪

- **目标**：在不影响功能的前提下把安装包变小，并量出前后大小。
- **已发现的可裁项**：`locales` 里有 55 个语言包（未压缩约 41 MB），只需保留 `zh-CN`、`en-US`；`LICENSES.chromium.html` 约 9 MB（法律文件，先保留，是否处理交给我定）。
- **做法**：在 `package.json` 的 build 配置加 `electronLanguages: ["zh-CN", "en-US"]`（提变更请求由我改）；检查 `tools/package-portable.mjs` 与 `tests/packaging.test.js`，补上「语言包只保留两种」和「语音模型 dll 仍在」的守护测试。
- **禁止**：不删语音模型相关 dll；不改打包时间戳与 zip 重排规则；不发布、不上传。
- **验收**：`npm test` 通过；我重新打包后 zip 明显变小且程序能启动。
- **回滚**：撤回 build 配置和工具改动。

### P5 契约冻结

- **目标**：把后面 AI 化要用的三样东西先写进代码，派发后续子 Agent 前就有统一口径。
- **内容**：
  - `CAPABILITIES`：从现有功能整理第一批能力，每项含 `name`、`title`、`summary`、`risk`（`read`/`write`/`privileged`）、`input`、`output`。第一批覆盖：查状态、查库存、查战绩、查熟练度、开始匹配、取消匹配、接受对局、离开房间、选人预选、选人锁定、设置召唤师技能、设置符文、发提醒。
  - `EVENTS`：第一批事件，每项含 `type`、`title`、`facts` 字段说明。覆盖：连接建立/断开、进房/离房、开始匹配/取消匹配、确认对局出现/接受/拒绝、回到大厅、进入选人、轮到我选人、锁定英雄、进入对局、识别到敌方打野、装备价值差变化、对局结束、启动失败。
  - `TERMS`：第 1 节术语表的代码版。
  - 明确两组等级分开：`RISK_LEVELS = ['read','write','privileged']`、`RULE_LEVELS = ['remind','confirm','pre-authorized']`。
- **禁止**：不改任何现有文件；不接 IPC、不接界面、不写规则引擎（那是第二波）。
- **验收**：新增单测校验名称唯一、字段齐全、两组等级不混用；`npm test` 通过。

## 3. 并行执行规则（最多 5 个子 Agent）

1. **一次最多 5 个**，每个任务包对应一个子 Agent；每个 Agent 只在自己独占写集里改文件。
2. **需要改写集外的文件**：不直接改，写进结果里的「变更请求」，由我统一改。
3. **热点文件只由我改**：`package.json`、`package-lock.json`、`AGENTS.md`、`README.md`、`docs/使用说明.txt`、`demo/demo-data.json`、`src/mock.js`、`release/`、`site/`、版本号和发版相关脚本。
4. **每个 Agent 的交付**：说明改了什么、为什么；列出改动文件；跑了哪些测试；没验证到的点直说；提交到 `main` 的独立提交（前缀 `[P1]`～`[P5]`），不 push、不发布、不打包。
5. **不并行做的事**：`npm run pack` 和 `release:current` 会占用 `release/`，只由我在合并后统一跑；完整 `npm test` 也由我在合并后统一跑一遍。
6. **合并顺序**：P5 契约 → P1 字体 → P2 界面 → P3 诊断 → P4 裁剪；每合一个我跑对应测试，全部合并后跑全量测试、构建、打包、覆盖测试版。
7. **回滚**：每包独立提交，出问题按提交撤回；包之间没有互相依赖的代码，P2 不依赖 P1 的新令牌。

## 4. 我（集成方）这一轮要做的事

- 冻结口径：本方案 + `core/ai/contracts.js` 的内容由我审一遍，子 Agent 不得自造名词。
- 应用热点文件变更：`package.json` 加 `archiver` 依赖、加 `electronLanguages`；版本号递增到 **1.1.60**，同步 `README.md`、`docs/使用说明.txt`、`demo/demo-data.json`、`src/mock.js`、`AGENTS.md`。
- 合并后跑 `npm test`、`npm run build`、`npm run pack`、`npm run release:current`，核对测试版产物并回填 `AGENTS.md` 的产物信息。
- 收集 P1/P2 的截图对比，整理给你看效果。

## 5. 后续波次（本轮不做，先记着）

| 波次 | 内容 | 前置 |
| --- | --- | --- |
| 第二波 | 状态快照 `ai-state.json` + 事件记录 `ai-events.jsonl` + `cli/lol.js status --json` 等查询命令 + 总开关/执行日志/一键停止 | 本波 P5 契约 |
| 第三波 | 规则配置（`remind` / `confirm` / `pre-authorized`）+ 四个样板场景：小A进房自动开局与重开、选人自动配英雄/技能/符文/出装、教练建议、打野抓人倾向与装备差提醒 | 第二波 |
| 第四波 | 只读 MCP Server（Tools + Resources，按需启动，非常驻进程）、操作记录回看、按真实反馈修那 10% 的根因 | 第三波 |

## 6. 第一波完成的标准

- 字体发虚有前后对比截图，主要页面文字清晰；界面质感各页面统一，`npm run build` 通过。
- 设置页能一键导出诊断包，内容齐全、已脱敏，取消不写文件。
- 安装包比 1.1.59 明显变小，主流程测试全过，测试版能正常启动使用。
- `core/ai/contracts.js` 里有能力清单、事件清单、术语表，两组等级分开命名，有单测守护。
- `AGENTS.md` 版本表和产物信息已更新到新版本。
