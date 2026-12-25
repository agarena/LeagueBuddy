// 客户端三页布局守护：房间 / BP 选人（英雄池·战绩查询·OP.GG）/ 进入游戏（历史·对局）
// 在 1440×900、1920×1080、2539×1199 三档下量测溢出、卡片越界、胜率与 KDA 重叠、页签切换后的框架一致性、近期对局行数。
// 单独运行：node tools/check-client-layout.mjs（不进 npm test）。
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { spawn } from 'node:child_process'
import { fileURLToPath } from 'node:url'
import { chromium } from 'playwright-core'

const __dirname = path.dirname(fileURLToPath(import.meta.url))
const ROOT = path.resolve(__dirname, '..')
const OUT = path.join(ROOT, '.tmp', 'client-layout')
const CHROME = process.env.CHROME_PATH || 'C:/Program Files/Google/Chrome/Application/chrome.exe'
const BASE = 'http://127.0.0.1:5199'
const VIEWPORTS = [
  { width: 1440, height: 900, name: '1440', rows: 5 },
  { width: 1920, height: 1080, name: '1920', rows: 6 },
  { width: 2539, height: 1199, name: '2539', rows: 8 },
]

fs.rmSync(OUT, { recursive: true, force: true })
fs.mkdirSync(OUT, { recursive: true })
if (!fs.existsSync(CHROME)) {
  console.error('Chrome not found:', CHROME)
  process.exit(2)
}

const failures = []
function check(ok, message) {
  if (ok) return true
  failures.push(message)
  console.log('  ✗ ' + message)
  return false
}

async function serverReady() {
  try {
    const res = await fetch(BASE + '/', { signal: AbortSignal.timeout(1500) })
    return res.ok
  } catch {
    return false
  }
}

async function ensureServer() {
  if (await serverReady()) return null
  const viteBin = path.join(ROOT, 'node_modules', 'vite', 'bin', 'vite.js')
  const child = spawn(process.execPath, [viteBin, '--host', '127.0.0.1', '--port', '5199', '--strictPort'], {
    cwd: ROOT,
    stdio: 'ignore',
    windowsHide: true,
  })
  const deadline = Date.now() + 30000
  while (Date.now() < deadline) {
    if (await serverReady()) return child
    await new Promise((resolve) => setTimeout(resolve, 400))
  }
  try { child.kill() } catch { /* ignore */ }
  throw new Error('Vite dev server did not start on ' + BASE)
}

