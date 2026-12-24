'use strict'

// AI 化契约（第一批）：能力清单、事件清单与术语表。
// 纯数据模块，无副作用；不接 IPC、不接界面、不写规则引擎。
// 口径：Capability.risk（read / write / privileged）与 Trigger Rule.level（remind / confirm / pre-authorized）
// 是两套独立等级，字段名和取值都不混用。

const RISK_LEVELS = Object.freeze(['read', 'write', 'privileged'])
const RULE_LEVELS = Object.freeze(['remind', 'confirm', 'pre-authorized'])

const FIELD_TYPES = Object.freeze([
  'string',
  'number',
  'boolean',
  'object',
  'array',
  'string[]',
  'number[]',
  'object[]',
])

// 能力名：domain.verb，domain 与 verb 均为小写开头的驼峰，如 lobby.startMatchmaking
const CAPABILITY_NAME_PATTERN = /^[a-z][A-Za-z]*\.[a-z][A-Za-z0-9]*$/
// 事件类型：domain.action，domain 为小写开头驼峰（如 champSelect），action 为小写蛇形，如 room.member_joined
const EVENT_TYPE_PATTERN = /^[a-z][A-Za-z]*(\.[a-z][a-z0-9_]*)+$/

function field(type, required, desc) {
  return Object.freeze({ type, required: !!required, desc })
}

function fact(type, desc) {
  return Object.freeze({ type, desc })
}

function actionOutput() {
  return {
    ok: field('boolean', true, '操作是否成功'),
    type: field('string', false, '操作类型标识，如 queue:start'),
    error: field('string', false, '失败原因'),
    outcomes: field('object[]', false, '逐步请求结果 { method, path, status, ok }'),
  }
}

function freezeCapability(item) {
  return Object.freeze({
    ...item,
    input: Object.freeze({ ...item.input }),
    output: Object.freeze({ ...item.output }),
  })
}

function freezeEvent(item) {
  return Object.freeze({ ...item, facts: Object.freeze({ ...item.facts }) })
}

