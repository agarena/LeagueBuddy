# LeagueBuddy 只读 MCP Server（A4-1）

本文件说明如何启动 `tools/mcp-server.mjs`、如何配置给别的 AI 助手（MCP 客户端），以及它暴露的工具、资源和只读边界。

## 1. 定位

- 按需启动的本地 MCP Server，走 **stdio**，不常驻、不监听端口、不新增依赖（纯 Node 内置模块）。
- 工具与资源全部来自 `core/ai/contracts.js` 的能力清单、事件清单与状态快照约定，名称口径以契约为准。
- **只读**：只暴露 `risk === 'read'` 且没有副作用的能力，不暴露任何 `write` / `privileged` 能力，也不写游戏、不改配置、不发起网络请求。

## 2. 启动方式

在仓库根目录执行：

```bash
node tools/mcp-server.mjs --userdata "<LeagueBuddy 的 userdata 目录>"
```

`userdata` 目录通常包含：

| 文件 | 用途 |
| --- | --- |
| `ai-state.json` | 状态快照（`core/ai/state.js` 写出） |
| `ai-events.jsonl`（含 `.1` / `.2` 滚动文件） | 事件流水（`core/ai/event-log.js` 写出） |
| `ai/coach-rules.json` | 规则配置（`core/ai/config-store.js` 管理） |
| `data/opgg-kr-*.json` | 本地 OP.GG 缓存（`coach.getAdvice` 只读使用） |
| `db/`、`cache/` | 战绩库与缓存（`matches.list` / `collection.get` / `mastery.get` 使用） |

目录来源优先级：

1. 命令行参数 `--userdata <dir>`
2. 环境变量 `LEAGUEBUDDY_USERDATA`
3. 都不给时沿用 `core/ai/state.js` 的 `resolveStateFile` 自动探测（便携目录 `程序文件/userdata`、`release/current/.../userdata`、`.dev-userdata`、`%APPDATA%/LeagueBuddy` 等），并优先选含 `ai-events.jsonl` 或 `ai/coach-rules.json` 的目录

`--help` 会把用法打到 stderr。

日志只写 **stderr**（前缀 `[leaguebuddy-mcp]`），**stdout 只输出 JSON-RPC 协议消息**。stdin 关闭后进程以退出码 0 结束。

## 3. 协议与 framing

- JSON-RPC 2.0，MCP stdio 传输。
- **输入同时兼容两种 framing**，按第一条消息自动识别：
  - 按行分隔 JSON（MCP 标准 stdio，默认/常见客户端）；
  - LSP 风格 `Content-Length: <字节数>\r\n\r\n<body>`（部分旧客户端）。
- **输出沿用客户端第一条消息使用的 framing**（按行 JSON 回复 `...\n`，Content-Length 回复带长度头的消息）。
- 已实现方法：`initialize`、`notifications/initialized`（忽略）、`ping`、`tools/list`、`tools/call`、`resources/list`、`resources/templates/list`、`resources/read`、`logging/setLevel`（忽略）。
- `initialize` 返回 `protocolVersion`（客户端请求的 `2025-06-18` / `2025-03-26` / `2024-11-05` 原样回显，其余回退 `2024-11-05`）、`capabilities.tools`、`capabilities.resources`、`serverInfo`（`name: "leaguebuddy-mcp"`、`version` 取 `package.json`）。
- 错误码：`-32700` 解析错误、`-32600` 无效请求、`-32601` 未知方法、`-32602` 参数错误 / 未知工具、`-32002` 未知资源、`-32603` 内部错误。单个请求出错只返回错误响应，进程不退出；工具执行期错误（如未连接客户端）返回 `result.isError: true`。

## 4. 给 AI 客户端的配置示例

把 `<仓库绝对路径>` 换成 `D:/projects/tools/LeagueBuddy`（Windows 路径请使用双反斜杠或正斜杠），`<userdata>` 换成实际目录。

通用 `mcpServers` 配置（Claude Desktop、Cursor、Cherry Studio、Cline 等常见客户端通用格式）：

