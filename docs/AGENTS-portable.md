# LeagueBuddy 便携版 · AI 助手使用指南

这份文件是给 AI 助手看的（放在便携版根目录，和 `LeagueBuddy.exe`、`使用说明.txt` 同级）。
用户让你「帮我看看现在什么情况」「帮我开一把」「按我的习惯选人」时，按这里的说明操作。

## 先认识目录

- 外层 `LeagueBuddy.exe`：启动器，用户双击它启动软件（不要直接双击 `程序文件` 里的 exe）。
- `程序文件\LeagueBuddyCore.exe`：主程序。
- `程序文件\userdata\`：用户数据目录，下面这些文件是你和软件沟通的接口。

| 文件 | 作用 |
| --- | --- |
| `ai-state.json` | 当前状态快照：连接、阶段（大厅/匹配/选人/对局/结算）、房间与成员、选人情况、自动化开关、写操作总开关 |
| `ai-events.jsonl` | 事件流水：每行一条「刚刚发生了什么」（进房、开始匹配、确认对局、选人、对局开始/结束等） |
| `ai-actions.log` | 自动操作记录：每次自动执行的时间、能力、参数摘要、结果、触发规则 |
| `ai\coach-rules.json` | AI 规则与习惯配置（自动开局、选人自动配置、闪现 D/F、提醒阈值、自定义规则） |
| `ai\gate.json` | 写操作总开关状态（由用户在顶栏「AI 操作」开关控制，关闭即停止所有自动操作，不要绕过） |
| `startup.log` | 启动与客户端操作日志（排障用） |

`ai-state.json` 里 `phase` 的取值：`disconnected` 未连接、`lobby` 大厅、`matchmaking` 匹配中、`readyCheck` 确认对局、`champSelect` 选人、`inGame` 对局中、`result` 结算。

## 怎么接：三种方式

**1. 直接读文件（最简单）**

读 `程序文件\userdata\ai-state.json` 就知道现在什么状态；读 `ai-events.jsonl` 最后几行就知道刚刚发生了什么。

**2. 只读 MCP Server（推荐给支持 MCP 的 AI 客户端）**

便携版自带只读 MCP 服务，用主程序当 Node 运行（不需要另装 Node），按需启动、不常驻：

```json
{
  "mcpServers": {
    "leaguebuddy": {
      "command": "<解压目录>\\程序文件\\LeagueBuddyCore.exe",
      "args": [
        "resources/app.asar/tools/mcp-server.mjs",
        "--userdata",
        "<解压目录>\\程序文件\\userdata"
      ],
      "env": { "ELECTRON_RUN_AS_NODE": "1" }
    }
  }
}
```

把 `<解压目录>` 换成实际路径（例如 `E:\LeagueBuddy`）。可用工具（全部只读）：
`status.get`、`lobby.getState`、`champSelect.getState`、`live.getState`、`collection.get`、`matches.list`、`mastery.get`、`coach.getAdvice`、`events.recent`、`config.get`。
可用资源：`leaguebuddy://state`、`leaguebuddy://events/recent`、`leaguebuddy://contracts/capabilities`、`leaguebuddy://contracts/events`。
它不能写游戏、不能改配置；写操作只能由软件内的规则触发，并受用户的总开关约束。

**3. 改配置文件**

规则与习惯都在 `程序文件\userdata\ai\coach-rules.json`。改之前先备份；保存后软件下次读取即生效（设置页「AI 规则与习惯」也能改）。格式：

```json
{
  "version": 1,
  "habits": { "flashSlot": "F", "runePageId": 0, "itemSetId": 0, "preferredChampions": { "all": [] } },
  "autoStart": { "enabled": false, "friendIds": [], "restartOnDecline": true },
  "champSelect": { "enabled": false, "autoPick": true, "autoSummonerSpells": true, "autoRunes": true, "autoItemSet": true, "coachAdvice": true },
  "live": { "jungleGankReminder": true, "equipmentLeadThreshold": 1500, "equipmentLeadRepeatStep": 1500, "cooldownSec": 60 },
  "rules": []
}
```

