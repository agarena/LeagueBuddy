// 一次性生成静态快照：
//   1. 只读本机对局库，调用主项目现有统计口径输出四档模式的 stats / games / details JSON；
//   2. 从公共静态游戏数据镜像拉取当前对局需要的英雄、装备、技能、符文、海克斯强化图标并缓存到本地。
// 生成后实验页面只读 public/data 与 public/game-assets，不再访问客户端或网络。

import fs from 'node:fs/promises'
import https from 'node:https'
import os from 'node:os'
import path from 'node:path'
import { createRequire } from 'node:module'
import { fileURLToPath } from 'node:url'

const require = createRequire(import.meta.url)
const analysis = require('../../../core/matches/analysis.js')
const storeLib = require('../../../core/matches/store.js')

const experimentRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..')
const dataOut = path.join(experimentRoot, 'public', 'data')
const assetsOut = path.join(experimentRoot, 'public', 'game-assets')

const MODES = ['normal', 'solo', 'flex', 'aram']
const SAMPLE_COUNT = 1000
const MINIMUM_SAMPLE = 5
const FALLBACK_DD_VERSION = '16.24.1'
const CDRAGON_DEFAULT = 'https://raw.communitydragon.org/latest/plugins/rcp-be-lol-game-data/global/default/'
const CDRAGON_ZH = 'https://raw.communitydragon.org/latest/plugins/rcp-be-lol-game-data/global/zh_cn/v1/'
const DDRAGON_CDN = 'https://ddragon.leagueoflegends.com/cdn/'

const argv = process.argv.slice(2)
const argValue = (flag) => {
  const index = argv.indexOf(flag)
  return index >= 0 && argv[index + 1] && !argv[index + 1].startsWith('--') ? argv[index + 1] : null
}
const refreshAssets = argv.includes('--refresh-assets')
const repairAssets = argv.includes('--repair-assets')
const skipAssets = argv.includes('--skip-assets')

const roaming = process.env.APPDATA || path.join(os.homedir(), 'AppData', 'Roaming')
const defaultDataDir = process.env.LEAGUEBUDDY_DATA_DIR || path.join(roaming, 'leaguebuddy', 'db')
const dataDir = path.resolve(argValue('--data-dir') || defaultDataDir)

async function writeJson(file, value) {
  await fs.mkdir(path.dirname(file), { recursive: true })
  await fs.writeFile(file, JSON.stringify(value), 'utf8')
}

function httpGet(url, redirects = 5) {
  return new Promise((resolve, reject) => {
    const req = https.get(url, { headers: { 'User-Agent': 'LeagueBuddyStatsLab/0.1', Accept: '*/*' } }, (res) => {
      if ([301, 302, 303, 307, 308].includes(res.statusCode) && res.headers.location && redirects > 0) {
        res.resume()
        resolve(httpGet(new URL(res.headers.location, url).href, redirects - 1))
        return
      }
      const chunks = []
      res.on('data', (chunk) => chunks.push(chunk))
      res.on('end', () => resolve({ status: res.statusCode, body: Buffer.concat(chunks), type: res.headers['content-type'] || '' }))
    })
    req.setTimeout(20000, () => req.destroy(new Error(`timeout ${url}`)))
    req.on('error', reject)
  })
}

async function fetchJson(url) {
  const res = await httpGet(url)
  if (res.status !== 200) throw new Error(`HTTP ${res.status} ${url}`)
  return JSON.parse(res.body.toString('utf8'))
}

async function fetchBuffer(url) {
  const res = await httpGet(url)
  if (res.status !== 200) return null
  return res.body
}

async function runPool(items, concurrency, worker) {
  let cursor = 0
  const runners = Array.from({ length: Math.min(concurrency, items.length) }, async () => {
    while (cursor < items.length) {
      const index = cursor
      cursor += 1
      await worker(items[index])
    }
  })
  await Promise.all(runners)
}

function collectUsage(store) {
  const used = {
    champions: new Set(),
    items: new Set(),
    spells: new Set(),
    augments: new Set(),
  }
  for (const participants of Object.values(store.participants || {})) {
    for (const p of participants || []) {
      if (Number(p.championId) > 0) used.champions.add(Number(p.championId))
      for (const itemId of p.items || []) if (Number(itemId) > 0) used.items.add(Number(itemId))
      for (const spellId of p.spells || []) if (Number(spellId) > 0) used.spells.add(Number(spellId))
      for (const augmentId of p.augments || []) if (Number(augmentId) > 0) used.augments.add(Number(augmentId))
    }
  }
  return used
}

