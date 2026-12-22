'use strict'

const fs = require('node:fs')
const path = require('node:path')
const crypto = require('node:crypto')
const https = require('node:https')
const zlib = require('node:zlib')
const FRAGMENTS = require('../data/poro-fragments.json')
const SHOP_IMAGES = require('../data/poro-shop-images.json')
const SHOP_IMAGE_FILES = new Set((SHOP_IMAGES && SHOP_IMAGES.files) || [])

let dataDir = null
function configure({ dataDir: dir } = {}) {
  dataDir = dir || dataDir
}

const AMS_SIGN_ACT = '510196'
const AMS_SIGN_FLOW = '901066'
const AMS_CLAIM_ACT = '109144'
const AMS_CLAIM_FLOW_STAGE = '356172'
const WX_TARGET_APPID = 'wx35a4657522d31151'
const CHEST_PROP_ID = '338943'
const CHEST_ACT_ID = '22565'
const SHOP_ACT_ID = '4719'
const SHOP_DH_ACT_ID = '4718'
const DAOJU_MAIN = 'https://apps.game.qq.com/daoju/igw/main/'
const REF_SHOP = 'https://lol.qq.com/taskcenter/view/dailytask/luckmall.html'
const REF_SIGN = 'https://lol.qq.com/taskcenter/view/dailytask/dailysign.html'
const REF_MALL = 'https://lol.qq.com/act/mall/index-list.html'
const REF_TASK = 'https://lol.qq.com/taskcenter/view/dailytask/new_index.html'
const TASK_URL = 'https://lol.sw.game.qq.com/lol/lwdcommact/a20220614spiraTask/a20220614spiraTask/getTasks'

const LEGACY_AREA = {
  HN1: 1, HN2: 3, HN3: 4, HN4: 5, HN5: 7, HN6: 8, HN7: 10, HN8: 11, HN9: 13,
  HN10: 14, HN11: 15, HN12: 17, HN13: 18, HN14: 19, HN15: 22, HN16: 23,
  HN17: 24, HN18: 25, HN19: 27, WT1: 2, WT2: 6, WT3: 9, WT4: 12, WT5: 16,
  WT6: 20, WT7: 26, EDU1: 21, BGP1: 30, BGP2: 31,
}

const AREA_NAME = {
  1: '艾欧尼亚', 2: '比尔吉沃特', 3: '祖安', 4: '诺克萨斯', 5: '班德尔城',
  6: '德玛西亚', 7: '皮尔特沃夫', 8: '战争学院', 9: '弗雷尔卓德', 10: '巨神峰',
  11: '雷瑟守备', 12: '无畏先锋', 13: '裁决之地', 14: '黑色玫瑰', 15: '暗影岛',
  16: '恕瑞玛', 17: '钢铁烈阳', 18: '水晶之痕', 19: '均衡教派', 20: '扭曲丛林',
  21: '教育网专区', 22: '影流', 23: '守望之海', 24: '征服之海', 25: '卡拉曼达',
  26: '巨龙之巢', 27: '皮城警备', 30: '男爵领域', 31: '峡谷之巅',
}

function err(code, message) {
  return Object.assign(new Error(message), { code })
}
const sleep = (ms) => new Promise((r) => setTimeout(r, ms))

function req(url, { method = 'GET', headers = {}, body = null, timeout = 15000 } = {}) {
  return new Promise((resolve) => {
    const u = new URL(url)
    const r = https.request(
      {
        hostname: u.hostname,
        port: u.port || 443,
        path: u.pathname + u.search,
        method,
        headers,
        agent: u.hostname === '127.0.0.1' ? _lcuAgent : undefined,
        rejectUnauthorized: false,
      },
      (res) => {
        const chunks = []
        res.on('data', (c) => chunks.push(c))
        res.on('end', () => {
          let buf = Buffer.concat(chunks)
          const enc = String(res.headers['content-encoding'] || '').toLowerCase()
          try {
            if (enc.includes('gzip')) buf = zlib.gunzipSync(buf)
            else if (enc.includes('br')) buf = zlib.brotliDecompressSync(buf)
            else if (enc.includes('deflate')) buf = zlib.inflateSync(buf)
          } catch { /* 解压失败按原文处理 */ }
          resolve({ status: res.statusCode, text: buf.toString('utf8') })
        })
      }
    )
    r.on('error', (e) => resolve({ status: 0, error: String(e) }))
    r.setTimeout(timeout, () => {
      r.destroy()
      resolve({ status: 0, error: 'timeout' })
    })
    if (body) r.write(body)
    r.end()
  })
}
const _lcuAgent = new https.Agent({ rejectUnauthorized: false })

async function lcuGet(conn, route) {
  const token = Buffer.from(`riot:${conn.token}`).toString('base64')
  const r = await req(`https://127.0.0.1:${conn.port}${route}`, {
    headers: { Authorization: `Basic ${token}` },
  })
  if (r.status !== 200) throw err('LCU_FAIL', `客户端接口 ${route} 暂不可用（${r.status}）`)
  try {
    return JSON.parse(r.text)
  } catch {
    throw err('LCU_JSON', `客户端接口 ${route} 返回异常`)
  }
}

function evalLiteral(text, varName) {
  const m = text && text.match(new RegExp(varName + '\\s*=\\s*'))
  if (!m) return null
  const open = text.indexOf('{', m.index + m[0].length)
  if (open < 0) return null
  let depth = 0
  let end = -1
  let inStr = null
  let esc = false
  for (let i = open; i < text.length; i++) {
    const ch = text[i]
    if (inStr) {
      if (esc) esc = false
      else if (ch === '\\') esc = true
      else if (ch === inStr) inStr = null
      continue
    }
    if (ch === '"' || ch === "'") { inStr = ch; continue }
    if (ch === '{') depth++
    else if (ch === '}') { depth--; if (!depth) { end = i; break } }
  }
  if (end < 0) return null
  try {
    return new Function('return ' + text.slice(open, end + 1))()
  } catch {
    return null
  }
}

function ameCSRFToken(cookieStr) {
  const m = cookieStr.match(/(?:^|;\s*)skey=([^;]*)/)
  const key = m && m[1] ? m[1] : 'a1b2c3'
  let hash = 5381
  for (let i = 0, len = key.length; i < len; ++i) hash += (hash << 5) + key.charCodeAt(i)
  return String(hash & 2147483647)
}