const CAPABILITY_LIST = [
  {
    name: 'status.get',
    title: '查询连接状态',
    summary: '读取客户端连接状态与当前召唤师信息；未连接时返回原因与是否需要管理员权限。只读，对应 core.status 与 CLI status。',
    risk: 'read',
    input: {
      force: field('boolean', false, '忽略缓存重新探测客户端连接'),
    },
    output: {
      connected: field('boolean', true, '是否已连接客户端'),
      port: field('number', false, 'LCU 端口'),
      source: field('string', false, '凭据来源，如 client-log / lockfile / process'),
      summoner: field('object', false, '召唤师信息 { summonerId, puuid, gameName, tagLine, level }'),
      reason: field('string', false, '未连接时的原因说明'),
      needsElevation: field('boolean', false, '是否因权限不足读不到凭据'),
    },
  },
  {
    name: 'collection.get',
    title: '查询藏品',
    summary: '读取当前账号拥有的英雄与皮肤清单及统计。只读，对应 core.getCollection 与 CLI collection。',
    risk: 'read',
    input: {
      force: field('boolean', false, '忽略缓存重新拉取'),
    },
    output: {
      summoner: field('object', true, '召唤师信息 { gameName, tagLine, level, rp }'),
      stats: field('object', true, '藏品统计 { championOwned, championTotal, skinOwned, skinTotal }'),
      champions: field('object[]', true, '每个英雄 { id, name, owned, ownedSkinCount, totalSkinCount, skins }'),
    },
  },
  {
    name: 'matches.list',
    title: '查询战绩列表',
    summary: '读取本地战绩库中的最近对局摘要，可按模式与队列过滤。只读，对应 core.matchesGames 与 CLI stats。',
    risk: 'read',
    input: {
      mode: field('string', false, "范围：'all' | 'ranked' | 'aram' | 'normal'，默认 'all'"),
      count: field('number', false, '最多返回场数，默认 300'),
      queue: field('number', false, '按队列 ID 过滤'),
    },
    output: {
      games: field('object[]', true, '对局摘要列表 { gameId, creation, duration, queueId, win }'),
      mode: field('string', true, '实际使用的范围'),
      storedCount: field('number', true, '本地库总场数'),
      filteredTotal: field('number', true, '过滤后总场数'),
    },
  },
  {
    name: 'mastery.get',
    title: '查询英雄熟练度',
    summary: '读取常用英雄榜：成就等级、成就点数、近期场次与胜率。只读，对应 core.getTopChampions（数据来自 usage 与藏品）。',
    risk: 'read',
    input: {
      limit: field('number', false, '返回条数，默认 20'),
      force: field('boolean', false, '忽略缓存重新计算'),
    },
    output: {
      champions: field(
        'object[]',
        true,
        '英雄列表 { rank, championId, championName, masteryLevel, masteryPoints, games, winRate, ownedSkinCount }'
      ),
    },
  },
  {
    name: 'lobby.getState',
    title: '查询房间状态',
    summary: '读取当前房间/组队状态：成员、队长、队列与准备情况。只读，对应 client:getState 的 lobby 部分。',
    risk: 'read',
    input: {},
    output: {
      exists: field('boolean', true, '当前是否在房间内'),
      lobbyId: field('string', false, '房间标识'),
      queueId: field('number', false, '队列 ID'),
      queueName: field('string', false, '队列名称'),
      isLeader: field('boolean', false, '自己是否为队长'),
      canStartActivity: field('boolean', false, '当前是否可以开始匹配/开始'),
      localReady: field('boolean', false, '自己是否已准备'),
      members: field('object[]', false, '成员列表 { summonerId, puuid, name, isSelf, isLeader, ready }'),
    },
  },
  {
    name: 'champSelect.getState',
    title: '查询选人状态',
    summary: '读取当前选人会话：双方阵容、本地玩家格子、当前行动与倒计时。只读，对应 parseChampSelectState 与 client:getState 的 champSelect 部分。',
    risk: 'read',
    input: {},
    output: {
      active: field('boolean', true, '是否处于选人阶段'),
      phase: field('string', false, '游戏流程阶段'),
      queueId: field('number', false, '队列 ID'),
      gameMode: field('string', false, '游戏模式'),
      side: field('string', false, "阵营：'blue' | 'red' | 'unknown'"),
      localCellId: field('number', false, '本地玩家所在格子编号'),
      myTeam: field('object[]', false, '我方成员 { cellId, puuid, isSelf, championId, isLocked, assignedPosition }'),
      theirTeam: field('object[]', false, '敌方成员 { cellId, puuid, championId, assignedPosition }'),
      timer: field('object', false, '当前阶段倒计时 { phase, adjustedTimeLeftInPhase, totalTimeInPhase }'),
    },
  },
  {
    name: 'live.getState',
    title: '查询局内状态',
    summary: '读取当前对局实时状态：对局时间、双方阵容与每名玩家的英雄/KDA/补刀，以及双方装备价值估值与差值。只读，对应 core.getLiveGame 与 live-economy。',
    risk: 'read',
    input: {},
    output: {
      connected: field('boolean', true, '是否已连上实时对局数据'),
      stage: field('string', false, '阶段标识'),
      phase: field('string', false, '游戏流程阶段'),
      gameInfo: field('object', false, '对局信息 { gameTime, mapName, gameMode }'),
      teams: field('object[]', false, '双方队伍与玩家列表'),
      players: field('object[]', false, '玩家列表，含 economy 字段'),
      economy: field('object', false, '装备价值估值 { available, allyValue, enemyValue, diff }'),
    },
  },
  {
    name: 'coach.getAdvice',
    title: '获取选人教练建议',
    summary: '按选人会话中敌方英雄的 OP.GG 数据生成本地教练建议文案（只生成文案，不自动发言）。只读，对应 core/in-game/suggestion.js 的 buildSuggestionLines。',
    risk: 'read',
    input: {
      championId: field('number', false, '指定英雄 ID；缺省取敌方已选英雄'),
    },
    output: {
      championId: field('number', true, '建议对应的英雄 ID'),
      lines: field('string[]', true, '建议文案行'),
    },
  },
  {
    name: 'lobby.startMatchmaking',
    title: '开始匹配',
    summary: '在当前房间开始匹配（POST /lol-lobby/v2/lobby/matchmaking/search；自定义房/训练房改走开始选人接口）。需要已在房间内且未在匹配中。',
    risk: 'write',
    input: {},
    output: actionOutput(),
  },
  {
    name: 'lobby.cancelMatchmaking',
    title: '取消匹配',
    summary: '取消正在进行的匹配（DELETE /lol-lobby/v2/lobby/matchmaking/search）。',
    risk: 'write',
    input: {},
    output: actionOutput(),
  },
  {
    name: 'lobby.leave',
    title: '离开房间',
    summary: '退出当前房间；在选人阶段调用时等同退出选人（DELETE /lol-lobby/v2/lobby）。会结束当前组队或选人流程。',
    risk: 'write',
    input: {},
    output: actionOutput(),
  },
  {
    name: 'ready.accept',
    title: '接受对局',
    summary: '在确认对局弹窗中接受（POST /lol-matchmaking/v1/ready-check/accept）。',
    risk: 'write',
    input: {},
    output: actionOutput(),
  },
  {
    name: 'ready.decline',
    title: '拒绝对局',
    summary: '在确认对局弹窗中拒绝（POST /lol-matchmaking/v1/ready-check/decline）；拒绝后本次匹配结束，其他队员会回到房间。',
    risk: 'write',
    input: {},
    output: actionOutput(),
  },
  {
    name: 'champSelect.hover',
    title: '选人预选',
    summary: '在选人阶段把指定英雄预选/悬停到自己的行动上，不锁定（PATCH /lol-champ-select/v1/session/actions/{actionId}）。',
    risk: 'write',
    input: {
      actionId: field('number', true, '当前自己的行动编号（来自 champSelect.getState 或 champSelect.my_turn）'),
      championId: field('number', true, '要预选的英雄 ID'),
    },
    output: actionOutput(),
  },
  {
    name: 'champSelect.lockIn',
    title: '选人锁定英雄',
    summary: '在选人阶段把指定英雄预选并立即锁定（PATCH 同一行动后再 POST .../complete）。锁定后本局英雄不可更改。',
    risk: 'write',
    input: {
      actionId: field('number', true, '当前自己的行动编号（0 也是合法编号，不要当成缺失）'),
      championId: field('number', true, '要锁定的英雄 ID'),
    },
    output: actionOutput(),
  },
  {
    name: 'champSelect.setSummonerSpells',
    title: '设置召唤师技能',
    summary: '为当前选人设置两个召唤师技能（LCU /lol-champ-select/v1/session/my-selection；spell1Id 对应 D 键、spell2Id 对应 F 键）。现有 electron 服务尚未封装，第二波按此契约接入。',
    risk: 'write',
    input: {
      spell1Id: field('number', true, 'D 键召唤师技能 ID'),
      spell2Id: field('number', true, 'F 键召唤师技能 ID'),
    },
    output: {
      ok: field('boolean', true, '是否设置成功'),
      spell1Id: field('number', true, '已设置的 D 键技能 ID'),
      spell2Id: field('number', true, '已设置的 F 键技能 ID'),
      error: field('string', false, '失败原因'),
    },
  },
  {
    name: 'champSelect.setRunes',
    title: '设置符文',
    summary: '为当前选人套用或写入符文页（LCU /lol-perks/v1/...）；传 pageId 时套用已有符文页，否则按 primaryStyleId + subStyleId + selectedPerkIds 写入当前页。现有 electron 服务尚未封装，第二波按此契约接入。',
    risk: 'write',
    input: {
      pageId: field('number', false, '套用已有符文页时传其 ID'),
      pageName: field('string', false, '写入新页时的页名'),
      primaryStyleId: field('number', false, '主系符文系 ID'),
      subStyleId: field('number', false, '副系符文系 ID'),
      selectedPerkIds: field('number[]', false, '所选符文 ID 列表'),
    },
    output: {
      ok: field('boolean', true, '是否设置成功'),
      pageId: field('number', true, '实际套用或写入的符文页 ID'),
      error: field('string', false, '失败原因'),
    },
  },
  {
    name: 'champSelect.setItemSet',
    title: '写入出装方案',
    summary: '把出装方案写入客户端的装备方案（LCU /lol-item-sets/v1/item-sets/{summonerId}/sets），供选人界面与局内商店显示；客户端没有局内自动买装备接口，只写方案不代买。现有 electron 服务尚未封装，第二波按此契约接入。',
    risk: 'write',
    input: {
      championId: field('number', true, '方案对应的英雄 ID'),
      title: field('string', true, '方案标题'),
      blocks: field('object[]', true, '分组列表 { type: string, items: object[] }，items 项为 { id: string, count: number }'),
    },
    output: {
      ok: field('boolean', true, '是否写入成功'),
      itemSetId: field('string', false, '写入后的方案标识'),
      error: field('string', false, '失败原因'),
    },
  },
  {
    name: 'notify.send',
    title: '发送提醒',
    summary: '向用户发出程序内提示或窗口闪烁提醒（对应 client:notify 与程序内提示）。只在本机提示用户，不读写游戏与账号，因此标为 read，不受写能力总开关限制。',
    risk: 'read',
    input: {
      title: field('string', true, '提醒标题'),
      body: field('string', false, '补充说明文字'),
    },
    output: {
      ok: field('boolean', true, '是否已发出'),
      skipped: field('string', false, "被跳过的原因，如 'focused'（窗口已在前台）"),
      error: field('string', false, '失败原因'),
    },
  },
  {
    name: 'chat.sendInGame',
    title: '局内发送聊天',
    summary: '通过原生键盘输入把文本发送到对局内聊天框（对应 electron/chat-service.js 的 sendLines，taunt 与预设发送也走这里）。会向其他玩家可见地发言、依赖游戏窗口处于前台，并可能触及游戏行为规范，属于敏感操作，故标为 privileged，必须经确认或预授权且受写能力总开关控制。',
    risk: 'privileged',
    input: {
      text: field('string', true, '要发送的文本（单条长度受 core/chat 预设校验限制）'),
      channel: field('string', false, "'team' 仅队友（默认）或 'all' 所有人"),
    },
    output: {
      ok: field('boolean', true, '是否全部发送成功'),
      sent: field('number', true, '成功发送条数'),
      results: field('object[]', true, '每条结果 { line, ok, status, error }'),
    },
  },
]