function probeInPage(kind) {
  const vw = window.innerWidth
  const vh = window.innerHeight
  const rect = (sel) => {
    const el = document.querySelector(sel)
    if (!el) return null
    const r = el.getBoundingClientRect()
    return { top: Math.round(r.top), left: Math.round(r.left), w: Math.round(r.width), h: Math.round(r.height), sw: el.scrollWidth, cw: el.clientWidth, sh: el.scrollHeight, ch: el.clientHeight }
  }
  const root = document.querySelector(kind === 'room' ? '.lb-room' : kind === 'bp' ? '.lb-bp' : '.lb-ingame')
  const skip = (el) => el.closest('.d-bg, .ig-bg, .lb-bg, .d-tc-recent, .d-chat-list, .d-pool, .d-opgg-list, .d-opgg-detail, .d-board, .ig-lrows, .ig-sur-list, .ig-events-list, .lb-fr-list, .d-aram-panel')
  const overflow = []
  if (root) {
    for (const el of root.querySelectorAll('*')) {
      const s = getComputedStyle(el)
      const r = el.getBoundingClientRect()
      if (s.display === 'none' || s.visibility === 'hidden' || r.width === 0 || r.height === 0) continue
      if (skip(el)) continue
      if (r.right > vw + 1 || r.left < -1 || r.bottom > vh + 1 || r.top < -1) {
        overflow.push(`${(el.className || el.tagName).toString().slice(0, 48)} ${Math.round(r.left)},${Math.round(r.top)} ${Math.round(r.width)}x${Math.round(r.height)}`)
      }
    }
  }
  const overflowX = root ? root.scrollWidth > root.clientWidth + 1 : false
  const out = { overflow: overflow.slice(0, 8), overflowCount: overflow.length, overflowX, docOverflow: document.documentElement.scrollWidth > vw + 1 }

  if (kind === 'room') {
    const cards = [...document.querySelectorAll('.lb-wall .lb-pcard')].map((el) => {
      const er = el.getBoundingClientRect()
      const over = [...el.querySelectorAll('*')].some((k) => {
        if (k.closest('.lb-pcard-art') || k.classList.contains('.lb-pcard-art')) return false
        const kr = k.getBoundingClientRect()
        if (kr.width === 0 || kr.height === 0) return false
        return kr.right > er.right + 1 || kr.left < er.left - 1 || kr.bottom > er.bottom + 1 || kr.top < er.top - 1
      })
      return { w: Math.round(er.width), h: Math.round(er.height), over }
    })
    out.cards = cards
    out.badCards = cards.filter((c) => c.over).length
    out.friend = rect('.lb-friends')
    out.team = rect('.lb-team')
    out.wall = rect('.lb-wall')
  } else if (kind === 'bp') {
    out.frame = {
      stage: rect('.d-stage'),
      tabs: rect('.d-tabs'),
      panel: rect('.d-panel'),
      bar: rect('.d-bar'),
    }
    const cards = [...document.querySelectorAll('.d-tcard')].map((el) => ({ w: Math.round(el.getBoundingClientRect().width), h: Math.round(el.getBoundingClientRect().height), ovX: el.scrollWidth > el.clientWidth + 1, ovY: el.scrollHeight > el.clientHeight + 1, hidden: el.classList.contains('is-hidden') }))
    out.badCards = cards.filter((c) => !c.hidden && (c.ovX || c.ovY)).length
    out.metricOverlap = [...document.querySelectorAll('.d-tcard:not(.is-hidden)')].filter((c) => {
      const a = c.querySelector('.d-tc-wr')
      const b = c.querySelector('.d-tc-kda')
      return a && b && a.getBoundingClientRect().right > b.getBoundingClientRect().left + 1
    }).length
    const dataCard = document.querySelector('.d-tcard:not(.is-hidden)')
    out.rows = dataCard ? [...dataCard.querySelectorAll('.d-tr')].filter((el) => getComputedStyle(el).display !== 'none').length : 0
    const recent = dataCard ? dataCard.querySelector('.d-tc-recent') : null
    out.recentScroll = recent ? { sh: recent.scrollHeight, ch: recent.clientHeight } : null
    const board = document.querySelector('.d-board')
    out.boardOver = board ? board.scrollHeight - board.clientHeight : 0
    const pool = document.querySelector('.d-pool')
    if (pool) {
      const cells = [...pool.querySelectorAll('.d-champ')]
      const top = cells[0] ? Math.round(cells[0].getBoundingClientRect().top) : 0
      out.poolCols = cells.filter((c) => Math.abs(c.getBoundingClientRect().top - top) < 2).length
      out.poolOverX = pool.scrollWidth - pool.clientWidth
    }
    const grid = document.querySelector('.d-bgrid.aram')
    if (grid) {
      const slots = [...grid.querySelectorAll('.d-bslot')]
      const top = slots[0] ? Math.round(slots[0].getBoundingClientRect().top) : 0
      out.aramCols = slots.filter((s) => Math.abs(s.getBoundingClientRect().top - top) < 2).length
      out.aramSlots = slots.length
    }
  } else {
    const cards = [...document.querySelectorAll('.ig-board .d-tcard')].map((el) => ({ w: Math.round(el.getBoundingClientRect().width), h: Math.round(el.getBoundingClientRect().height), ovX: el.scrollWidth > el.clientWidth + 1, ovY: el.scrollHeight > el.clientHeight + 1 }))
    out.badCards = cards.filter((c) => c.ovX || c.ovY).length
    out.metricOverlap = [...document.querySelectorAll('.ig-board .d-tcard')].filter((c) => {
      const a = c.querySelector('.d-tc-wr')
      const b = c.querySelector('.d-tc-kda')
      return a && b && a.getBoundingClientRect().right > b.getBoundingClientRect().left + 1
    }).length
    const dataCard = document.querySelector('.ig-board .d-tcard')
    out.rows = dataCard ? [...dataCard.querySelectorAll('.d-tr')].filter((el) => getComputedStyle(el).display !== 'none').length : 0
    const recent = dataCard ? dataCard.querySelector('.d-tc-recent') : null
    out.recentScroll = recent ? { sh: recent.scrollHeight, ch: recent.clientHeight } : null
    const board = document.querySelector('.ig-board')
    out.boardOver = board ? board.scrollHeight - board.clientHeight : 0
    const lrows = [...document.querySelectorAll('.ig-lrow')]
    out.badLineups = lrows.filter((el) => el.scrollWidth > el.clientWidth + 1 || el.scrollHeight > el.clientHeight + 1).length
    const panels = [...document.querySelectorAll('.ig-live-bottom .ig-panel')]
    out.badPanels = panels.filter((el) => el.scrollHeight > el.clientHeight + 1 || el.scrollWidth > el.clientWidth + 1).length
    out.badSur = [...document.querySelectorAll('.ig-sur')].filter((el) => el.scrollHeight > el.clientHeight + 1).length
    out.liveGrid = rect('.ig-live-grid')
    out.lineup = rect('.ig-lineup')
    out.bottom = rect('.ig-live-bottom')
  }
  return out
}