function mallCsrfToken(cookieStr) {
  const pick = (name) => {
    const m = cookieStr.match(new RegExp('(?:^|;\\s*)' + name + '=([^;]*)'))
    return m && m[1] ? m[1] : ''
  }
  const key = pick('skey') || pick('access_token') || 'a1b2c3'
  let hash = 5381
  for (let i = 0, len = key.length; i < len; ++i) hash += (hash << 5) + key.charCodeAt(i)
  return String(hash & 2147483647)
}

let chain = Promise.resolve()
function enqueue(write) {
  const run = chain.then(async () => {
    await sleep(write ? 1000 : 600)
    return write
  })
  chain = run.catch(() => {})
  return run
}

let credCache = { at: 0, cred: null }
const CRED_TTL = 10 * 60 * 1000

function pickTencentRelay(relay) {
  if (!relay || typeof relay !== 'object') return {}
  const direct = relay['https://lol.qq.com']
  if (direct && typeof direct === 'object') return direct
  for (const [key, value] of Object.entries(relay)) {
    if (value && typeof value === 'object' && /^https?:\/\/lol\.qq\.com\/?$/i.test(key)) return value
  }
  return {}
}

function parseTencentCredential(relay) {
  const c = pickTencentRelay(relay)
  const rawType = c.acctype == null ? '' : String(c.acctype).trim()
  let cookie = null
  let kind = null
  let roleid = null
  if (c.openid && c.access_token && c.appid) {
    const acctype = rawType || (c.uin ? 'qq' : 'wx')
    cookie = `acctype=${acctype}; openid=${c.openid}; access_token=${c.access_token}; appid=${c.appid}`
    kind = /^(wx|weixin)$/i.test(acctype) ? 'wx' : 'qq'
    roleid = String(c.openid)
  } else if (c.uin && c.skey) {
    cookie = `uin=${c.uin}; skey=${c.skey}`
    kind = 'qq'
    roleid = String(c.uin).replace(/^o/i, '').replace(/^0+/, '')
  }
  if (!cookie) return null
  return { cookie, kind, roleid }
}

async function getCredential(conn, { force = false } = {}) {
  if (!force && credCache.cred && Date.now() - credCache.at < CRED_TTL) return credCache.cred
  const relay = await lcuGet(conn, '/lol-tencent-cookie-relay/v1/tft-cookies')
  const parsed = parseTencentCredential(relay)
  if (!parsed) {
    throw err('NO_CREDENTIAL', '未取得腾讯登录态（请确认客户端已登录到大厅）')
  }
  const { cookie, kind, roleid } = parsed

  const auth = await lcuGet(conn, '/lol-rso-auth/v1/authorization')
  const platform = (auth && auth.currentPlatformId) || (conn && conn.rsoPlatformId) || ''
  const stripNew = (value) => String(value || '').replace(/_NEW$/, '')
  const originals = [stripNew(auth && auth.originalPlatformId), stripNew(conn && conn.originalRsoPlatformId)].filter(Boolean)
  const candidates = [platform, ...originals, platform === 'TJ101' ? 'WT4' : null]
  let area = 0
  let areaFrom = null
  for (const name of candidates) {
    if (name && LEGACY_AREA[name]) {
      area = LEGACY_AREA[name]
      areaFrom = 'legacy:' + name
      break
    }
  }

  const cred = { cookie, kind, roleid, area, areaFrom, verified: true }

  const probe = async (a) => {
    const j = await daojuGet(cred, [
      '_service=welink.usertask.QueryLolCloudTicket',
      'acctid=A100213',
      'id=1,3',
      `area=${a},${a}`,
      'level=1',
      '_biz_code=lol',
    ])
    return j && String(j.ret_code) === '0' && j.data && j.data.summonerLevel
      ? { area: a, level: Number(j.data.summonerLevel) }
      : null
  }
  const hits = []
  if (area) {
    const first = await probe(area)
    if (first) hits.push(first)
  }
  if (!hits.length) {
    for (const a of new Set(Object.values(LEGACY_AREA))) {
      if (a === area) continue
      const h = await probe(a)
      if (h) hits.push(h)
      await sleep(800)
    }
  }
  if (!hits.length) {
    if (!area) throw err('NO_AREA', `无法识别当前大区（平台 ${platform || '未知'}）`)
    throw err('NO_WALLET', '未能在任何大区匹配到本账号钱包')
  }
  const best = hits.sort((x, y) => y.level - x.level)[0]
  cred.area = best.area
  const baseFrom = areaFrom || `fingerprint:${platform || 'unknown'}`
  cred.areaFrom = baseFrom + (hits.length > 1 ? `+fingerprint(ambiguous,${best.area} level最高)` : '+fingerprint')
  cred.ambiguous = hits.length > 1
  cred.walletLevel = best.level
  credCache = { at: Date.now(), cred }
  return cred
}

function daojuQuery(cred, parts) {
  const query = Array.isArray(parts) ? parts.slice() : []
  if (cred && cred.kind === 'qq' && !query.includes('_need_trans_gopenid=1')) query.push('_need_trans_gopenid=1')
  return query.join('&')
}

async function daojuGet(cred, parts, { referer = REF_SHOP } = {}) {
  const q = daojuQuery(cred, parts)
  const r = await enqueue(
    req(`${DAOJU_MAIN}?${q}`, { headers: { Cookie: cred.cookie, Referer: referer } })
  )
  if (r.status !== 200) throw err('DAOJU_HTTP', `商城接口暂不可用（${r.status}）`)
  try {
    return JSON.parse(r.text)
  } catch {
    throw err('DAOJU_JSON', '商城接口返回异常')
  }
}

async function amsDesc(actId) {
  const idStr = String(actId)
  const num = Number(idStr)
  const modern = `https://lol.qq.com/comm-htdocs/js/ams/actDesc/${idStr.slice(-3)}/${idStr}/act.desc.js`
  const legacy = `https://lol.qq.com/comm-htdocs/js/ams/v0.2R02/act/${idStr}/act.desc.js`
  const urls = num < 125300 ? [legacy, modern] : [modern, legacy]
  let lastStatus = 0
  for (const url of urls) {
    const r = await req(url)
    lastStatus = r.status
    if (r.status !== 200) continue
    const desc = evalLiteral(r.text, `ams_actdesc_${idStr}`) || evalLiteral(r.text, 'ams_actdesc')
    if (desc && desc.sAmePcUrl) return desc
  }
  throw err('AMS_DESC', `活动配置获取失败（act.desc，HTTP ${lastStatus}）`)
}