async function buildStatsSnapshot(store, storeFile) {
  const detailsDir = path.join(dataOut, 'details')
  await fs.rm(detailsDir, { recursive: true, force: true })
  await fs.mkdir(detailsDir, { recursive: true })

  const now = Date.now()
  const modes = {}
  let detailFiles = 0

  for (const mode of MODES) {
    const stats = analysis.computeStatsFromStore(store, {
      mode,
      count: SAMPLE_COUNT,
      minimumSample: MINIMUM_SAMPLE,
      now,
    })
    const games = analysis.listGamesFromStore(store, { mode, count: SAMPLE_COUNT })
    await writeJson(path.join(dataOut, `stats-${mode}.json`), stats)
    await writeJson(path.join(dataOut, `games-${mode}.json`), games)

    for (const row of games.games) {
      const detail = analysis.gameDetailFromStore(store, { gameId: row.gameId })
      await writeJson(path.join(detailsDir, `${row.gameId}.json`), detail)
      detailFiles += 1
    }

    modes[mode] = {
      summary: stats.summary,
      championCount: stats.champions.length,
      teammateCount: stats.teammates.length,
      listGames: games.games.length,
      filteredTotal: games.filteredTotal,
      recommendationEligible: !!stats.recommendation?.eligible,
    }
  }

  const meta = {
    generatedAt: new Date(now).toISOString(),
    snapshotEpoch: now,
    source: 'local-store-snapshot',
    storeFile: storeFile ? path.basename(storeFile) : null,
    puuid: store.puuid || null,
    serverId: store.serverId || null,
    storeUpdatedAt: store.updatedAt || null,
    storedGames: Object.keys(store.games || {}).length,
    sample: { requestedCount: SAMPLE_COUNT, minimumSample: MINIMUM_SAMPLE },
    modeOrder: analysis.computeStatsFromStore(store, { mode: 'normal', count: SAMPLE_COUNT, minimumSample: MINIMUM_SAMPLE, now }).modeOrder,
    detailFiles,
    modes,
  }
  await writeJson(path.join(dataOut, 'meta.json'), meta)
  return { meta, usage: collectUsage(store) }
}