async function main() {
  const child = await ensureServer()
  const userDataDir = path.join(os.tmpdir(), `lb-layout-chrome-${process.pid}-${Date.now()}`)
  const context = await chromium.launchPersistentContext(userDataDir, {
    executablePath: CHROME,
    headless: true,
    args: ['--no-first-run', '--no-default-browser-check'],
  })
  try {
    for (const vp of VIEWPORTS) {
      const errors = []
      const open = async (stage) => {
        const page = await context.newPage()
        await page.setViewportSize({ width: vp.width, height: vp.height })
        page.on('console', (msg) => {
          const text = String(msg.text())
          if (msg.type() === 'error' && !text.includes('ERR_UNKNOWN_URL_SCHEME') && !text.includes('Failed to load resource') && !text.includes('favicon')) errors.push(text)
        })
        page.on('pageerror', (err) => errors.push('PAGEERROR ' + err.message))
        await page.goto(`${BASE}/?mock=1&clientStage=${stage}`, { waitUntil: 'load' })
        await page.waitForTimeout(1800)
        return page
      }

      // 1) 房间页
      {
        const page = await open('party')
        const info = await page.evaluate(probeInPage, 'room')
        await page.screenshot({ path: path.join(OUT, `room-${vp.name}.png`) })
        check(info.overflowCount === 0 && !info.overflowX && !info.docOverflow, `房间 ${vp.name}：存在越界/横向溢出 ${info.overflow.slice(0, 4).join(' | ')}`)
        check(info.badCards === 0, `房间 ${vp.name}：${info.badCards} 张玩家卡内容溢出`)
        check(info.friend && info.team && info.wall && info.friend.h > 0 && info.team.h > 0, `房间 ${vp.name}：好友列 / 队伍合体缺失`)
        await page.close()
      }

      // 2) BP 选人页（英雄池 / 战绩查询 / OP.GG 三页签框架一致）
      {
        const page = await open('bp')
        const frames = []
        for (const tab of ['pool', 'stats', 'opgg']) {
          if (tab !== 'pool') await page.locator(`.d-tabs button[data-tab="${tab}"]`).click()
          await page.waitForTimeout(tab === 'opgg' ? 900 : 450)
          const info = await page.evaluate(probeInPage, 'bp')
          frames.push({ tab, frame: info.frame })
          await page.screenshot({ path: path.join(OUT, `bp-${tab}-${vp.name}.png`) })
          check(info.overflowCount === 0 && !info.overflowX && !info.docOverflow, `BP ${tab} ${vp.name}：存在越界/横向溢出 ${info.overflow.slice(0, 4).join(' | ')}`)
          check(info.badCards === 0, `BP ${tab} ${vp.name}：${info.badCards} 张战绩卡内容溢出`)
          if (tab === 'stats') {
            check(info.metricOverlap === 0, `BP 战绩查询 ${vp.name}：${info.metricOverlap} 张卡胜率与 KDA 重叠`)
            check(info.rows > 0, `BP 战绩查询 ${vp.name}：近期对局没有渲染出行`)
            check(info.recentScroll && info.recentScroll.ch > 0, `BP 战绩查询 ${vp.name}：近期战绩滚动区高度为 0`)
            check(info.boardOver <= 1, `BP 战绩查询 ${vp.name}：战绩板纵向溢出 ${info.boardOver}px`)
          }
          if (tab === 'pool') {
            check(info.poolOverX <= 1, `BP 英雄池 ${vp.name}：英雄池横向溢出 ${info.poolOverX}px`)
            if (vp.name === '1440') check(info.poolCols >= 8 && info.poolCols <= 12, `BP 英雄池 1440：列数异常 ${info.poolCols}`)
          }
        }
        const base = JSON.stringify(frames[0].frame)
        for (const item of frames.slice(1)) {
          check(JSON.stringify(item.frame) === base, `BP ${vp.name}：${item.tab} 页签的舞台/工具栏/面板位置与英雄池不一致`)
        }
        await page.close()
      }

      // 3) 大乱斗选人（备选池四列大卡）
      {
        const page = await open('aram')
        const info = await page.evaluate(probeInPage, 'bp')
        await page.screenshot({ path: path.join(OUT, `aram-${vp.name}.png`) })
        check(info.overflowCount === 0 && !info.overflowX && !info.docOverflow, `大乱斗 ${vp.name}：存在越界/横向溢出 ${info.overflow.slice(0, 4).join(' | ')}`)
        check(info.aramCols === 4, `大乱斗 ${vp.name}：备选池应为 4 列，实际 ${info.aramCols} 列`)
        check(info.aramSlots >= 12, `大乱斗 ${vp.name}：备选池卡片不足（${info.aramSlots}）`)
        await page.close()
      }

      // 4) 进入游戏页（历史 / 对局）
      {
        const page = await open('ingame')
        const history = await page.evaluate(probeInPage, 'ingame')
        await page.screenshot({ path: path.join(OUT, `ingame-history-${vp.name}.png`) })
        check(history.overflowCount === 0 && !history.overflowX && !history.docOverflow, `进入游戏·历史 ${vp.name}：存在越界/横向溢出 ${history.overflow.slice(0, 4).join(' | ')}`)
        check(history.badCards === 0, `进入游戏·历史 ${vp.name}：${history.badCards} 张战绩卡内容溢出`)
        check(history.metricOverlap === 0, `进入游戏·历史 ${vp.name}：${history.metricOverlap} 张卡胜率与 KDA 重叠`)
        check(history.rows > 0, `进入游戏·历史 ${vp.name}：近期对局没有渲染出行`)
        check(history.recentScroll && history.recentScroll.ch > 0, `进入游戏·历史 ${vp.name}：近期战绩滚动区高度为 0`)
        check(history.boardOver <= 1, `进入游戏·历史 ${vp.name}：战绩板纵向溢出 ${history.boardOver}px`)
        await page.locator('.ig-tabs button[data-tab="live"]').click()
        await page.waitForTimeout(500)
        const live = await page.evaluate(probeInPage, 'ingame')
        await page.screenshot({ path: path.join(OUT, `ingame-live-${vp.name}.png`) })
        check(live.overflowCount === 0 && !live.overflowX && !live.docOverflow, `进入游戏·对局 ${vp.name}：存在越界/横向溢出 ${live.overflow.slice(0, 4).join(' | ')}`)
        check(live.badLineups === 0, `进入游戏·对局 ${vp.name}：${live.badLineups} 行阵容内容溢出`)
        check(live.badPanels === 0, `进入游戏·对局 ${vp.name}：${live.badPanels} 个底部面板内容溢出`)
        check(live.badSur === 0, `进入游戏·对局 ${vp.name}：${live.badSur} 张投降卡内容溢出`)
        await page.close()
      }

      check(errors.length === 0, `${vp.name}：控制台报错 ${errors.slice(0, 3).join(' | ')}`)
      console.log(`[${vp.name}] 检查完成`)
    }
  } finally {
    await context.close()
    fs.rmSync(userDataDir, { recursive: true, force: true })
    if (child) {
      try { child.kill() } catch { /* ignore */ }
    }
  }
}

main().then(() => {
  if (failures.length) {
    console.log(`\n布局检查未通过：${failures.length} 项`)
    for (const item of failures) console.log(' - ' + item)
    process.exit(1)
  }
  console.log(`\n布局检查通过，截图在 ${OUT}`)
}).catch((err) => {
  console.error(err)
  process.exit(1)
})