const EVENT_LIST = [
  {
    type: 'connection.lcu_established',
    title: '已连接英雄联盟客户端',
    facts: {
      at: fact('number', '连接建立时间（毫秒时间戳）'),
      port: fact('number', 'LCU 端口'),
      source: fact('string', "凭据来源，如 'client-log' | 'lockfile' | 'process'"),
      summonerName: fact('string', '当前召唤师名称'),
      summonerTag: fact('string', '当前召唤师标签'),
    },
  },
  {
    type: 'connection.lcu_lost',
    title: '与英雄联盟客户端的连接已断开',
    facts: {
      at: fact('number', '连接断开时间（毫秒时间戳）'),
      reason: fact('string', '断开原因说明'),
      code: fact('string', '错误码，对应 core/error-catalog.js'),
      clientRunning: fact('boolean', '断开时客户端进程是否仍在运行'),
    },
  },
  {
    type: 'room.member_joined',
    title: '房间有新成员加入',
    facts: {
      at: fact('number', '加入时间（毫秒时间戳）'),
      summonerId: fact('number', '加入者的召唤师 ID'),
      puuid: fact('string', '加入者的 puuid'),
      name: fact('string', '加入者显示名，如 游戏名#标签'),
      gameName: fact('string', '加入者游戏名'),
      tagLine: fact('string', '加入者标签'),
      isLeader: fact('boolean', '加入者是否为队长'),
      partyId: fact('string', '房间标识'),
      memberCount: fact('number', '加入后的房间人数'),
    },
  },
  {
    type: 'room.member_left',
    title: '房间有成员离开',
    facts: {
      at: fact('number', '离开时间（毫秒时间戳）'),
      summonerId: fact('number', '离开者的召唤师 ID'),
      puuid: fact('string', '离开者的 puuid'),
      name: fact('string', '离开者显示名'),
      partyId: fact('string', '房间标识'),
      memberCount: fact('number', '离开后的房间人数'),
    },
  },
  {
    type: 'lobby.matchmaking_started',
    title: '开始匹配',
    facts: {
      at: fact('number', '开始匹配时间（毫秒时间戳）'),
      queueId: fact('number', '队列 ID'),
      queueName: fact('string', '队列名称'),
      partyId: fact('string', '房间标识'),
      memberCount: fact('number', '开始时的房间人数'),
    },
  },
  {
    type: 'lobby.matchmaking_cancelled',
    title: '取消匹配',
    facts: {
      at: fact('number', '取消匹配时间（毫秒时间戳）'),
      queueId: fact('number', '队列 ID'),
      elapsedSec: fact('number', '本次匹配持续秒数'),
    },
  },
  {
    type: 'lobby.ready_check_shown',
    title: '确认对局弹窗出现',
    facts: {
      at: fact('number', '弹窗出现时间（毫秒时间戳）'),
      readyCheckId: fact('string', '确认对局标识'),
      deadlineAt: fact('number', '接受截止时间（毫秒时间戳）'),
      queueId: fact('number', '队列 ID'),
    },
  },
  {
    type: 'lobby.ready_check_accepted',
    title: '确认对局已被接受',
    facts: {
      at: fact('number', '接受时间（毫秒时间戳）'),
      readyCheckId: fact('string', '确认对局标识'),
      bySelf: fact('boolean', '是否由本人接受'),
      acceptedCount: fact('number', '已接受人数'),
    },
  },
  {
    type: 'lobby.ready_check_declined',
    title: '确认对局被拒绝',
    facts: {
      at: fact('number', '拒绝时间（毫秒时间戳）'),
      readyCheckId: fact('string', '确认对局标识'),
      bySelf: fact('boolean', '是否由本人拒绝'),
      declinerSummonerId: fact('number', '拒绝者的召唤师 ID'),
      declinerName: fact('string', '拒绝者显示名'),
    },
  },
  {
    type: 'lobby.returned_to_lobby',
    title: '回到大厅',
    facts: {
      at: fact('number', '回到大厅时间（毫秒时间戳）'),
      queueId: fact('number', '队列 ID'),
      reason: fact(
        'string',
        "返回原因：'ready-check-declined' | 'matchmaking-cancelled' | 'dodge' | 'post-game' | 'other'"
      ),
    },
  },
  {
    type: 'champSelect.started',
    title: '进入选人阶段',
    facts: {
      at: fact('number', '进入选人时间（毫秒时间戳）'),
      queueId: fact('number', '队列 ID'),
      gameMode: fact('string', '游戏模式'),
      side: fact('string', "阵营：'blue' | 'red' | 'unknown'"),
      localCellId: fact('number', '本地玩家所在格子编号'),
    },
  },
  {
    type: 'champSelect.my_turn',
    title: '轮到我选人',
    facts: {
      at: fact('number', '轮到自己的时间（毫秒时间戳）'),
      actionId: fact('number', '当前自己的行动编号'),
      actionType: fact('string', "行动类型：'pick' | 'ban'"),
      championId: fact('number', '当前已预选英雄 ID，未预选为 0'),
      remainingMs: fact('number', '当前阶段剩余毫秒数'),
    },
  },
  {
    type: 'champSelect.champion_locked',
    title: '英雄已锁定',
    facts: {
      at: fact('number', '锁定时间（毫秒时间戳）'),
      actionId: fact('number', '对应行动编号'),
      championId: fact('number', '锁定的英雄 ID'),
      championName: fact('string', '锁定的英雄名称'),
      bySelf: fact('boolean', '是否由本人锁定'),
    },
  },
  {
    type: 'live.game_started',
    title: '进入对局',
    facts: {
      at: fact('number', '进入对局时间（毫秒时间戳）'),
      queueId: fact('number', '队列 ID'),
      gameMode: fact('string', '游戏模式'),
      mapName: fact('string', '地图名称'),
      selfChampionId: fact('number', '自己使用的英雄 ID'),
      selfChampionName: fact('string', '自己使用的英雄名称'),
    },
  },
  {
    type: 'live.enemy_jungler_identified',
    title: '识别到敌方打野',
    facts: {
      at: fact('number', '识别时间（毫秒时间戳）'),
      gameTime: fact('number', '识别时的对局时间（秒）'),
      championId: fact('number', '敌方打野英雄 ID'),
      championName: fact('string', '敌方打野英雄名称'),
      puuid: fact('string', '敌方打野玩家 puuid'),
      playerName: fact('string', '敌方打野玩家显示名'),
    },
  },
  {
    type: 'live.equipment_lead_changed',
    title: '装备价值差变化',
    facts: {
      at: fact('number', '变化时间（毫秒时间戳）'),
      gameTime: fact('number', '对局时间（秒）'),
      side: fact('string', "领先方：'ally' | 'enemy' | 'even'"),
      gold: fact('number', '领先方领先的估值金；even 时为 0'),
      allyValue: fact('number', '我方装备价值估值'),
      enemyValue: fact('number', '敌方装备价值估值'),
      diff: fact('number', '我方减敌方的估值差'),
    },
  },
  {
    type: 'live.game_ended',
    title: '对局结束',
    facts: {
      at: fact('number', '对局结束时间（毫秒时间戳）'),
      queueId: fact('number', '队列 ID'),
      gameTime: fact('number', '对局时长（秒）'),
      result: fact('string', "结果：'win' | 'lose' | 'unknown'"),
      allyKills: fact('number', '我方击杀数'),
      enemyKills: fact('number', '敌方击杀数'),
    },
  },
  {
    type: 'app.launch_failed',
    title: '启动 WeGame 失败',
    facts: {
      at: fact('number', '失败时间（毫秒时间戳）'),
      target: fact('string', "启动目标，如 'wegame'"),
      code: fact('string', "错误码，对应 core/error-catalog.js，如 'WEGAME_LAUNCH_FAILED'"),
      message: fact('string', '错误摘要'),
    },
  },
  {
    type: 'app.startup_failed',
    title: '程序启动异常',
    facts: {
      at: fact('number', '异常发生时间（毫秒时间戳）'),
      code: fact('string', "错误码，如 'STARTUP_LOAD_FAILED' | 'STARTUP_INIT_FAILED' | 'STARTUP_WATCHDOG'"),
      message: fact('string', '错误摘要'),
    },
  },
]

