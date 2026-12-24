#!/usr/bin/env node
'use strict'

const fs = require('node:fs')
const os = require('node:os')
const path = require('node:path')
const { spawnSync } = require('node:child_process')
const { buildStateSnapshot, resolveStateFile } = require('../core/ai/state')

if (process.platform === 'win32') {
  try {
    spawnSync('chcp', ['65001'], { stdio: 'ignore', windowsHide: true })
  } catch {
    /* ignore */
  }
}

function resolveArgv() {
  const i = process.argv.indexOf('--argvFile')
  if (i === -1) return process.argv.slice(2)
  const f = process.argv[i + 1]
  let base = []
  try {
    base = JSON.parse(fs.readFileSync(f, 'utf8'))
    fs.unlinkSync(f)
  } catch {
    base = []
  }
  const outIdx = process.argv.indexOf('--out')
  const outVal = outIdx > -1 ? process.argv[outIdx + 1] : null
  return outVal ? [...base, '--out', outVal] : base
}

function parseArgs(argv) {
  const out = { _: [] }
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i]
    if (a.startsWith('--')) {
      const key = a.slice(2)
      const next = argv[i + 1]
      if (next === undefined || next.startsWith('--')) out[key] = true
      else {
        out[key] = next
        i++
      }
    } else out._.push(a)
  }
  return out
}

function rerunElevated(args) {
  const argvFile = path.join(os.tmpdir(), `lol-argv-${process.pid}.json`)
  const outFile = path.join(os.tmpdir(), `lol-out-${process.pid}.json`)
  fs.writeFileSync(argvFile, JSON.stringify(args), 'utf8')
  const q = (s) => `'${String(s).replace(/'/g, "''")}'`
  const ps = [
    `$env:LOL_CLI_ELEVATED='1';`,
    `Start-Process -FilePath ${q(process.execPath)}`,
    `-ArgumentList @(${q(__filename)},'--argvFile',${q(argvFile)},'--out',${q(outFile)})`,

    `-Verb RunAs -Wait -WindowStyle Hidden`,
  ].join(' ')
  const r = spawnSync('powershell.exe', ['-NoProfile', '-Command', ps], {
    stdio: 'ignore',
    windowsHide: true,
    timeout: 180000,
  })
  if (fs.existsSync(outFile)) {
    const txt = fs.readFileSync(outFile, 'utf8')
    fs.unlinkSync(outFile)
    process.stdout.write(txt)
    return true
  }
  process.stderr.write(
    '需要管理员权限读取客户端启动参数，但自动提权失败。\n' +
      '请用管理员身份打开终端后重试，或运行「启动(管理员).cmd」先打开界面。\n' +
      (r.error ? `(${r.error.message})\n` : '')
  )
  return false
}

const out = (obj, asJson, outFile) => {
  const text = asJson ? JSON.stringify(obj, null, 2) : obj
  if (outFile) {
    fs.writeFileSync(outFile, typeof text === 'string' ? text : JSON.stringify(obj, null, 2), 'utf8')
    return
  }
  process.stdout.write(typeof text === 'string' ? text + '\n' : JSON.stringify(obj, null, 2) + '\n')
}

function fmtRp(n) {
  return n == null ? '—' : String(n)
}

function humanAnalyze(r) {
  const lines = []
  const s = r.summary
  lines.push(`识别 ${s.matched}/${s.inputLines} 条，涉及 ${s.championLevel} 个英雄，未识别 ${s.unresolved}`)
  if (s.totalPrice) lines.push(`合计 ${s.totalPrice} 点券`)
  const label = { S: '零皮肤英雄', A: '等级升级', B: '同档折扣', C: '同档收藏', D: '不建议', skip: '已拥有' }
  for (const tier of ['S', 'A', 'B', 'C', 'D', 'skip']) {
    const g = r.groups[tier] || []
    if (!g.length) continue
    lines.push(`\n[${tier}] ${label[tier]} · ${g.length} 件`)
    for (const it of g) {
      const price = it.price && it.price.rp ? (it.price.nonRp ? '非点券' : `${it.price.rp}`) : '-'
      const u = it.usage ? ` LV.${it.usage.masteryLevel}` : ''
      lines.push(`  ${it.skinName}  |  ${it.championName}  |  ${it.rarityLabel}  |  ${price}${u}`)
      lines.push(`    ${it.reason}`)
    }
  }
  if (r.unresolved && r.unresolved.length) {
    lines.push('\n未识别：')
    for (const u of r.unresolved) lines.push(`  ${u.raw}  ← ${u.reason}`)
  }
  return lines.join('\n')
}

