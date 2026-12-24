# LeagueBuddy AI 化改造后续阶段计划

> 版本：v1.0 | 日期：2026-12-24
> 前置：第一波（1.1.60）已完成——字体发虚与界面质感、诊断包导出、安装包裁剪、`core/ai/contracts.js` 契约冻结。
> 规则：每阶段最多 5 个子 Agent 并行；每个 Agent 只改独占文件；`package.json`、`AGENTS.md`、`README.md`、版本号、打包发版由集成方统一改；`electron/main.js`、`electron/preload.js` 的接线由集成方统一做，子 Agent 新建独立服务模块。

## 总览

| 阶段 | 目标 | 并行 Agent | 用户能感受到什么 |
| --- | --- | --- | --- |
| 第二波（AI 能看见、能停） | 状态快照 + 事件流水 + 护栏（总开关、执行日志、一键停止）+ 查询命令 | 3 个 + 集成方接线 | 设置里多一个「允许 AI/规则操作游戏」总开关（默认关）和一个「一键停止」；AI 能说清现在在组队、选人还是对局，刚发生了什么 |
| 第三波（规则与场景） | 规则配置 + 四个样板场景：自动开局、选人自动配置与教练建议、打野抓人倾向、装备差提醒 + 设置界面 | 5 个 | 设置里能勾选/调整规则；小A进房自动开一把、有人没接受自动重开、选人自动配英雄技能符文出装、局内收到教练/打野/装备差提醒 |
| 第四波（MCP 与打磨） | 只读 MCP Server、操作记录回看、按真实反馈修那 10% 根因、界面观感二次打磨 | 4 个 | 别的 AI 助手也能接入查数和订阅事件；能看到刚才为什么自动做了某件事；高频启动故障逐步收敛 |

## 第二波：AI 能看见、能停

依赖：第一波的 `core/ai/contracts.js`。三个 Agent 并行，集成方最后统一接 `main.js` / `preload.js` 和设置项。

| Agent | 任务 | 独占写集 | 目标与验收 |
| --- | --- | --- | --- |
| A2-1 | 状态快照 | 新增 `core/ai/state.js`、`cli/lol.js`（只加查询子命令）、新增 `tests/ai-state.test.js` | 把连接、阶段（大厅/匹配/确认/选人/对局/结算）、房间与成员、选人状态、对局摘要、自动化开关写成 `userdata/ai-state.json`；`cli/lol.js state --json` 可查；验收：单测覆盖各阶段快照、字段来自契约、脱敏 |
| A2-2 | 事件流水 | 新增 `core/ai/event-log.js`、`electron/client-service.js`（只加事件上报）、`electron/in-game-service.js`（只加事件上报）、新增 `tests/ai-event-log.test.js` | 状态变化时按 `EVENTS` 清单追加写 `userdata/ai-events.jsonl`（每行一条，带时间/类型/事实/追踪号），按大小滚动；验收：单测覆盖事件写入、滚动、与契约 type 一致 |
| A2-3 | 护栏三件套 | 新增 `core/ai/gate.js`、新增 `electron/ai-service.js`、新增 `src/components/AiGateControl.jsx`、`src/styles/deck/ai-control.css`、新增 `tests/ai-gate.test.js` | 写能力总开关（默认关，只管 AI/规则发起的写操作，不影响现有自动接受/自动开始等单独开关）；每次自动执行写一行 `userdata/ai-actions.log`（时间、能力、参数摘要、结果、触发规则）；一键停止按钮（先于写能力全部开放）；验收：总开关关闭时写能力被拦、日志格式正确、停止后全部自动操作停住 |

集成方收尾：把 `ai-service.js` 接入 `main.js` / `preload.js`，设置项落盘，合并后跑全量测试、构建、打包 1.1.61。

## 第三波：规则与场景

依赖：第二波的状态快照、事件流水、护栏。5 个 Agent 并行。