```json
{
  "mcpServers": {
    "leaguebuddy": {
      "command": "node",
      "args": [
        "D:/projects/tools/LeagueBuddy/tools/mcp-server.mjs",
        "--userdata",
        "D:/projects/tools/LeagueBuddy/release/current/LeagueBuddy/程序文件/userdata"
      ]
    }
  }
}
```

如果客户端支持 `env`，也可以不写 `--userdata`：

```json
{
  "mcpServers": {
    "leaguebuddy": {
      "command": "node",
      "args": ["D:/projects/tools/LeagueBuddy/tools/mcp-server.mjs"],
      "env": {
        "LEAGUEBUDDY_USERDATA": "D:/projects/tools/LeagueBuddy/release/current/LeagueBuddy/程序文件/userdata"
      }
    }
  }
}
```

命令行手工冒烟（按行 JSON）：

```bash
printf '%s\n' '{"jsonrpc":"2.0","id":1,"method":"initialize","params":{"protocolVersion":"2025-06-18","capabilities":{},"clientInfo":{"name":"cli","version":"1"}}}' '{"jsonrpc":"2.0","id":2,"method":"tools/list"}' | node tools/mcp-server.mjs --userdata "<userdata>"
```

## 5. 工具清单（Tools）

`tools/list` 共返回 10 个工具：8 个来自契约的只读能力 + 2 个本地只读扩展。每个工具都带 `description`、`inputSchema`（JSON Schema，`required` 按契约标注）和只读注解 `annotations.readOnlyHint = true`。

### 5.1 契约只读能力（`risk === 'read'`，排除 `notify.send`）

| 工具名 | 说明 | 输入参数 | 数据来源 |
| --- | --- | --- | --- |
| `status.get` | 查询连接状态与召唤师信息 | `force?: boolean` | 优先 `ai-state.json` 的 `connection`；文件不存在回退 `core.status()` |
| `lobby.getState` | 查询房间 / 组队状态 | 无 | `ai-state.json` 的 `lobby`；缺失回退 `core.status()` 生成的快照 |
| `champSelect.getState` | 查询选人状态 | 无 | `ai-state.json` 的 `champSelect`；缺失同上 |
| `live.getState` | 查询局内状态摘要 | 无 | `ai-state.json` 的 `live`；缺失同上 |
| `collection.get` | 查询藏品（英雄 / 皮肤 / 统计） | `force?: boolean` | `core.getCollection`（经 `userdata/cache` 配置） |
| `matches.list` | 查询本地战绩摘要列表 | `mode?: "all"\|"ranked"\|"aram"\|"normal"`、`count?: number`、`queue?: number` | `core.matchesGames`（经 `userdata/db` 配置） |
| `mastery.get` | 查询常用英雄榜与熟练度 | `limit?: number`、`force?: boolean` | `core.getTopChampions` |
| `coach.getAdvice` | 生成选人教练建议文案（不发言） | `championId?: number`（缺省取快照中敌方已选英雄） | `core/in-game/suggestion.js` + 本地 OP.GG 缓存（**不联网**，无缓存时返回“暂无韩服数据”） |

`notify.send` 虽然在契约里标为 `read`，但会向用户弹提示/闪窗，有副作用，**不暴露**。

### 5.2 本地只读扩展（不在契约能力清单内）

| 工具名 | 说明 | 输入参数 | 数据来源 |
| --- | --- | --- | --- |
| `events.recent` | 读取最近事件流水 | `limit?: number`（默认 20，范围 1-200）、`type?: string`（事件类型过滤） | `ai-events.jsonl` 及 `.1` / `.2` 滚动文件，坏行跳过 |
| `config.get` | 读取规则配置 | 无 | `ai/coach-rules.json`，用 `core/ai/config-store.js` 的 `validateConfig` 纯校验后返回 `{ status, config, errors }`；**不写回、不修复、不生成备份** |

工具调用结果统一为 `content: [{ type: "text", text: JSON.stringify(payload) }]` 加 `structuredContent`（同 payload）。`matches.list` 的对局条目做了摘要裁剪（`gameId`、`creation`、`duration`、`queueId`、`win`、`championId`、`gameMode`、`position`、`kills`、`deaths`、`assists`、`kda`）。