async function buildAssetsSnapshot(used) {
  const assetsFile = path.join(dataOut, 'assets.json')
  if (!refreshAssets && !repairAssets) {
    try {
      const stat = await fs.stat(assetsFile)
      if (stat.size > 0) return { skipped: true, assetsFile }
    } catch {
      /* 首次生成 */
    }
  }

  let version = FALLBACK_DD_VERSION
  try {
    const versions = await fetchJson('https://ddragon.leagueoflegends.com/api/versions.json')
    if (Array.isArray(versions) && versions[0]) version = versions[0]
  } catch {
    /* 用兜底版本 */
  }

  const [championSummary, summoner, runesReforged, cherryAugments] = await Promise.all([
    fetchJson(`${CDRAGON_ZH}champion-summary.json`),
    fetchJson(`${DDRAGON_CDN}${version}/data/zh_CN/summoner.json`),
    fetchJson(`${DDRAGON_CDN}${version}/data/zh_CN/runesReforged.json`),
    fetchJson(`${CDRAGON_ZH}cherry-augments.json`),
  ])

  const champions = {}
  for (const entry of championSummary || []) {
    const id = Number(entry && entry.id)
    if (!Number.isFinite(id) || id <= 0 || !entry.name) continue
    champions[id] = {
      name: String(entry.name),
      alias: entry.alias ? String(entry.alias) : '',
      icon: `/game-assets/v1/champion-icons/${id}.png`,
    }
  }

  const spells = {}
  for (const entry of Object.values((summoner && summoner.data) || {})) {
    const id = Number(entry && entry.key)
    if (!Number.isFinite(id) || id <= 0 || !entry.name) continue
    spells[id] = {
      name: String(entry.name),
      icon: `/game-assets/spells/${id}.png`,
    }
  }

  const perks = {}
  const perkStyles = {}
  const runeTasks = []
  for (const style of runesReforged || []) {
    if (!style || !Number.isFinite(Number(style.id))) continue
    const styleId = Number(style.id)
    if (style.icon) {
      perkStyles[styleId] = { name: String(style.name || ''), icon: `/game-assets/rune-styles/${styleId}.png` }
      runeTasks.push({
        key: `rune-style:${styleId}`,
        url: `https://ddragon.leagueoflegends.com/cdn/img/${style.icon}`,
        dest: path.join(assetsOut, 'rune-styles', `${styleId}.png`),
      })
    }
    for (const slot of style.slots || []) {
      for (const rune of slot.runes || []) {
        const runeId = Number(rune && rune.id)
        if (!Number.isFinite(runeId) || runeId <= 0) continue
        if (rune.icon) {
          perks[runeId] = { name: String(rune.name || ''), icon: `/game-assets/runes/${runeId}.png` }
          runeTasks.push({
            key: `rune:${runeId}`,
            url: `https://ddragon.leagueoflegends.com/cdn/img/${rune.icon}`,
            dest: path.join(assetsOut, 'runes', `${runeId}.png`),
          })
        }
      }
    }
  }

  const augments = {}
  const augmentTasks = []
  const augmentById = new Map()
  for (const entry of Array.isArray(cherryAugments) ? cherryAugments : cherryAugments?.augments || []) {
    const id = Number(entry && entry.id)
    if (!Number.isFinite(id) || id <= 0) continue
    const name = entry.name || entry.nameTRA || ''
    const iconPath = entry.augmentSmallIconPath || entry.augmentLargeIconPath || ''
    if (!name && !iconPath) continue
    augments[id] = { name: String(name), icon: `/game-assets/augments/${id}.png` }
    augmentById.set(id, iconPath)
  }
  for (const augmentId of used.augments) {
    const iconPath = augmentById.get(augmentId)
    if (!iconPath) continue
    const rel = String(iconPath).replace('/lol-game-data/assets/', '').toLowerCase()
    augmentTasks.push({
      key: `augment:${augmentId}`,
      url: `${CDRAGON_DEFAULT}${rel}`,
      dest: path.join(assetsOut, 'augments', `${augmentId}.png`),
    })
  }

  const spellTasks = [...used.spells]
    .map((id) => {
      const entry = Object.values((summoner && summoner.data) || {}).find((s) => Number(s && s.key) === id)
      if (!entry?.image?.full) return null
      return {
        key: `spell:${id}`,
        url: `${DDRAGON_CDN}${version}/img/spell/${entry.image.full}`,
        dest: path.join(assetsOut, 'spells', `${id}.png`),
      }
    })
    .filter(Boolean)

  const itemTasks = [...used.items].map((id) => ({
    key: `item:${id}`,
    url: `${DDRAGON_CDN}${version}/img/item/${id}.png`,
    dest: path.join(assetsOut, 'v1', 'item-icons', `${id}.png`),
  }))
  const championTasks = [...used.champions].map((id) => ({
    key: `champion:${id}`,
    url: `${CDRAGON_DEFAULT}v1/champion-icons/${id}.png`,
    dest: path.join(assetsOut, 'v1', 'champion-icons', `${id}.png`),
  }))

  const tasks = [...championTasks, ...itemTasks, ...spellTasks, ...runeTasks, ...augmentTasks]
  const missing = []
  let downloaded = 0
  let cached = 0

  await runPool(tasks, 8, async (task) => {
    if (!refreshAssets) {
      try {
        const stat = await fs.stat(task.dest)
        if (stat.size > 0) {
          cached += 1
          return
        }
      } catch {
        /* 需下载 */
      }
    }
    try {
      const buffer = await fetchBuffer(task.url)
      if (!buffer || !buffer.length) {
        missing.push(task.key)
        return
      }
      await fs.mkdir(path.dirname(task.dest), { recursive: true })
      await fs.writeFile(task.dest, buffer)
      downloaded += 1
    } catch (error) {
      missing.push(`${task.key} (${error.message})`)
    }
  })

  const assets = {
    fetchedAt: new Date().toISOString(),
    source: 'static-assets-snapshot',
    dataVersion: version,
    champions,
    perks,
    perkStyles,
    spells,
    augments,
  }
  await writeJson(assetsFile, assets)
  return {
    skipped: false,
    version,
    champions: Object.keys(champions).length,
    perks: Object.keys(perks).length,
    perkStyles: Object.keys(perkStyles).length,
    spells: Object.keys(spells).length,
    augments: Object.keys(augments).length,
    iconTasks: tasks.length,
    downloaded,
    cached,
    missing: missing.slice(0, 20),
    missingCount: missing.length,
  }
}

async function main() {
  let store = null
  let storeFile = null
  try {
    const loaded = storeLib.loadLatestStore({ dataDir })
    store = loaded.store
    storeFile = loaded.file
  } catch (error) {
    throw new Error(`读取本机对局库失败（${dataDir}）：${error.message}`)
  }
  if (!store || !Object.keys(store.games || {}).length) {
    throw new Error(`本机对局库为空或不存在：${dataDir}。可用 --data-dir 指定目录。`)
  }

  console.log(`[snapshot] 对局库：${storeFile}（${Object.keys(store.games).length} 场）`)
  const { meta } = await buildStatsSnapshot(store, storeFile)
  console.log(`[snapshot] 已生成四档模式统计与对局列表，详情文件 ${meta.detailFiles} 个，输出 ${dataOut}`)
  for (const [mode, info] of Object.entries(meta.modes)) {
    console.log(
      `[snapshot] ${mode}: ${info.summary.games} 场 / 胜率 ${(info.summary.winRate * 100).toFixed(1)}% / 英雄 ${info.championCount} / 队友 ${info.teammateCount}`
    )
  }

  const used = collectUsage(store)
  if (skipAssets) {
    console.log('[snapshot] 已跳过素材生成（--skip-assets）')
  } else {
    const assetInfo = await buildAssetsSnapshot(used)
    console.log('[snapshot] 素材：', JSON.stringify(assetInfo))
  }
}

main().catch((error) => {
  console.error('[snapshot] 失败：', error.message)
  process.exitCode = 1
})