| Agent | 任务 | 独占写集 | 目标与验收 |
| --- | --- | --- | --- |
| A3-1 | 规则引擎与配置 | 新增 `core/ai/rules.js`、`core/ai/config-store.js`、新增 `tests/ai-rules.test.js` | 读 `userdata/ai/coach-rules.json`，按 `on` / `when` / `level` / `plan` 匹配事件并调用能力；`level` 只用 `remind` / `confirm` / `pre-authorized`；配置带版本、校验、自动备份、一键还原；不执行任意代码；验收：单测覆盖触发、条件、冷却、禁用、配置损坏回退 |
| A3-2 | 自动开局场景 | 新增 `core/ai/scenarios/auto-start.js`、新增 `tests/ai-auto-start.test.js` | 「小A进房就开一把」：`room.member_joined` → `lobby.startMatchmaking`；有人没接受回大厅 → `lobby.returned_to_lobby` → 自动重开 + 自动接受；验收：单测覆盖首次确认后记住、拒绝后重开、手动停止后不再触发 |
| A3-3 | 选人自动配置与教练建议 | 新增 `core/ai/scenarios/champ-select.js`、新增 `core/ai/champ-config.js`、新增 `tests/ai-champ-config.test.js` | 按阵容、英雄熟练度、OP.GG 胜率克制选英雄并锁定；设置召唤师技能（读用户习惯决定闪现放 D 还是 F）、符文页、出装方案；`coach.getAdvice` 给出对线优劣与稳健/激进建议；验收：单测覆盖 D/F 习惯、技能/符文/出装参数、锁定动作编号 0 合法 |
| A3-4 | 局内提醒场景 | 新增 `core/ai/scenarios/live-remind.js`、新增 `tests/ai-live-remind.test.js` | 识别敌方打野后调用阿卡丽打野分析（`core/vendor/akari/analysis.js` 的前期抓人数据）生成开局提醒；装备价值差超过阈值提醒谨慎，带冷却和去重；验收：单测覆盖抓人倾向提取、装备差阈值与冷却、重复事件不刷屏 |
| A3-5 | 设置界面 | 新增 `src/components/AiRulesPanel.jsx`、新增 `src/styles/deck/ai-rules.css`、`src/pages/SettingsPage.jsx`（只插入规则区块）、`src/mock.js`（只加 mock）、新增 `tests/ai-rules-ui.test.js` | 规则开关、阈值、闪现 D/F 习惯、最近操作记录入口；普通用户不改文件即可调整；验收：静态断言 + 构建通过，mock 下可交互 |

集成方收尾：接 `main.js` / `preload.js` 与设置持久化，合并后全量测试、构建、打包 1.1.62，按真实客户端把四个场景跑一遍。

## 第四波：MCP 与打磨

依赖：第三波规则场景稳定。

| Agent | 任务 | 独占写集 | 目标与验收 |
| --- | --- | --- | --- |
| A4-1 | 只读 MCP Server | 新增 `tools/mcp-server.mjs`、新增 `tests/mcp-server.test.js` | 基于 `core/ai/contracts.js` 的只读能力暴露 Tools + Resources，按需启动（stdio，非常驻进程），支持读状态/事件/战绩/库存；验收：协议握手、工具列表与契约一致、只读能力可调用 |
| A4-2 | 操作记录回看 | 新增 `src/components/AiActionLog.jsx`、`src/styles/deck/ai-actions.css`、`src/pages/SettingsPage.jsx`（插入入口）、新增 `tests/ai-action-log.test.js` | 在设置里看最近自动操作记录（时间、做了什么、结果、哪条规则触发），支持清空；验收：静态断言 + 构建通过 |
| A4-3 | 10% 启动故障根因修复 | 按实际反馈分配：`core/error-catalog.js`、`electron/main.js`（仅启动诊断相关）、新增 `tests/startup-diagnostics.test.js` | 汇总真实用户诊断包里的高频故障（启动无窗口、黑屏、连不上），补错误归类与解决步骤，修高频根因；验收：每个修复对应一个可复现用例或日志证据 |
| A4-4 | 界面与字体二次打磨 | `src/styles/deck/` 下页面样式、`src/components/` 仅加 class、新增 `tests/ui-polish-round2.test.js` | 基于真实 125% 屏幕截图对比，处理剩余观感问题（层级、密度、日间模式）；验收：前后截图对比 + 构建通过 |

集成方收尾：合并、全量测试、构建、打包 1.1.63；用桌面测试版实际打开验证 MCP 与记录面板。

## 执行约定（每个阶段都适用）

1. 每个 Agent 开工前先读 `docs/AI化改造-执行方案-第一波.md` 的术语表和 `core/ai/contracts.js`，名称口径以契约为准，不自造名词。
2. 每包独立提交（前缀 `[A2-1]` 等）、独立验收、独立回滚；不 push、不打包、不发版。
3. 需要改写集外文件时只提变更请求，由集成方统一处理。
4. 每阶段结束后集成方跑 `npm test`、`npm run build`、`npm run pack`、`npm run release:current`，更新 `AGENTS.md` 版本表与产物信息。