const CAPABILITIES = Object.freeze(CAPABILITY_LIST.map(freezeCapability))
const EVENTS = Object.freeze(EVENT_LIST.map(freezeEvent))

const TERMS = Object.freeze({
  能力: '软件能做的一件具体事，名称用 domain.verb，如 lobby.startMatchmaking；见 CAPABILITIES。',
  风险等级: '能力会不会动游戏或账号，分 read（只读）、write（写，动游戏）、privileged（特权，敏感/不可轻易做）。',
  事件: '游戏或软件里刚刚发生的一件事，只讲事实不带建议，名称用 domain.action，如 room.member_joined；见 EVENTS。',
  事实: '事件里带的具体内容，比如谁进房、领先多少金，写在事件的 facts 字段里。',
  触发规则: '「发生什么事、满足什么条件时按什么动作做」的 JSON 配置，字段为 on / when / level / plan。',
  动作等级: '规则命中后怎么执行，分 remind（只提醒）、confirm（要确认）、pre-authorized（已预授权）；与风险等级分开命名。',
  状态快照: '一份写明此刻是什么情况的文件，AI 直接读，路径 userdata/ai-state.json。',
  事件流: '按时间顺序记下刚刚发生了什么的流水账，路径 userdata/ai-events.jsonl。',
  能力清单: '所有能力的总表，也是 AI 和 CLI 共用的说明书，即本文件的 CAPABILITIES。',
  事件清单: '所有事件的总表，即本文件的 EVENTS。',
  术语表: '保证大家叫法一致的名词表，即本文件的 TERMS。',
  护栏: '动游戏之前必须过的一道门：总开关 + 执行日志 + 一键停止，在现有 electron/send-gate.js 和 IPC 调用处扩展。',
  总开关: '允许 AI/规则操作游戏的开关，默认关闭，用户自己开；只管 AI/规则发起的写操作。',
  执行日志: '每次自动操作留一行：什么时候、做了什么、结果、哪条规则触发，路径 userdata/ai-actions.log。',
  一键停止: '一个按钮停掉所有自动操作，放在界面顶栏或设置，早于写能力全部开放。',
  MCP: '一种让别的 AI 软件接入的统一插头标准；本期不做，以后在能力清单上包一层只读服务。',
  预演: '先只显示会做什么、不真做（dryRun）；本期不要求全覆盖。',
})

function findCapability(name) {
  for (const item of CAPABILITIES) if (item.name === name) return item
  return null
}

function findEvent(type) {
  for (const item of EVENTS) if (item.type === type) return item
  return null
}

function capabilityByName(name) {
  return findCapability(String(name == null ? '' : name))
}

function eventByType(type) {
  return findEvent(String(type == null ? '' : type))
}

module.exports = {
  RISK_LEVELS,
  RULE_LEVELS,
  FIELD_TYPES,
  CAPABILITY_NAME_PATTERN,
  EVENT_TYPE_PATTERN,
  CAPABILITIES,
  EVENTS,
  TERMS,
  capabilityByName,
  eventByType,
}