function humanTop(list) {
  const lines = [`常用英雄 Top ${list.length}（成就 × 对局）`]
  for (const c of list) {
    lines.push(
      `  #${String(c.rank).padStart(2)}  ${c.championName.padEnd(8)}  成就 ${String(c.masteryLevel).padStart(2)} 级 / ${String(
        c.masteryPoints
      ).padStart(7)} 分  ·  近 ${c.games} 场  ·  已拥有 ${c.ownedSkinCount} 款皮肤`
    )
  }
  return lines.join('\n')
}

function humanMatchStats(r) {
  const s = r.summary
  const lines = [
    `战绩统计：${s.games} 场 · ${s.wins} 胜 ${s.losses} 负 · 胜率 ${(s.winRate * 100).toFixed(1)}%`,
    `范围：${r.mode}${r.queue == null ? '' : ` / queue ${r.queue}`} · 请求 ${s.requestedCount} 场 · 去重后 ${s.fetchedCount} 场${r.cached ? ' · 缓存' : ''}`,
    `时区：${r.timeGrid.timeZone}`
  ]
  if (r.modes.length) {
    lines.push('', '模式：')
    for (const mode of r.modes) {
      lines.push(`  ${mode.label}（${mode.mode}）：${mode.games} 场 · ${mode.wins} 胜 ${mode.losses} 负 · ${(mode.winRate * 100).toFixed(1)}%`)
    }
  }
  lines.push('', '推荐时段：')
  if (r.recommendation.eligible) {
    lines.push(`  ${r.recommendation.weekdayLabel} ${r.recommendation.timeLabel} · ${r.recommendation.games} 场 · 胜率 ${(r.recommendation.winRate * 100).toFixed(1)}%`)
  } else {
    lines.push(`  样本不足（至少 ${r.recommendation.minimumSample} 场）`)
  }
  if (r.teammates.length) {
    lines.push('', '队友同队统计：')
    for (const teammate of r.teammates.slice(0, 10)) {
      const name = `${teammate.gameName}${teammate.tagLine ? `#${teammate.tagLine}` : ''}`
      lines.push(`  ${name}：${teammate.games} 场 · ${teammate.wins} 胜 ${teammate.losses} 负 · ${(teammate.winRate * 100).toFixed(1)}%${teammate.sampleSufficient ? '' : '（样本不足）'}`)
    }
  }
  return lines.join('\n')
}

function humanCollection(col) {
  const s = col.stats
  const zero = col.champions.filter((c) => c.owned && c.ownedSkinCount === 0)
  const lines = [
    `${col.summoner.gameName}#${col.summoner.tagLine}  Lv.${col.summoner.level}`,
    `英雄 ${s.championOwned}/${s.championTotal}   皮肤 ${s.skinOwned}/${s.skinTotal}   点券 ${fmtRp(col.summoner.rp)}`,
    `已过滤经典模式条目 ${s.removedClassic || 0} 个`,
    '',
    `零皮肤英雄 ${zero.length} 个：`,
    ...zero.slice(0, 30).map((c) => `  ${c.name}（${c.totalSkinCount} 款在售/可获取）`),
  ]
  if (zero.length > 30) lines.push(`  …还有 ${zero.length - 30} 个`)
  return lines.join('\n')
}