async function amsPost(desc, cred, { actId, flowId, action, extra = {}, referer = REF_SIGN }) {
  let ep = String(desc.sAmePcUrl || '')
  if (ep && !ep.startsWith('https://')) ep = 'https://' + ep
  const sdep = desc.sServiceDepartment || ''
  const url = new URL(ep)
  url.searchParams.set('ameVersion', '0.3')
  url.searchParams.set('sServiceType', desc.sServiceType || 'lol')
  url.searchParams.set('iActivityId', String(actId))
  if (sdep) {
    url.searchParams.set('sServiceDepartment', sdep)
    url.searchParams.set('set_info', sdep)
  }
  if (desc.sSDID) url.searchParams.set('sSDID', desc.sSDID)
  const body = new URLSearchParams({
    iActivityId: String(actId),
    iFlowId: String(flowId),
    g_tk: ameCSRFToken(cred.cookie),
    xhr: 'true',
    sServiceType: desc.sServiceType || 'lol',
    sServiceDepartment: sdep,
    iArea: String(cred.area),
    action,
    ...extra,
  }).toString()
  const r = await enqueue(
    req(url.toString(), {
      method: 'POST',
      headers: { Cookie: cred.cookie, Referer: referer, 'Content-Type': 'application/x-www-form-urlencoded' },
      body,
    })
  )
  if (r.status !== 200) throw err('AMS_HTTP', `AMS 接口暂不可用（${r.status}）`)
  try {
    return JSON.parse(r.text)
  } catch {
    throw err('AMS_JSON', 'AMS 接口返回异常')
  }
}

async function fetchSigninConfig() {
  const ym = new Date(Date.now() + 8 * 3600e3).toISOString().slice(0, 7).replace('-', '')
  const r = await req(`https://lol.qq.com/act/a20170405signin/publish/LOL_SignInReward_${ym}.js`)
  const cfg = evalLiteral(r.text, 'LOLSignInReward')
  if (!cfg) throw err('SIGN_CONFIG', '当月签到礼包表获取失败')
  return { month: Number(ym), cfg }
}

function buildSigninTiers(stageRewards, perTier, signedDayCount) {
  const tiers = (stageRewards || []).map((g) => {
    const stage = Number(g.stage) || 0
    const st = perTier[stage] || { total: 1, remain: 0, used: 0, expired: true }
    const total = st.total > 0 ? st.total : 1
    const unlocked = signedDayCount >= stage
    const received = st.used === total && st.remain === 0 && !st.expired
    return {
      stage,
      rewards: (g.rewards || []).map((x) => `${x.name}×${x.amount}`).join('、') || g.name || '',
      unlocked,
      total,
      remain: st.remain,
      used: st.used,
      expired: st.expired,
      received,
      claimable: false,
    }
  })
  const firstUnreceived = tiers.find((tier) => !tier.received)
  if (firstUnreceived && firstUnreceived.unlocked) firstUnreceived.claimable = true
  return tiers
}

async function fetchSignin(cred) {
  const desc = await amsDesc(AMS_SIGN_ACT)

  const sign = await amsPost(desc, cred, { actId: AMS_SIGN_ACT, flowId: AMS_SIGN_FLOW, action: 'SignIn' })
  const datesMsg = sign && sign.modRet && sign.modRet.SignIn && sign.modRet.SignIn.msg
  if (!datesMsg) throw err('SIGN_DATES', (sign && sign.flowRet && sign.flowRet.sMsg) || '签到日期获取失败')
  const claim = await amsPost(desc, cred, { actId: AMS_SIGN_ACT, flowId: AMS_SIGN_FLOW, action: 'GetClaimStatus' })
  const statusMsg = claim && claim.modRet && claim.modRet.GetClaimStatus && claim.modRet.GetClaimStatus.msg
  if (!statusMsg || typeof statusMsg !== 'object') {
    throw err('SIGN_STATUS', (claim && claim.flowRet && claim.flowRet.sMsg) || '签到档位状态获取失败')
  }
  const signedDates = String(datesMsg)
    .split(',')
    .map((x) => parseInt(x, 10))
    .filter((x) => x > 0)
  const perTier = {}
  for (const [k, v] of Object.entries(statusMsg)) {
    if (/^\d+$/.test(String(k)) && v && typeof v === 'object') {
      perTier[Number(k)] = {
        total: Number(v.total) || 0,
        remain: Number(v.remain) || 0,
        used: Number(v.used) || 0,
        expired: truthyFlag(v.expire),
      }
    }
  }
  const initialFinished = truthyFlag(statusMsg.initial_finished)
  const { month, cfg } = await fetchSigninConfig()
  const today = new Date(Date.now() + 8 * 3600e3).getUTCDate()
  const stageRewards = (cfg && cfg['stage-reward']) || []
  const tiers = buildSigninTiers(stageRewards, perTier, signedDates.length)
  return {
    month,
    signedDates,
    signedToday: signedDates.includes(today),
    days: signedDates.length,
    tiers,
    initialReward:
      cfg && cfg['initial-reward']
        ? (cfg['initial-reward'].rewards || []).map((x) => `${x.name}×${x.amount}`).join('、')
        : '',
    initialFinished,
  }
}

const CHEST_FIELDS_VARIANTS = [
  'fields=userLeft',
  'fields=userLeft,buyMax',
  'fields=userLeft,price',
  'fields=userLeft,name',
  'fields=userLeft,type',
  'fields=userLeft,saleType',
  'fields=userLeft,status',
]
let chestVariantIdx = Math.floor(Math.random() * 7)
async function fetchChest(cred) {
  const fields = CHEST_FIELDS_VARIANTS[chestVariantIdx++ % CHEST_FIELDS_VARIANTS.length]
  const j = await daojuGet(cred, [
    '_service=goods.hs.items',
    `_act_id=${CHEST_ACT_ID}`,
    `propid=${CHEST_PROP_ID}`,
    fields,
    'set=2',
    '_app_id=1006',
    '_biz_code=lol',
    `areaid=${cred.area}`,
    `roleid=${encodeURIComponent(cred.roleid)}`,
  ], { referer: REF_MALL })
  const left = j && j.data && j.data.goods && j.data.goods[0] && Number(j.data.goods[0].userLeft)
  if (!(left >= 0)) throw err('CHEST_STATUS', '未取得免费宝箱剩余次数')
  return { userLeft: left, claimable: left > 0 }
}