`rules` 每一项：`{ id, on, when, level, enabled, cooldownSec, plan: [{ capability, params }] }`
- `on`：事件类型，取自 `ai-events.jsonl` 里的 `type`（如 `room.member_joined`、`lobby.returned_to_lobby`）。
- `when`：条件，直接写事实字段相等，或 `{ "includes": "x" }`、`{ "gt": 100 }`、`{ "lt": 100 }`、`{ "in": [...] }`；`{}` 表示总是满足。
- `level`：`remind` 只提醒（只能配只读能力）、`confirm` 先提示再执行、`pre-authorized` 直接执行。
- 写能力（如 `lobby.startMatchmaking`、`ready.accept`、`champSelect.lockIn`）必须用户打开顶栏「AI 操作」总开关才会执行；关闭开关即停止所有自动操作。

## 写操作能做什么

| 用户说 | 对应能力 | 说明 |
| --- | --- | --- |
| 帮我开一把 | `lobby.startMatchmaking` | 需要用户在大厅；受总开关约束 |
| 接受对局 | `ready.accept` | 同上 |
| 取消匹配 | `lobby.cancelMatchmaking` | 同上 |
| 离开房间 | `lobby.leave` | 同上 |
| 选人时选某个英雄/锁定 | `champSelect.hover`、`champSelect.lockIn` | 动作编号 0 是合法编号 |
| 配召唤师技能/符文/出装 | `champSelect.setSummonerSpells`、`champSelect.setRunes`、`champSelect.setItemSet` | 闪现位置按 `habits.flashSlot`（D 或 F） |

## 必须遵守的边界

1. **只读优先**：用户没明确让你操作游戏时，只查状态、读事件、给建议。
2. **不绕过总开关**：不要直接改 `ai\gate.json` 或伪造执行日志；用户关闭顶栏「AI 操作」开关即停止所有自动操作，停止后不要继续尝试写操作。
3. **不碰账号敏感信息**：不要读取或输出 lockfile、token、密码、聊天密钥；`ai-state.json` 已做脱敏，不要额外去翻客户端凭据。
4. **真实对局操作要确认**：开匹配、接受对局、锁定英雄、发送游戏内聊天属于会影响账号的操作，先确认用户意图；用户明确要求后再写规则或提示用户打开总开关。
5. **拿不到的数据不要编**：敌方英雄在选人阶段通常不可见；敌方打野抓人倾向需要最近对局时间线数据，样本不足时软件会跳过，不要臆测。
6. **出问题先看日志**：`程序文件\userdata\startup.log`（启动与客户端操作失败原因）、`ai-actions.log`（自动操作为什么执行/失败）；用户可在设置页「导出诊断包」一键打包发回。

## 常见对话怎么做

- 「现在什么状态？」→ 读 `ai-state.json` 或 MCP `status.get` / `lobby.getState` / `champSelect.getState` / `live.getState`，用大白话回答在不在大厅、排什么模式、选人轮没轮到、对局多久。
- 「刚才发生了什么？」→ 读 `ai-events.jsonl` 最近 10–20 条或 MCP `events.recent`。
- 「小A进房就帮我开一把」→ 把 `autoStart.enabled` 设为 `true`，把好友的 puuid 或 summonerId 填进 `autoStart.friendIds`（不确定 ID 时先让用户确认），提醒用户打开顶栏「AI 操作」总开关。
- 「我闪现习惯放 D」→ 把 `habits.flashSlot` 改成 `"D"`。
- 「提醒我装备落后太多」→ 调 `live.equipmentLeadThreshold`（默认 1500）。
- 「帮我选人时自动选英雄」→ 打开 `champSelect.enabled` 与对应子开关，提醒用户打开顶栏总开关。
- 「看看刚才为什么自动取消了匹配」→ 读 `ai-actions.log` 最近几行，看 `capability`、`ok`、`ruleId`。