## 6. 资源清单（Resources）

| URI | 名称 | 内容 |
| --- | --- | --- |
| `leaguebuddy://state` | `current_state` | 当前状态快照 `{ snapshotAvailable, snapshotFile, snapshot, readError?, notice? }`；文件缺失时回退 `core.status()` 并带 `notice` |
| `leaguebuddy://events/recent` | `recent_events` | 最近 100 条事件 `{ file, count, events }` |
| `leaguebuddy://contracts/capabilities` | `capabilities` | 完整 `CAPABILITIES` 契约 + 当前暴露的只读工具、被排除的只读能力、本地工具 |
| `leaguebuddy://contracts/events` | `events` | 完整 `EVENTS` 契约（类型、标题、facts 说明） |

所有资源 `mimeType` 为 `application/json`，`resources/read` 返回 `contents: [{ uri, mimeType, text }]`。

## 7. 只读边界

- **不暴露写 / 特权能力**：`lobby.startMatchmaking`、`lobby.cancelMatchmaking`、`lobby.leave`、`ready.accept`、`ready.decline`、`champSelect.hover`、`champSelect.lockIn`、`champSelect.setSummonerSpells`、`champSelect.setRunes`、`champSelect.setItemSet`（`write`）与 `chat.sendInGame`（`privileged`）都不在 `tools/list` 里；直接 `tools/call` 它们返回 `-32602 未知工具`。`notify.send` 虽有副作用也被排除。
- **不写文件**：`config.get` 对损坏配置只做内存回退，不修复、不备份；状态与事件只读；核心层只调用读函数（`status` / `getCollection` / `matchesGames` / `getTopChampions`）。
- **不碰游戏**：不调用任何 LCU 写接口，不发送聊天，不模拟按键。
- **不联网**：`coach.getAdvice` 只读本地 OP.GG 缓存文件（`userdata/data/opgg-kr-*.json`），缓存缺失时返回“暂无韩服数据”，不发起网络请求。
- **无状态、不常驻**：客户端启动时才起进程，stdin 关闭即退出；不监听端口，不保留后台任务。

## 8. 测试

```bash
node --test tests/mcp-server.test.js
```

测试用 `node:test` + `child_process.spawn` 起真实服务进程，覆盖：

- `initialize`（Content-Length 与按行 JSON 两种 framing）、`notifications/initialized`、`ping`；
- `tools/list`：只含只读能力、排除 `notify.send` 与写/特权能力、每个工具都有 `inputSchema`；
- `tools/call`：用临时 userdata 写入 `ai-state.json`、`ai-events.jsonl`、`ai/coach-rules.json`，验证 `status.get` / `lobby.getState` / `champSelect.getState` / `live.getState` / `events.recent` / `config.get`，以及损坏配置不被改写；
- `matches.list` 走 core 本地战绩库、`collection.get` 不可用时返回 `isError`；
- 状态文件缺失时回退 `core.status()`；`LEAGUEBUDDY_USERDATA` 环境变量生效；
- `resources/list` 与 4 个资源的 `resources/read`、未知资源 `-32002`；
- 未知方法 `-32601`、未知工具 / 参数错误 `-32602`、畸形 JSON `-32700` 后进程仍可响应 `ping`；
- 关闭 stdin 后退出码为 0。

## 9. 集成方待办（不在 A4-1 写集内）

- 在 `package.json` 增加脚本（建议）：

```json
"mcp": "node tools/mcp-server.mjs"
```

- 如需随安装包分发 MCP Server，打包配置需额外包含 `tools/mcp-server.mjs` 以及它引用的 `core/ai/contracts.js`、`core/ai/state.js`、`core/ai/event-log.js`、`core/ai/config-store.js`、`core/index.js` 等（当前便携版是否包含这些文件未验证）。
- 若希望用户桌面版直接以「当前 userdata」启动，可在界面或说明里给出上述 `mcpServers` 配置片段，并填入 `release/current/LeagueBuddy/程序文件/userdata`。