async function fetchChestFresh(cred) {
  const a = await fetchChest(cred)
  if (a.userLeft === 0) return a
  const b = await fetchChest(cred)
  return b.userLeft < a.userLeft ? b : a
}

async function fetchWallet(cred) {
  const j = await daojuGet(cred, [
    '_service=welink.usertask.QueryLolCloudTicket',
    'acctid=A100213',
    'id=1,3',
    `area=${cred.area},${cred.area}`,
    'level=1',
    '_biz_code=lol',
  ])
  if (!(j && String(j.ret_code) === '0' && j.data)) throw err('WALLET', (j && j.msg) || '余额查询失败')
  return {
    silver: Number(j.data['1']) || 0,
    gold: Number(j.data['3']) || 0,
    summonerLevel: Number(j.data.summonerLevel) || 0,
  }
}

function normalizeItemName(value) {
  return String(value || '')
    .replace(/[\s\-—_·:："'“”‘’()（）]/g, '')
    .replace(/碎片/g, '')
    .toLowerCase()
}

function buildOwnershipIndex(collection) {
  const champions = new Map()
  const skins = new Map()
  for (const champion of (collection && collection.champions) || []) {
    if (!champion) continue
    const id = Number(champion.id)
    if (id) champions.set(id, !!champion.owned)
    for (const skin of champion.skins || []) {
      if (skin && Number(skin.id)) skins.set(Number(skin.id), !!skin.owned)
    }
  }
  return { champions, skins }
}

function fragmentOwnership(fragment, ownership) {
  if (!fragment) return { targetOwned: null, targetOwnedKnown: false }
  if (!ownership) return { targetOwned: null, targetOwnedKnown: false }
  const map = fragment.type === 'skin' ? ownership.skins : ownership.champions
  const id = fragment.type === 'skin' ? Number(fragment.skinId) : Number(fragment.championId)
  if (!id || !map.has(id)) return { targetOwned: null, targetOwnedKnown: false }
  return { targetOwned: map.get(id), targetOwnedKnown: true }
}

function findFragmentForGoods(name) {
  const hay = normalizeItemName(name)
  if (!hay) return null
  for (const fragment of FRAGMENTS.items) {
    for (const target of [fragment.targetName, fragment.name]) {
      const needle = normalizeItemName(target)
      if (!needle) continue
      if (hay.includes(needle) || (hay.length >= 4 && needle.includes(hay))) return fragment
    }
  }
  return null
}

function shopImageOf(rawPic) {
  const value = String(rawPic || '').trim()
  if (!value) return { name: '', local: '', remote: '' }
  const clean = value.split('?')[0].split('#')[0]
  const name = clean.slice(clean.lastIndexOf('/') + 1)
  const local = name && SHOP_IMAGE_FILES.has(name) ? `./poro-shop/${name}` : ''
  let remote = ''
  if (/^https?:\/\//i.test(value)) remote = value
  else if (value.startsWith('//')) remote = `https:${value}`
  else if (/^\/?[\w.-]+\/[\w./-]+$/.test(value)) remote = `${SHOP_IMAGES.source}${name}`
  return { name, local, remote }
}

function truthyFlag(value) {
  return value === true || value === 1 || value === '1' || String(value).toLowerCase() === 'true'
}

function parseJsonp(text) {
  const raw = String(text || '').trim()
  if (!raw) return null
  try {
    return JSON.parse(raw)
  } catch {
    const m = raw.match(/^[^(]*\(([\s\S]*)\)\s*;?\s*$/)
    if (!m) return null
    try {
      return JSON.parse(m[1])
    } catch {
      return null
    }
  }
}

async function fetchTasks(cred) {
  const headers = { Cookie: cred.cookie, Referer: REF_TASK }
  let lastError = ''
  for (const suffix of ['&callback=lolTaskCallback', '']) {
    const r = await req(`${TASK_URL}?sArea=${encodeURIComponent(cred.area)}${suffix}`, { headers })
    if (r.status !== 200) {
      lastError = `HTTP ${r.status}`
      continue
    }
    const j = parseJsonp(r.text)
    if (!j) {
      lastError = '返回内容无法解析'
      continue
    }
    if (Number(j.code) !== 0) {
      lastError = `code ${j.code}${j.msg ? `：${j.msg}` : ''}`
      continue
    }
    const data = Array.isArray(j.data)
      ? j.data
      : (j.data && (j.data.taskList || j.data.tasks || j.data.list)) || null
    if (!Array.isArray(data)) {
      lastError = j.msg || '返回数据格式不符'
      continue
    }
    return data.map((task, index) => {
      const info = (task && task.taskinfo) || {}
      const taskData = (task && task.taskdata) || {}
      const giftItems = (task && task.taskgift && task.taskgift.content && task.taskgift.content.Item) || []
      return {
        id: String(info.id || task.id || `task-${index + 1}`),
        title: String(info.desc || info.name || '赏金魄罗任务'),
        remarks: String(info.remarks || ''),
        progress: Number(taskData.progress) || 0,
        target: Number(taskData.target) || 1,
        completed: !!taskData.isfinished,
        rewards: (Array.isArray(giftItems) ? giftItems : []).map((item) => {
          const name = item.name || item.sGoodsName || item.desc || '奖励'
          const num = item.num || item.amount || item.count || ''
          return num ? `${name}×${num}` : name
        }),
        icon: String(info.iconurl || ''),
      }
    })
  }
  throw err('TASK_FAIL', `任务状态读取失败（${lastError || '无响应'}）`)
}

async function fetchFragments(cred, { collection = null } = {}) {
  const codes = FRAGMENTS.items.map((item) => item.code)
  const areas = codes.map(() => cred.area).join(',')
  const j = await daojuGet(cred, [
    '_service=welink.usertask.QueryLolCloudTicket',
    'acctid=A100003',
    `id=${codes.join(',')}`,
    `area=${areas}`,
    '_biz_code=lol',
    '_need_trans_gopenid=1',
  ], { referer: REF_SHOP })
  if (!(j && String(j.ret_code) === '0' && j.data && typeof j.data === 'object')) {
    throw err('FRAGMENT_LIST', (j && (j.msg || j.message)) || '碎片背包读取失败')
  }
  const ownership = buildOwnershipIndex(collection)
  return FRAGMENTS.items.map((fragment) => {
    const raw = j.data[fragment.code]
    const count = Number(raw)
    return {
      ...fragment,
      count: Number.isFinite(count) ? count : 0,
      ...fragmentOwnership(fragment, ownership),
    }
  })
}

async function fetchShop(cred, wallet, ownership = null, fragmentInfo = null) {
  const j = await daojuGet(cred, [
    '_service=goods.lol.judou.limit',
    `_act_id=${SHOP_ACT_ID}`,
    `_dh_act_id=${SHOP_DH_ACT_ID}`,
    'biz=lol',
    `_zone_id=${cred.area}`,
    '_biz_code=lol',
  ])
  const goods = j && j.dh_data && j.dh_data.goods
  if (!(j && String(j.result) === '0' && Array.isArray(goods))) throw err('SHOP', '魄罗商店目录暂不可用')
  const now = Number(j.serverTime) > 0 ? new Date(Number(j.serverTime) * 1000) : null
  const walletLevel = wallet ? wallet.summonerLevel : cred.walletLevel || 0
  const items = []
  for (const g of goods) {
    const type = String(g.iType || '')
    if (type !== '38' && type !== '42') continue
    const id = String(g.iGoodsId || '')
    const plug = String(g.iPlugId || '')
    const price = Number(g.iPrice) || 0
    let limitLeft = Infinity
    let knownLimit = Array.isArray(g.limit) && g.limit.length > 0
    if (knownLimit) {
      for (const l of g.limit) limitLeft = Math.min(limitLeft, Number(l.left) || 0)
    } else {
      limitLeft = 0
    }

    const parse = (s) => {
      const m = String(s || '').match(/^(\d{4})-(\d{2})-(\d{2}) (\d{2}):(\d{2}):(\d{2})$/)
      if (!m) return null
      return Date.UTC(+m[1], +m[2] - 1, +m[3], +m[4] - 8, +m[5], +m[6])
    }
    const begin = parse(g.dtBeginTime)
    const end = parse(g.dtEndTime)
    const nowMs = now ? now.getTime() : Date.now()
    const withinTime = begin != null && end != null && nowMs >= begin && nowMs <= end
    const currency = type === '42' ? 'gold' : 'silver'
    const balance = wallet ? (currency === 'gold' ? wallet.gold : wallet.silver) : 0
    const notBuyableIds = ['402', '404', '406']
    let reason = '可兑换'
    if (!withinTime) reason = '未开放或已结束'
    else if (!knownLimit) reason = '限购状态待确认'
    else if (limitLeft <= 0) reason = '已达兑换上限'
    else if (walletLevel <= 4 && notBuyableIds.includes(id)) reason = '等级条件未满足'
    else if (price > balance) reason = '余额不足'
    const fragment = findFragmentForGoods(g.sGoodsName || g.sGoodsDesc || '')
    const ownedInfo = fragment ? fragmentOwnership(fragment, ownership) : { targetOwned: null, targetOwnedKnown: false }
    const info = fragment && fragmentInfo && typeof fragmentInfo.get === 'function' ? fragmentInfo.get(String(fragment.code)) : null
    const shopImage = shopImageOf(g.sGoodsPic)
    items.push({
      goodsId: Number(id) || id,
      name: String(g.sGoodsName || id),
      desc: String(g.sGoodsDesc || ''),
      price,
      currency,
      limitLeft: knownLimit ? limitLeft : 0,
      withinTime,
      plug,
      app: String(g.sAppIds || ''),
      exchangeable: reason === '可兑换',
      reason,
      fragmentCode: fragment ? fragment.code : null,
      fragmentType: fragment ? fragment.type : null,
      fragmentName: fragment ? fragment.name : '',
      fragmentCount: info && info.count != null ? Number(info.count) || 0 : null,
      fragmentNeed: fragment ? (info && Number(info.need) > 0 ? Number(info.need) : Number(fragment.need) || 0) : 0,
      image: fragment ? fragment.image : (shopImage.local || shopImage.remote),
      targetName: fragment ? fragment.targetName : '',
      ...ownedInfo,
    })
  }
  return { items }
}

let statusCache = { at: 0, data: null }
async function getPoroStatus(conn, { force = false, collection = null } = {}) {
  if (!force && statusCache.data && Date.now() - statusCache.at < 5 * 60 * 1000) return statusCache.data
  const cred = await getCredential(conn, { force })
  const warnings = []
  const signin = await fetchSignin(cred)
  const wallet = await fetchWallet(cred)
  const chest = withChestLog(await fetchChestFresh(cred), cred)

  if (chest.claimedLocal) {
    warnings.push('免费宝箱：本地记录今天已提交领取，按今日已领取显示（以本地记录为准）')
  }
  const ownership = buildOwnershipIndex(collection)
  const shop = await fetchShop(cred, wallet, ownership)
  const data = {
    fetchedAt: new Date().toISOString(),
    area: cred.area,
    areaName: AREA_NAME[cred.area] || String(cred.area),
    areaFrom: cred.areaFrom,
    ambiguous: !!cred.ambiguous,
    credential: { kind: cred.kind, verified: cred.verified },
    signin,
    chest,
    wallet,
    shop,
    exchangeConfig: getConfig().items,
    warnings,
  }
  statusCache = { at: Date.now(), data }
  return data
}

function dryPlan(title, detail) {
  return { action: title, ok: true, dry: true, summary: `${title}（dry 演练）将要执行：${detail}` }
}

async function signInDaily(conn, { dry = false } = {}) {
  const cred = await getCredential(conn)
  const before = await fetchSignin(cred)
  if (before.signedToday) {
    return { action: 'signin', ok: true, summary: '今日已签，跳过（签到是幂等的）', before: { signedToday: true }, after: null }
  }
  if (dry) {
    return dryPlan('签到', `将提交 AMS ${AMS_SIGN_ACT}/${AMS_SIGN_FLOW} action=SignIn（大区 ${cred.area}）`)
  }
  const desc = await amsDesc(AMS_SIGN_ACT)
  const res = await amsPost(desc, cred, { actId: AMS_SIGN_ACT, flowId: AMS_SIGN_FLOW, action: 'SignIn' })
  const msg = res && res.modRet && res.modRet.SignIn && res.modRet.SignIn.msg
  if (!msg) throw err('SIGN_FAIL', (res && res.flowRet && res.flowRet.sMsg) || '签到未确认成功')
  const after = await fetchSignin(cred)
  if (!after.signedToday) throw err('SIGN_UNCONFIRMED', '签到请求已接受，但今日状态未更新，请到客户端核对后再试')
  return { action: 'signin', ok: true, summary: `签到成功（本月第 ${after.days} 天）`, before: { signedToday: false, days: before.days }, after: { signedToday: true, days: after.days } }
}

async function claimSigninTiers(conn, { dry = false } = {}) {
  const cred = await getCredential(conn)
  let state = await fetchSignin(cred)
  const initialTargets = state.tiers.filter((t) => t.claimable)
  if (!initialTargets.length) {
    return {
      action: 'claimTiers',
      ok: true,
      skipped: true,
      steps: [{ stage: null, ok: true, skipped: true, summary: '没有可领取的档位（已领完或未解锁）' }],
    }
  }
  let desc = null
  try {
    desc = await amsDesc(AMS_CLAIM_ACT)
  } catch (e) {
    return {
      action: 'claimTiers',
      ok: false,
      steps: [{ stage: null, ok: false, summary: `读取领档配置失败：${e.message}` }],
    }
  }
  if (dry) {
    const t = initialTargets[0]
    return {
      action: 'claimTiers',
      ok: true,
      dry: true,
      steps: [{ stage: t.stage, ok: true, dry: true, summary: `[dry] 将提交领档 ${AMS_CLAIM_ACT}/${AMS_CLAIM_FLOW_STAGE}，第 ${t.stage} 天档` }],
    }
  }
  const steps = []
  for (let attempt = 0; attempt < 20; attempt += 1) {
    const t = state.tiers.find((tier) => tier.claimable && !tier.received)
    if (!t) break
    const sData = {
      sArea: cred.area,
      iStage: t.stage,
      ams_appname: 'LOL',
      ams_targetappid: WX_TARGET_APPID,
    }
    try {
      const res = await amsPost(desc, cred, {
        actId: AMS_CLAIM_ACT,
        flowId: AMS_CLAIM_FLOW_STAGE,
        action: 'GetGiftMain',
        extra: sData,
        referer: REF_SIGN,
      })
      const modRet = res && res.modRet
      const giftRet = modRet && (modRet.GetGiftMain || modRet[Object.keys(modRet)[0]])
      if (!giftRet) {
        throw err('CLAIM_FAIL', (res && res.flowRet && res.flowRet.sMsg) || `第 ${t.stage} 天档领取未确认`)
      }
      const after = await fetchSignin(cred)
      const afterTier = after.tiers.find((x) => x.stage === t.stage)
      if (!(afterTier && afterTier.received)) {
        steps.push({
          stage: t.stage,
          ok: false,
          confirmed: false,
          summary: `第 ${t.stage} 天档领取未确认：客户端已接受请求，但状态没有变成已领取`,
          reward: giftRet.sMsg || '',
        })
        break
      }
      steps.push({
        stage: t.stage,
        ok: true,
        confirmed: true,
        summary: `第 ${t.stage} 天档已领取并核对${t.rewards ? `（${t.rewards}）` : ''}`,
        reward: giftRet.sMsg || t.rewards || '',
      })
      state = after
    } catch (e) {
      steps.push({ stage: t.stage, ok: false, summary: `第 ${t.stage} 天档领取失败：${e.message}` })
      break
    }
  }
  return { action: 'claimTiers', ok: steps.every((s) => s.ok), steps }
}

const CHEST_LOG_VERSION = 2
const CHEST_LOG_MAX_ACCOUNTS = 20
function chestLogFile() {
  if (!dataDir) throw err('NO_CONFIG', '未配置数据目录')
  return path.join(dataDir, 'chest-log.json')
}
function chestToday() {
  return new Date(Date.now() + 8 * 3600e3).toISOString().slice(0, 10)
}
function chestAccountKey(cred) {
  const kind = String((cred && cred.kind) || '').trim().toLowerCase()
  const roleid = String((cred && cred.roleid) || '').trim()
  if (!kind || !roleid) return ''
  return crypto.createHash('sha256').update(`${kind}:${roleid}`).digest('hex')
}
function readChestLogBook() {
  try {
    const j = JSON.parse(fs.readFileSync(chestLogFile(), 'utf8').replace(/^\uFEFF/, ''))
    if (!j || j.version !== CHEST_LOG_VERSION || !j.accounts || typeof j.accounts !== 'object') {
      return { version: CHEST_LOG_VERSION, accounts: {} }
    }
    return { version: CHEST_LOG_VERSION, accounts: { ...j.accounts } }
  } catch {
    return { version: CHEST_LOG_VERSION, accounts: {} }
  }
}
function readChestLog(cred) {
  const key = chestAccountKey(cred)
  if (!key) return null
  const entry = readChestLogBook().accounts[key]
  return entry && entry.date === chestToday() ? entry : null
}
function writeChestLog(cred, entry) {
  const key = chestAccountKey(cred)
  if (!key) return
  try {
    const book = readChestLogBook()
    book.accounts[key] = entry
    const today = chestToday()
    for (const [account, value] of Object.entries(book.accounts)) {
      if (!value || value.date !== today) delete book.accounts[account]
    }
    const accounts = Object.keys(book.accounts)
    if (accounts.length > CHEST_LOG_MAX_ACCOUNTS) {
      accounts.sort((a, b) => String(book.accounts[b].at || '').localeCompare(String(book.accounts[a].at || '')))
      for (const account of accounts.slice(CHEST_LOG_MAX_ACCOUNTS)) delete book.accounts[account]
    }
    fs.mkdirSync(dataDir, { recursive: true })
    fs.writeFileSync(chestLogFile(), JSON.stringify(book, null, 2), 'utf8')
  } catch { /* 记录失败不影响主流程 */ }
}

function withChestLog(chest, cred) {
  if (!chest) return chest
  const log = readChestLog(cred)
  if (!log) return chest
  if (!chest.claimable) return { ...chest, claimedLocal: true }
  return {
    ...chest,
    userLeft: Math.max(0, (Number(chest.userLeft) || 0) - 1),
    claimable: false,
    claimedLocal: true,
  }
}

async function claimFreeChest(conn, { dry = false } = {}) {
  const cred = await getCredential(conn)
  const before = await fetchChestFresh(cred)
  if (readChestLog(cred) && before.claimable) {
    return {
      action: 'chest',
      ok: true,
      skipped: true,
      summary: '今日免费宝箱已领取过（本地今日已有提交记录）',
      before: withChestLog(before, cred),
      after: null,
    }
  }
  if (!before.claimable) {
    return { action: 'chest', ok: true, skipped: true, summary: '今日免费宝箱已无可领取次数', before, after: null }
  }
  if (dry) {
    return dryPlan('免费宝箱', `将先取 sfileMD5，再提交 buy.plug.svr.sysc_ext（paytype=8, buyNum=1, propid=${CHEST_PROP_ID}）`)
  }

  const res0 = await daojuGet(cred, [
    '_service=goods.hs.res',
    `_act_id=${CHEST_ACT_ID}`,
    'set=2',
    '_app_id=1006',
    '_biz_code=lol',
    `areaid=${cred.area}`,
    `roleid=${encodeURIComponent(cred.roleid)}`,
  ], { referer: REF_MALL })
  const md5 = res0 && res0.data && res0.data.sfileMD5
  if (!md5) throw err('CHEST_MD5', '商城道具版本未确认，请稍后重试')

  const appext = JSON.stringify({ sfileMD5: md5, user_price: 0 })
  const res = await daojuGet(cred, [
    '_service=buy.plug.svr.sysc_ext',
    'paytype=8',
    `_act_id=${CHEST_ACT_ID}`,
    'set=2',
    `iActionId=${CHEST_ACT_ID}`,
    `propid=${CHEST_PROP_ID}`,
    'buyNum=1',
    '_plug_id=72007',
    `appext=${encodeURIComponent(appext)}`,
    '_app_id=1006',
    '_biz_code=lol',
    `areaid=${cred.area}`,
    `roleid=${encodeURIComponent(cred.roleid)}`,
  ], { referer: REF_MALL })
  const retMsg = (res && (res.msg || res.sMsg)) || ''
  if (!(res && String(res.ret) === '0')) {

    if (/限购|已领取|已经领取/.test(retMsg)) {
      writeChestLog(cred, { date: new Date(Date.now() + 8 * 3600e3).toISOString().slice(0, 10), source: 'limit-message', at: new Date().toISOString() })
      return { action: 'chest', ok: true, skipped: true, summary: `今日免费宝箱已领取过（服务端：${retMsg}）`, before, after: null }
    }
    throw err('CHEST_FAIL', retMsg || '商城未确认免费宝箱领取成功')
  }

  writeChestLog(cred, { date: new Date(Date.now() + 8 * 3600e3).toISOString().slice(0, 10), source: 'submit', at: new Date().toISOString(), ret: String(res.ret) })
  let after = await fetchChestFresh(cred)
  let confirmed = after.userLeft < before.userLeft
  for (let attempt = 0; !confirmed && attempt < 2; attempt += 1) {
    await sleep(900)
    after = await fetchChestFresh(cred)
    confirmed = after.userLeft < before.userLeft
  }
  if (!confirmed) {
    return {
      action: 'chest',
      ok: true,
      confirmed: false,
      pending: true,
      summary: '免费宝箱领取成功（领取请求已受理，商城剩余次数稍后刷新；今日按已领取显示）',
      before,
      after,
    }
  }
  return {
    action: 'chest',
    ok: true,
    confirmed: true,
    summary: `免费宝箱领取成功（剩余 ${before.userLeft}→${after.userLeft}，已核对）`,
    before,
    after,
  }
}

async function exchangeGoods(conn, { items = null, goodsIds = [], dry = false, stopOnFailure = false } = {}) {
  const cred = await getCredential(conn)
  const targets =
    Array.isArray(items) && items.length
      ? items.map((item) => ({
          goodsId: Number(item && item.goodsId != null ? item.goodsId : item),
          quantity: Math.max(1, Number(item && item.quantity) || 1),
        }))
      : (Array.isArray(goodsIds) ? goodsIds : []).map((id) => ({ goodsId: Number(id), quantity: 1 }))
  if (!targets.length) {
    return { action: 'exchange', ok: true, skipped: true, steps: [{ ok: true, skipped: true, summary: '没有选择要兑换的商品' }] }
  }
  const wallet = await fetchWallet(cred)
  const shop = await fetchShop(cred, wallet)
  const steps = []
  const skipRemaining = (fromIndex, reason) => {
    for (let i = fromIndex; i < targets.length; i += 1) {
      const restTarget = targets[i]
      const restItem = shop.items.find((x) => Number(x.goodsId) === restTarget.goodsId)
      steps.push({
        goodsId: restTarget.goodsId,
        name: restItem ? restItem.name : String(restTarget.goodsId),
        ok: true,
        skipped: true,
        summary: `未执行：${reason}`,
      })
    }
  }
  for (let index = 0; index < targets.length; index += 1) {
    const target = targets[index]
    const gid = target.goodsId
    const want = target.quantity
    const item = shop.items.find((x) => Number(x.goodsId) === gid)
    let failed = false
    let failureReason = ''
    if (!item) {
      failed = true
      failureReason = '商品不在当前商店目录中'
      steps.push({ goodsId: gid, name: `商品 ${gid}`, ok: false, summary: `商品 ${gid} 不在当前商店目录中` })
    } else if (!item.exchangeable) {
      if (dry) {
        steps.push({ goodsId: gid, name: item.name, ok: true, skipped: true, summary: `${item.name}：${item.reason}，跳过` })
        continue
      }
      failed = true
      failureReason = `${item.name}：${item.reason}`
      steps.push({ goodsId: gid, name: item.name, ok: false, summary: `${item.name}：${item.reason}，无法兑换` })
    } else {
      const buyQty = Math.min(want, item.limitLeft)
      if (dry) {
        steps.push({
          goodsId: gid,
          name: item.name,
          ok: true,
          dry: true,
          summary: `[dry] 将兑换 ${item.name} ×${buyQty}（单价 ${item.price}${item.currency === 'gold' ? '赏金' : '赏银'}）`,
        })
        continue
      }
      let done = 0
      let stopped = null
      let prevBalance = item.currency === 'gold' ? wallet.gold : wallet.silver
      try {
        const w2 = await fetchWallet(cred)
        let balance = item.currency === 'gold' ? w2.gold : w2.silver
        prevBalance = balance
        while (done < buyQty) {
          if (balance < item.price) {
            stopped = `余额不足（剩余 ${balance}，单价 ${item.price}）`
            break
          }
          const res = await daojuGet(cred, [
            '_service=buy.plug.swoole.loljf',
            `p_tk=${mallCsrfToken(cred.cookie)}`,
            `iZone=${cred.area}`,
            `_plug_id=${item.plug}`,
            '_app_id=' + (item.app || '1003'),
            `iGoodsSeqId=${item.goodsId}`,
            `iActionType=${item.currency === 'gold' ? '42' : '38'}`,
            '_biz_code=lol',
          ])
          const ret = res && Number(res.ret)
          if (ret !== 0) {
            const msg = (res && (res.msg || res.sMsg)) || '拒绝'
            if (/限购|上限|不足|sold|limit/i.test(msg)) stopped = `服务端提示到达上限或不足（${msg}）`
            else stopped = `服务端返回 ${ret}（${msg}）`
            break
          }
          done += 1
          const w3 = await fetchWallet(cred)
          const afterBalance = item.currency === 'gold' ? w3.gold : w3.silver
          if (afterBalance !== prevBalance - item.price) {
            stopped = `扣款金额未按预期变化（${prevBalance}→${afterBalance}，预期 ${prevBalance - item.price}）`
            break
          }
          balance = afterBalance
          prevBalance = afterBalance
          if (done < buyQty) await sleep(1000)
        }
      } catch (e) {
        stopped = `兑换请求失败：${e.message}`
      }
      const ok = done === buyQty && !stopped
      const limitNote = want > item.limitLeft ? `（本次选择 ${want} 件，当前限购 ${item.limitLeft} 件）` : ''
      let summary
      if (ok) {
        summary = done > 0
          ? `${item.name}：已兑换 ${done} 件，逐件核对通过${limitNote}`
          : `${item.name}：当前没有可兑换数量${limitNote}`
      } else if (done > 0) {
        summary = `${item.name}：已兑换 ${done} 件后停止——${stopped || '状态未确认'}`
      } else {
        summary = `${item.name}：未兑换——${stopped || '状态未确认'}`
      }
      steps.push({
        goodsId: gid,
        name: item.name,
        ok,
        confirmed: ok,
        partial: done > 0 && !ok,
        done,
        requested: want,
        summary,
      })
      failed = !ok
      failureReason = `${item.name}兑换未完成`
    }
    if (failed && stopOnFailure && !dry) {
      skipRemaining(index + 1, `${failureReason}，已停止`)
      break
    }
  }
  return { action: 'exchange', ok: steps.every((s) => s.ok || s.skipped), steps }
}

async function runAll(conn, { dry = false } = {}) {
  const steps = []
  const pushResult = (label, r) => {
    if (r && Array.isArray(r.steps)) {
      for (const step of r.steps) steps.push({ action: label, ...step })
    } else if (r) {
      steps.push({ action: label, ...r })
    }
  }
  const actions = [
    ['签到', () => signInDaily(conn, { dry })],
    ['领档', () => claimSigninTiers(conn, { dry })],
    ['免费宝箱', () => claimFreeChest(conn, { dry })],
  ]
  for (const [label, fn] of actions) {
    try {
      pushResult(label, await fn())
    } catch (e) {
      steps.push({ action: label, ok: false, summary: `${label}失败：${e.message}` })
    }
  }
  try {
    pushResult('兑换', await exchangeGoods(conn, { dry }))
  } catch (e) {
    steps.push({ action: '兑换', ok: false, summary: `兑换失败：${e.message}` })
  }
  return { steps, stoppedAt: null, ok: steps.every((step) => step.ok || step.skipped) }
}

const CONFIG_FILE = 'poro-exchange.json'
let cfgCache = null

function configFile() {
  if (!dataDir) throw err('NO_CONFIG', '未配置数据目录')
  return path.join(dataDir, CONFIG_FILE)
}
function getConfig() {
  if (cfgCache) return cfgCache
  try {
    const raw = fs.readFileSync(configFile(), 'utf8').replace(/^\uFEFF/, '')
    const j = JSON.parse(raw)
    cfgCache = { items: Array.isArray(j.items) ? j.items : [], updatedAt: j.updatedAt || null }
  } catch {
    cfgCache = { items: [], updatedAt: null }
  }
  return cfgCache
}
function saveConfig(items) {
  if (!Array.isArray(items)) throw err('BAD_CONFIG', '兑换配置格式错误')
  const seen = new Set()
  const clean = []
  for (const it of items) {
    const id = Number(it.goodsId != null ? it.goodsId : it)
    if (!id || seen.has(id)) continue
    seen.add(id)
    const quantity = Math.min(999, Math.max(1, Math.floor(Number(it.quantity) || 1)))
    clean.push({ goodsId: id, name: String(it.name || ''), quantity, addedAt: it.addedAt || new Date().toISOString() })
  }
  cfgCache = { items: clean, updatedAt: new Date().toISOString() }
  fs.mkdirSync(dataDir, { recursive: true })
  fs.writeFileSync(configFile(), JSON.stringify(cfgCache, null, 2), 'utf8')
  statusCache = { at: 0, data: null }
  return cfgCache
}
function clearConfig() {
  cfgCache = { items: [], updatedAt: new Date().toISOString() }
  fs.mkdirSync(dataDir, { recursive: true })
  fs.writeFileSync(configFile(), JSON.stringify(cfgCache, null, 2), 'utf8')
  statusCache = { at: 0, data: null }
  return cfgCache
}

function invalidate() {
  credCache = { at: 0, cred: null }
  statusCache = { at: 0, data: null }
}

module.exports = {
  configure,
  getPoroStatus,
  getCredential,
  parseTencentCredential,
  daojuQuery,
  chestAccountKey,
  fetchSignin,
  buildSigninTiers,
  fetchWallet,
  fetchShop,
  fetchChestFresh,
  withChestLog,
  fetchTasks,
  fetchFragments,
  buildOwnershipIndex,
  findFragmentForGoods,
  shopImageOf,
  normalizeItemName,
  FRAGMENTS,
  AREA_NAME,
  signInDaily,
  claimSigninTiers,
  claimFreeChest,
  exchangeGoods,
  runAll,
  getConfig,
  saveConfig,
  clearConfig,
  invalidate,
}