function humanStatus(s) {
  if (!s.connected) {
    return `未连接：${s.reason}${s.needsElevation ? '\n（客户端在运行，但读取凭据需要管理员权限）' : ''}`
  }
  return `已连接 ${s.summoner.gameName}#${s.summoner.tagLine}  Lv.${s.summoner.level}  端口 ${s.port}（来源 ${s.source}）`
}

const STATE_PHASE_NAMES = {
  disconnected: '未连接',
  lobby: '大厅',
  matchmaking: '匹配中',
  readyCheck: '确认对局',
  champSelect: '选人',
  inGame: '对局中',
  result: '结算',
}

function humanState(s, target) {
  const lines = []
  const at = s.generatedAt ? new Date(s.generatedAt) : null
  const atText = at && !Number.isNaN(at.getTime()) ? at.toLocaleString('zh-CN') : '未知时间'
  lines.push(`状态快照（生成于 ${atText}，版本 ${s.version || '未知'}）`)
  const c = s.connection || {}
  if (c.connected) {
    const sm = c.summoner || {}
    const name = [sm.gameName, sm.tagLine].filter(Boolean).join('#') || sm.displayName || '未知召唤师'
    lines.push(`连接：已连接 ${name}${sm.level ? ` Lv.${sm.level}` : ''}${c.port ? `  端口 ${c.port}` : ''}${c.source ? `（${c.source}）` : ''}`)
  } else {
    lines.push(`连接：未连接${c.reason ? `（${c.reason}）` : ''}${c.needsElevation ? ' · 需要管理员权限' : ''}`)
  }
  lines.push(`阶段：${STATE_PHASE_NAMES[s.phase] || s.phase || '未知'}${s.lcuPhase ? `（客户端阶段 ${s.lcuPhase}）` : ''}`)
  const lobby = s.lobby || {}
  if (lobby.exists) {
    const members = Array.isArray(lobby.members) ? lobby.members : []
    const names = members
      .map((m) => `${m.name || (m.gameName ? `${m.gameName}${m.tagLine ? `#${m.tagLine}` : ''}` : '未知')}${m.isSelf ? '（自己）' : ''}${m.isLeader ? '（队长）' : ''}`)
      .join('、')
    lines.push(
      `房间：${lobby.queueName || '未知队列'}${lobby.queueId ? `（${lobby.queueId}）` : ''}${lobby.isCustom ? ' · 自定义' : ''} · ${lobby.isLeader ? '队长' : '队员'} · ${members.length} 人${names ? `：${names}` : ''}`
    )
  } else {
    lines.push('房间：不在房间内')
  }
  const cs = s.champSelect || {}
  if (cs.active) {
    const myTeam = Array.isArray(cs.myTeam) ? cs.myTeam : []
    const picked = myTeam
      .map((m) => `${m.isSelf ? '自己' : (m.assignedPosition || `格${m.cellId}`)}:${m.championId || '未选'}${m.isLocked ? '✓' : ''}`)
      .join(' ')
    const timer = cs.timer && cs.timer.adjustedTimeLeftInPhase != null
      ? ` · 剩余 ${Math.ceil((Number(cs.timer.adjustedTimeLeftInPhase) || 0) / 1000)} 秒`
      : ''
    const action = cs.localAction
      ? ` · 我的行动 ${cs.localAction.type || ''}#${cs.localAction.actionId}（英雄 ${cs.localAction.championId || 0}）`
      : ''
    lines.push(
      `选人：${cs.gameMode || '未知模式'}${cs.queueId ? `（${cs.queueId}）` : ''} · ${cs.side || 'unknown'}${cs.localCellId != null ? ` · 格子 ${cs.localCellId}` : ''}${timer}${action}`
    )
    lines.push(`  我方：${picked || '暂无'} · 敌方 ${Array.isArray(cs.theirTeam) ? cs.theirTeam.length : 0} 人`)
  } else {
    lines.push('选人：未在选人阶段')
  }
  const live = s.live || {}
  if (live.inGame) {
    const t = Number(live.gameTime) || 0
    const mm = String(Math.floor(t / 60)).padStart(2, '0')
    const ss = String(Math.floor(t % 60)).padStart(2, '0')
    const self = live.self
    const selfText = self
      ? `${self.championName || `英雄 ${self.championId || '?'}`}${self.kills != null ? ` ${self.kills}/${self.deaths}/${self.assists}` : ''}`
      : '未知'
    const score = live.allyKills != null || live.enemyKills != null ? ` · 击杀 ${live.allyKills ?? '-'}:${live.enemyKills ?? '-'}` : ''
    lines.push(
      `对局：对局中${live.gameMode ? ` · ${live.gameMode}` : ''}${live.mapName ? ` · ${live.mapName}` : ''}${live.gameTime != null ? ` · ${mm}:${ss}` : ''}${score} · 自己 ${selfText}`
    )
  } else {
    lines.push('对局：未在对局中')
  }
  const auto = s.automation || {}
  const onOff = (v) => (v ? '开' : '关')
  const pause = auto.autoStartPaused
    ? ` · 自动开始已暂停${auto.autoStartPause && auto.autoStartPause.reason ? `（${auto.autoStartPause.reason}）` : ''}`
    : ''
  lines.push(
    `自动化：自动接受 ${onOff(auto.autoAccept)} · 自动开始匹配 ${onOff(auto.autoStartMatchmaking)} · 自动回大厅 ${onOff(auto.autoReturnToLobby)} · 自动点赞 ${onOff(auto.autoHonor)} · 自动重连 ${onOff(auto.autoReconnect)}${pause}`
  )
  const gate = s.gate || {}
  lines.push(`护栏：写能力总开关 ${onOff(gate.writeEnabled)} · 一键停止 ${gate.stopped ? '已停止' : '未停止'}`)
  if (s.recentError) lines.push(`最近错误：${s.recentError}`)
  if (target && target.file) lines.push(`快照文件：${target.file}`)
  return lines.join('\n')
}

async function main() {
  const argv = resolveArgv()
  const args = parseArgs(argv)
  const cmd = (args._[0] || 'status').toLowerCase()
  const asJson = !!args.json
  const outFile = typeof args.out === 'string' ? args.out : null

  let core
  try {
    core = require('../core')
  } catch (e) {
    process.stderr.write(`数据层加载失败：${e.message}\n`)
    process.exit(1)
  }

  const userCache = path.join(process.env.APPDATA || os.homedir(), 'lol-skin-planner', 'cache')
  core.configure({ cacheDir: userCache })

  try {
    switch (cmd) {
      case 'status': {
        const s = await core.status({ force: !!args.force })
        if (!s.connected && s.needsElevation && process.platform === 'win32' && !process.env.LOL_CLI_ELEVATED) {
          const ok = rerunElevated(argv)
          if (!ok) process.exit(3)
          return
        }
        return out(asJson ? s : humanStatus(s), asJson, outFile)
      }
      case 'collection': {
        const col = await core.getCollection({ force: !!args.force })
        if (!asJson) return out(humanCollection(col), false, outFile)
        const payload = {
          summoner: col.summoner,
          stats: col.stats,
          champions: col.champions.map((c) => ({
            id: c.id,
            name: c.name,
            owned: c.owned,
            roles: c.roles || [],
            ownedSkinCount: c.ownedSkinCount,
            totalSkinCount: c.totalSkinCount,
            maxRarityLabel: c.maxOwnedRarityLabel,
            skins: args.full
              ? c.skins.filter((s) => !s.isBase).map((s) => ({ id: s.id, name: s.name, owned: s.owned, rarity: s.rarityLabel }))
              : undefined,
          })),
        }
        return out(payload, true, outFile)
      }
      case 'top':
      case 'usage': {
        const list = await core.getTopChampions({ limit: Number(args.limit || 20), force: !!args.force })
        return out(asJson ? { champions: list } : humanTop(list), asJson, outFile)
      }
      case 'analyze': {
        let text = typeof args.text === 'string' ? args.text : ''
        if (typeof args.file === 'string') text = fs.readFileSync(args.file, 'utf8')
        if (!text && !process.stdin.isTTY) {
          try {
            text = fs.readFileSync(0, 'utf8')
          } catch {
            /* ignore */
          }
        }
        if (!text.trim()) {
          process.stderr.write('没有输入。用 --file <路径> 或 --text "皮肤名" 或管道传入。\n')
          process.exit(2)
        }
        const r = await core.analyze(text, {
          withPrices: !args['no-prices'],
          withUsage: !args['no-usage'],
          refresh: !!args.refresh,
        })
        return out(asJson ? r : humanAnalyze(r), asJson, outFile)
      }
      case 'skin': {
        const id = args._[1]
        if (!id) {
          process.stderr.write('用法：node cli/lol.js skin <skinId>\n')
          process.exit(2)
        }
        const s = await core.getSkin(id)
        return out(s, true, outFile)
      }
      case 'champion': {
        const id = args._[1]
        if (!id) {
          process.stderr.write('用法：node cli/lol.js champion <championId>\n')
          process.exit(2)
        }
        const c = await core.getChampion(id)
        return out(c, true, outFile)
      }
      case 'prefs': {
        const r = await core.getSkinPreferences()
        if (!asJson) {
          if (!r.available) return out(`拿不到皮肤偏好：${r.reason}`, false, outFile)
          const lines = [
            `每个英雄上次选的皮肤：${r.total} 条（跳过经典模式 ${r.skippedClassic} 条）`,
            `来源 ${r.file}`,
            `更新于 ${new Date(r.updatedAt).toLocaleString('zh-CN')}`,
            '',
            ...r.entries.map(
              (e) =>
                `  ${String(e.championId).padStart(3)}  ${(e.championName || '?').padEnd(10)} → ${e.skinName || e.skinId}${
                  e.isBase ? '（默认皮肤）' : ''
                }`
            ),
          ]
          return out(lines.join('\n'), false, outFile)
        }
        return out(r, true, outFile)
      }
      case 'stats': {
        const r = await core.loadMatchStats({
          mode: args.mode || 'all',
          count: args.count === undefined ? 300 : Number(args.count),
          force: !!args.force,
          queue: args.queue === undefined ? null : Number(args.queue),
          minimumSample: args['min-samples'] === undefined ? 5 : Number(args['min-samples'])
        })
        return out(asJson ? r : humanMatchStats(r), asJson, outFile)
      }
      case 'poro': {
        core.poroConfigure(path.join(process.env.APPDATA || os.tmpdir(), 'lol-skin-planner'))
        const sub = (args._[1] || 'status').toLowerCase()
        const dry = !!args.dry
        const goodsIds = typeof args.goods === 'string' ? args.goods.split(',').map((x) => parseInt(x, 10)).filter(Boolean) : null
        const humanSteps = (steps) =>
          steps
            .map((s) => {
              const mark = s.ok ? (s.skip ? '－' : '✓') : '✗'
              return `  ${mark} ${s.summary}${s.confirmed === false ? '（未核对成功）' : ''}`
            })
            .join('\n')
        if (sub === 'status') {
          const s = await core.getPoroStatus({ force: !!args.force })
          if (!asJson) {
            const lines = []
            lines.push(`大区：${s.areaName}（areaid ${s.area}，来源 ${s.areaFrom}）`)
            lines.push(`登录态：${s.credential.kind === 'wx' ? '微信（已验证）' : 'QQ（未验证，写操作停用）'}${s.ambiguous ? '　⚠ 多大区命中，请核对' : ''}`)
            lines.push('')
            lines.push(`签到（${s.signin.month}）：已签 ${s.signin.days} 天${s.signin.signedToday ? '，今日已签' : '，今日未签'}`)
            for (const t of s.signin.tiers) {
              const state = t.claimable ? '可领' : t.used > 0 ? '已领' : t.expired ? '已过期' : t.unlocked ? '未领取' : '未解锁'
              lines.push(`  ${String(t.stage).padStart(2)} 天档 [${state}] ${t.rewards}${t.remain ? `（剩余 ${t.remain}）` : ''}`)
            }
            lines.push(`  掌盟档 [${s.signin.initialFinished ? '已领' : '未领'}] ${s.signin.initialReward}（请在掌盟 App 领取）`)
            lines.push('')
            lines.push(`免费宝箱：${s.chest.claimable ? `今日可领（剩余 ${s.chest.userLeft}）` : '今日已领完'}`)
            lines.push(`钱包：赏银 ${s.wallet.silver} · 赏金 ${s.wallet.gold} · 等级 ${s.wallet.summonerLevel}`)
            lines.push('')
            const ex = s.shop.items
            lines.push(`魄罗商店：共 ${ex.length} 件，可兑换 ${ex.filter((x) => x.exchangeable).length} 件`)
            for (const it of ex) {
              lines.push(`  ${it.goodsId}  ${it.name}  ${it.price}${it.currency === 'gold' ? '赏金' : '赏银'}  剩 ${it.limitLeft}  ${it.reason}`)
            }
            if (s.exchangeConfig.length) {
              lines.push('')
              lines.push(`兑换配置：${s.exchangeConfig.map((x) => x.name || x.goodsId).join('、')}`)
            } else {
              lines.push('兑换配置：未设置（poro config --add <goodsId> 添加）')
            }
            if (s.warnings && s.warnings.length) {
              lines.push('')
              for (const w of s.warnings) lines.push(`⚠ ${w}`)
            }
            return out(lines.join('\n'), false, outFile)
          }
          return out(s, true, outFile)
        }
        if (sub === 'sign') {
          const r = await core.poroAction('signin', { dry })
          if (!asJson) return out(`${dry ? '[dry] ' : ''}${r.summary || '签到完成'}`, false, outFile)
          return out(r, true, outFile)
        }
        if (sub === 'claim') {
          const r = await core.poroAction('claimTiers', { dry })
          if (!asJson) return out(`${dry ? '[dry] ' : ''}${humanSteps(r.steps || [r])}`, false, outFile)
          return out(r, true, outFile)
        }
        if (sub === 'chest') {
          const r = await core.poroAction('chest', { dry })
          if (!asJson) return out(`${dry ? '[dry] ' : ''}${r.summary || '处理完成'}`, false, outFile)
          return out(r, true, outFile)
        }
        if (sub === 'exchange') {
          const r = await core.poroAction('exchange', { dry, goodsIds: goodsIds || undefined })
          if (!asJson) return out(`${dry ? '[dry] ' : ''}${humanSteps(r.steps || [r])}`, false, outFile)
          return out(r, true, outFile)
        }
        if (sub === 'run') {
          const r = await core.poroAction('runAll', { dry })
          if (!asJson) {
            const head = r.stoppedAt ? `在「${r.stoppedAt}」步骤停止` : '全部步骤执行完毕'
            return out(`${dry ? '[dry] ' : ''}一键领取：${head}\n${humanSteps(r.steps)}`, false, outFile)
          }
          return out(r, true, outFile)
        }
        if (sub === 'config') {
          let cfg
          if (args.clear) cfg = core.poroConfig({ op: 'clear' })
          else if (args.add || args.del) {
            const cur = core.poroConfig({ op: 'get' })
            let ids = cur.items.map((x) => x.goodsId)
            if (args.add) {
              const add = String(args.add).split(',').map((x) => parseInt(x, 10)).filter(Boolean)

              const known = {}
              try {
                const st = await core.getPoroStatus({})
                for (const it of st.shop.items) known[it.goodsId] = it.name
              } catch { /* 状态拿不到就只存 ID */ }
              for (const id of add) if (!ids.includes(id)) ids.push(id)
              cfg = core.poroConfig({ op: 'save', items: ids.map((id) => ({ goodsId: id, name: known[id] || '' })) })
            } else {
              const del = String(args.del).split(',').map((x) => parseInt(x, 10)).filter(Boolean)
              ids = ids.filter((id) => !del.includes(id))
              cfg = core.poroConfig({ op: 'save', items: cur.items.filter((x) => ids.includes(x.goodsId)) })
            }
          } else cfg = core.poroConfig({ op: 'get' })
          if (!asJson) {
            if (!cfg.items.length) return out('兑换配置为空。用 --add <goodsId[,goodsId]> 添加，--clear 清空。', false, outFile)
            return out(`兑换配置（${cfg.items.length} 件，更新于 ${cfg.updatedAt}）：\n  ${cfg.items.map((x) => `${x.goodsId} ${x.name || '?'}`).join('\n  ')}`, false, outFile)
          }
          return out(cfg, true, outFile)
        }
        process.stderr.write('用法：node cli/lol.js poro [status|sign|claim|chest|exchange|run|config]\n')
        process.exit(2)
      }
      case 'plans': {
        const list = await core.listPlans()
        if (!asJson) {
          if (!list.length) return out('还没有方案。用 --create 创建：node cli/lol.js plans --create "方案名" --skins 103014,2025', false, outFile)
          const lines = [`共 ${list.length} 个方案：`]
          for (const p of list) {
            lines.push(`  ${p.id}  ${p.name}  ${p.skinIds.length} 款  预算 ${p.budget.rp || '-'} 点券 / ${p.budget.mythic || '-'} 精萃`)
          }
          return out(lines.join('\n'), false, outFile)
        }
        return out({ plans: list }, true, outFile)
      }
      case 'plan': {
        const sub = args._[1] || 'list'
        if (sub === 'create') {
          const skinIds = String(args.skins || '').split(',').map(Number).filter(Boolean)
          const p = await core.savePlan({
            name: args.name || '未命名方案',
            skinIds,
            budget: { rp: Number(args.rp) || 0, mythic: Number(args.mythic) || 0 },
          })
          return out(asJson ? p : `已创建：${p.id}  ${p.name}（${p.skinIds.length} 款）`, asJson, outFile)
        }
        if (sub === 'show') {
          const id = args._[2] || args.id
          const p = await core.listPlans().then((l) => l.find((x) => x.id === id))
          if (!p) { process.stderr.write('方案不存在\n'); process.exit(2) }

          const col = await core.getCollection()
          const priceMap = await core.getPrices().catch(() => ({}))
          const items = p.skinIds.map((sid) => {
            let hit = null, champName = ''
            for (const c of col.champions) {
              const h = c.skins.find((s) => s.id === sid)
              if (h) { hit = h; champName = c.name; break }
            }
            const pr = priceMap[sid] || null
            return {
              skinId: sid,
              name: hit ? hit.name : String(sid),
              championName: champName,
              state: hit ? hit.state : 'none',
              owned: hit ? hit.owned : false,
              rp: pr && pr.rp != null ? pr.rp : null,
              originalRp: pr && pr.originalRp != null ? pr.originalRp : null,
            }
          })
          const total = items.filter((x) => !x.owned).reduce((s, x) => s + (x.rp || 0), 0)
          const result = {
            ...p,
            items,
            summary: {
              count: items.length,
              ownedCount: items.filter((x) => x.owned).length,
              lootCount: items.filter((x) => x.state === 'lootPermanent' || x.state === 'lootShard').length,
              totalRp: total,
              overBudget: p.budget.rp ? total > p.budget.rp : null,
            },
          }
          if (!asJson) {
            const lines = [`${p.name}  (${p.id})`]
            lines.push(
              `预算 ${p.budget.rp || '-'} 点券  ·  当前需 ${total} 点券` +
                (result.summary.overBudget ? '  ⚠️ 超预算' : '')
            )
            for (const x of items) {
              const tag =
                x.state === 'owned'
                  ? '已拥有'
                  : x.state === 'lootPermanent'
                    ? '战利品可解锁'
                    : x.state === 'lootShard'
                      ? '有碎片'
                      : ''
              lines.push(`  ${x.skinId}  ${x.name}  ${x.championName}  ${x.rp != null ? x.rp : '-'}  ${tag}`)
            }
            return out(lines.join('\n'), false, outFile)
          }
          return out(result, true, outFile)
        }
        if (sub === 'delete') {
          const id = args._[2] || args.id
          const ok = await core.deletePlan(id)
          return out(asJson ? { ok } : (ok ? '已删除' : '方案不存在'), asJson, outFile)
        }
        process.stderr.write('用法：plan create|show|delete\n')
        process.exit(2)
      }      case 'state': {
        const target = resolveStateFile({
          explicit: typeof args.file === 'string' ? args.file : '',
          cwd: process.cwd(),
          env: process.env,
        })
        let snapshot = null
        let readError = ''
        try {
          const raw = fs.readFileSync(target.file, 'utf8').replace(/^\uFEFF/, '')
          const parsed = JSON.parse(raw)
          if (parsed && typeof parsed === 'object' && !Array.isArray(parsed)) snapshot = parsed
          else readError = '状态快照内容不是对象'
        } catch (e) {
          readError = e && e.code === 'ENOENT' ? '' : (e && e.message) || '读取失败'
        }
        if (snapshot) return out(asJson ? snapshot : humanState(snapshot, target), asJson, outFile)
        let status = null
        try {
          status = await core.status({ force: !!args.force })
        } catch (e) {
          status = { connected: false, reason: (e && e.message) || '状态查询失败' }
        }
        const fallback = buildStateSnapshot({
          clientState: {
            connected: !!(status && status.connected),
            phase: '',
            stage: 'lobby',
            summoner: (status && status.summoner) || null,
            lobby: { exists: false },
          },
          ingameState: null,
          settings: null,
          gate: null,
          extra: {
            connection: status,
            recentError: status && status.connected ? null : (status && status.reason) || readError || null,
          },
        })
        const notice = '主程序未运行或尚未写出状态快照'
        if (asJson) return out({ ...fallback, snapshotAvailable: false, snapshotFile: target.file, notice }, true, outFile)
        const lines = [humanState(fallback, target), '', `${notice}（查找路径：${target.file}）`]
        if (readError) lines.push(`读取失败：${readError}`)
        return out(lines.join('\n'), false, outFile)
      }
      case 'current': {
        const s = await core.getCurrentSelection()
        if (!asJson) {
          if (!s.inChampSelect) return out(`不在选人阶段（当前：${s.phase || '未知'}）。${s.reason}`, false, outFile)
          return out(
            `选人阶段 · 英雄 ${s.championId} · 皮肤 ${s.skin && s.skin.name ? s.skin.name : s.selectedSkinId}`,
            false,
            null
          )
        }
        return out(s, true, outFile)
      }
      case 'help':
      default: {
        process.stdout.write(
          [
            'LeagueBuddy · 数据层 CLI',
            '',
            '  status                       连接状态',
            '  state [--json] [--file <路径>] 当前状态快照（userdata/ai-state.json）',
            '  collection [--json] [--full] 藏品（--full 带每款皮肤）',
            '  top [--limit N] [--json]     常用英雄榜（成就 × 对局）',
            '  stats [--mode M] [--count N] [--queue ID] [--min-samples N] [--json]  战绩统计',
            '  analyze --file|-text --json  清单分析（核心）',
            '  skin <skinId>                单品详情 + 是否已拥有 + 价格',
            '  champion <championId>        单英雄全部皮肤',
            '',
            '通用：--json 输出结构化；--out <file> 写文件；--force 忽略缓存',
            '',
          ].join('\n')
        )
        return
      }
    }
  } catch (e) {
    if (e.code === 'NEEDS_ELEVATION' && process.platform === 'win32' && !process.env.LOL_CLI_ELEVATED) {
      const ok = rerunElevated(argv)
      if (!ok) process.exit(3)
      return
    }
    process.stderr.write(`错误：${e.message}\n`)
    if (e.diagnose && e.diagnose.reason) process.stderr.write(`诊断：${e.diagnose.reason}\n`)
    process.exit(1)
  }
}

main()
