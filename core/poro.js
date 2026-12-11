'use strict'

const fs = require('node:fs')
const path = require('node:path')
const https = require('node:https')
const zlib = require('node:zlib')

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

async function getCredential(conn, { force = false } = {}) {
  if (!force && credCache.cred && Date.now() - credCache.at < CRED_TTL) return credCache.cred
  const relay = await lcuGet(conn, '/lol-tencent-cookie-relay/v1/tft-cookies')
  const c = (relay && relay['https://lol.qq.com']) || {}
  let cookie = null
  let kind = null
  let roleid = null
  if (c.acctype === 'wx' && c.openid && c.access_token && c.appid) {

    cookie = `acctype=${c.acctype}; openid=${c.openid}; access_token=${c.access_token}; appid=${c.appid}`
    kind = 'wx'
    roleid = c.openid
  } else if (c.uin && c.skey) {
    cookie = `uin=${c.uin}; skey=${c.skey}`
    kind = 'qq'
    roleid = c.uin.replace(/^o/, '').replace(/^0+/, '')
  }
  if (!cookie) {
    throw err('NO_CREDENTIAL', '未取得腾讯登录态（请确认客户端已登录到大厅）')
  }

  const auth = await lcuGet(conn, '/lol-rso-auth/v1/authorization')
  const platform = (auth && auth.currentPlatformId) || ''
  const original = ((auth && auth.originalPlatformId) || '').replace(/_NEW$/, '')
  const candidates = [platform, original, platform === 'TJ101' ? 'WT4' : null]
  let area = 0
  let areaFrom = null
  for (const name of candidates) {
    if (name && LEGACY_AREA[name]) {
      area = LEGACY_AREA[name]
      areaFrom = 'legacy:' + name
      break
    }
  }
  if (!area) throw err('NO_AREA', `无法识别当前大区（平台 ${platform}）`)

  const cred = { cookie, kind, roleid, area, areaFrom, verified: kind === 'wx' }

  const hits = []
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
  const first = await probe(area)
  if (first) {
    hits.push(first)
  } else {
    for (const a of Object.values(LEGACY_AREA)) {
      const h = await probe(a)
      if (h) hits.push(h)
      await sleep(800)
    }
  }
  if (!hits.length) throw err('NO_WALLET', '未能在任何大区匹配到本账号钱包')
  const best = hits.sort((x, y) => y.level - x.level)[0]
  cred.area = best.area
  cred.areaFrom += hits.length > 1 ? `+fingerprint(ambiguous,${best.area} level最高)` : '+fingerprint'
  cred.ambiguous = hits.length > 1
  cred.walletLevel = best.level
  credCache = { at: Date.now(), cred }
  return cred
}

async function daojuGet(cred, parts, { referer = REF_SHOP } = {}) {
  const q = parts.join('&')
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
  const url = `https://lol.qq.com/comm-htdocs/js/ams/actDesc/${idStr.slice(-3)}/${idStr}/act.desc.js`
  const r = await req(url)
  const desc = evalLiteral(r.text, `ams_actdesc_${idStr}`) || evalLiteral(r.text, 'ams_actdesc')
  if (!desc || !desc.sAmePcUrl) throw err('AMS_DESC', '活动配置获取失败（act.desc）')
  return desc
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
        expired: !!v.expire,
      }
    }
  }
  const initialFinished = !!statusMsg.initial_finished
  const { month, cfg } = await fetchSigninConfig()
  const today = new Date(Date.now() + 8 * 3600e3).getDate()
  const stageRewards = (cfg && cfg['stage-reward']) || []
  const tiers = stageRewards.map((g) => {
    const stage = Number(g.stage) || 0
    const st = perTier[stage] || { total: 1, remain: 0, used: 0, expired: false }
    const unlocked = signedDates.length >= stage
    return {
      stage,
      rewards: (g.rewards || []).map((x) => `${x.name}×${x.amount}`).join('、') || g.name || '',
      unlocked,
      remain: st.remain,
      used: st.used,
      expired: st.expired,
      claimable: !st.expired && st.remain > 0 && unlocked,
    }
  })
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

async function fetchShop(cred, wallet) {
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
    })
  }
  return { items }
}

let statusCache = { at: 0, data: null }
async function getPoroStatus(conn, { force = false } = {}) {
  if (!force && statusCache.data && Date.now() - statusCache.at < 5 * 60 * 1000) return statusCache.data
  const cred = await getCredential(conn, { force })
  const warnings = []
  const signin = await fetchSignin(cred)
  const wallet = await fetchWallet(cred)
  const chest = await fetchChestFresh(cred)

  const chestLog = readChestLog()
  if (chestLog && chest.claimable) {
    chest.claimable = false
    chest.claimedLocal = true
    warnings.push('免费宝箱：本地记录今天已提交领取，但商城读接口数据延迟仍显示可领（以本地记录为准）')
  }
  const shop = await fetchShop(cred, wallet)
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
  if (!cred.verified) throw err('UNVERIFIED', `QQ 登录态暂未验证自动领取（${cred.kind}），已停止`)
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
  if (!cred.verified) throw err('UNVERIFIED', `QQ 登录态暂未验证自动领取（${cred.kind}），已停止`)
  const before = await fetchSignin(cred)
  const steps = []
  const targets = before.tiers.filter((t) => t.claimable)
  if (!targets.length) {
    return {
      action: 'claimTiers',
      ok: true,
      steps: [{ stage: null, ok: true, summary: '没有可领取的档位（已领完或未解锁）' }],
    }
  }
  const desc = await amsDesc(AMS_CLAIM_ACT)
  for (const t of targets) {
    const sData = {
      sArea: cred.area,
      iStage: t.stage,
      ams_appname: 'LOL',
      ams_targetappid: WX_TARGET_APPID,
    }
    if (dry) {
      steps.push({ stage: t.stage, ok: true, dry: true, summary: `[dry] 将提交领档 ${AMS_CLAIM_ACT}/${AMS_CLAIM_FLOW_STAGE}，body=${JSON.stringify({ action: 'GetGiftMain', ...sData })}` })
      continue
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
      const confirmed = afterTier && (afterTier.remain < t.remain || afterTier.used > t.used)
      steps.push({
        stage: t.stage,
        ok: true,
        confirmed: !!confirmed,
        summary: confirmed
          ? `第 ${t.stage} 天档已领取并核对（${t.remain}→${afterTier.remain}）`
          : `第 ${t.stage} 天档领取请求已接受，状态未变化，请在客户端核对（不继续领取下一档）`,
        reward: giftRet.sMsg || '',
      })
      if (!confirmed) break
    } catch (e) {
      steps.push({ stage: t.stage, ok: false, summary: `第 ${t.stage} 天档领取失败：${e.message}` })
      break
    }
  }
  return { action: 'claimTiers', ok: steps.every((s) => s.ok), steps }
}

function chestLogFile() {
  if (!dataDir) throw err('NO_CONFIG', '未配置数据目录')
  return path.join(dataDir, 'chest-log.json')
}
function readChestLog() {
  try {
    const j = JSON.parse(fs.readFileSync(chestLogFile(), 'utf8').replace(/^\uFEFF/, ''))
    return j && j.date === new Date(Date.now() + 8 * 3600e3).toISOString().slice(0, 10) ? j : null
  } catch {
    return null
  }
}
function writeChestLog(entry) {
  try {
    fs.mkdirSync(dataDir, { recursive: true })
    fs.writeFileSync(chestLogFile(), JSON.stringify(entry, null, 2), 'utf8')
  } catch { /* 记录失败不影响主流程 */ }
}

async function claimFreeChest(conn, { dry = false } = {}) {
  const cred = await getCredential(conn)
  if (!cred.verified) throw err('UNVERIFIED', `QQ 登录态暂未验证自动领取（${cred.kind}），已停止`)
  const before = await fetchChestFresh(cred)
  if (!before.claimable) {
    return { action: 'chest', ok: true, summary: '今日免费宝箱已无可领取次数', before, after: null }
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
      writeChestLog({ date: new Date(Date.now() + 8 * 3600e3).toISOString().slice(0, 10), source: 'limit-message', at: new Date().toISOString() })
      return { action: 'chest', ok: true, summary: `今日免费宝箱已领取过（服务端：${retMsg}）`, before, after: null }
    }
    throw err('CHEST_FAIL', retMsg || '商城未确认免费宝箱领取成功')
  }

  writeChestLog({ date: new Date(Date.now() + 8 * 3600e3).toISOString().slice(0, 10), source: 'submit', at: new Date().toISOString(), ret: String(res.ret) })
  const after = await fetchChestFresh(cred)
  const confirmed = after.userLeft < before.userLeft
  return {
    action: 'chest',
    ok: true,
    confirmed,
    summary: confirmed
      ? `免费宝箱领取成功（剩余 ${before.userLeft}→${after.userLeft}，已核对）`
      : '免费宝箱领取请求已被服务端接受；读接口数据延迟暂未反映变化，请在客户端或稍后刷新状态核对',
    before,
    after,
  }
}

async function exchangeGoods(conn, { goodsIds = [], dry = false } = {}) {
  const cred = await getCredential(conn)
  if (!cred.verified) throw err('UNVERIFIED', `QQ 登录态暂未验证自动领取（${cred.kind}），已停止`)
  if (!goodsIds.length) {
    return { action: 'exchange', ok: true, steps: [{ ok: true, summary: '兑换配置为空，跳过' }] }
  }
  const wallet = await fetchWallet(cred)
  const shop = await fetchShop(cred, wallet)
  const steps = []
  for (const gid of goodsIds) {
    const item = shop.items.find((x) => x.goodsId === Number(gid) || x.goodsId === String(gid))
    if (!item) {
      steps.push({ goodsId: gid, ok: false, summary: `商品 ${gid} 不在当前商店目录中，已停止` })
      break
    }
    if (!item.exchangeable) {
      steps.push({ goodsId: gid, name: item.name, ok: true, skip: true, summary: `${item.name}：${item.reason}，跳过` })
      continue
    }
    if (dry) {
      steps.push({ goodsId: gid, name: item.name, ok: true, dry: true, summary: `[dry] 将兑换 ${item.name} ×${item.limitLeft}（单价 ${item.price}${item.currency === 'gold' ? '赏金' : '赏银'}）` })
      continue
    }

    let done = 0
    let stopped = null
    let prevBalance = item.currency === 'gold' ? wallet.gold : wallet.silver
    while (done < item.limitLeft) {

      const w2 = await fetchWallet(cred)
      const balance = item.currency === 'gold' ? w2.gold : w2.silver
      if (balance < item.price) {
        stopped = `余额不足（剩余 ${balance}，单价 ${item.price}），已兑换 ${done} 件后自然停止`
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

        if (/限购|上限|不足|sold|limit/i.test(msg)) {
          stopped = `已兑换 ${done} 件后到达上限（服务端：${msg}）`
        } else {
          stopped = `服务端返回 ${ret}（${msg}），停止本项`
        }
        break
      }
      done++

      const w3 = await fetchWallet(cred)
      const afterBalance = item.currency === 'gold' ? w3.gold : w3.silver
      if (afterBalance !== prevBalance - item.price) {
        stopped = `第 ${done} 件兑换请求已被服务端接受，但扣款金额未按预期变化（${prevBalance}→${afterBalance}，预期 ${prevBalance - item.price}），停止本项；请在客户端核对到账情况`
        break
      }
      prevBalance = afterBalance
      await sleep(1000)
    }
    steps.push(
      done > 0
        ? { goodsId: gid, name: item.name, ok: !stopped || done > 0, confirmed: !stopped, summary: stopped ? `${item.name}：已兑换 ${done} 件（余额逐件核对通过），停止——${stopped}` : `${item.name}：已兑换 ${done} 件（限购 ${item.limitLeft}），逐件核对通过` }
        : { goodsId: gid, name: item.name, ok: false, summary: `${item.name}：${stopped || '未兑换'}` }
    )
    if (stopped && done === 0) break
  }
  return { action: 'exchange', ok: steps.every((s) => s.ok), steps }
}

async function runAll(conn, { dry = false } = {}) {
  const steps = []
  const run = async (label, fn) => {
    try {
      const r = await fn()
      if (r && r.steps) steps.push(...r.steps)
      else steps.push(r)
    } catch (e) {
      steps.push({ action: label, ok: false, summary: `${label}失败：${e.message}` })
      throw Object.assign(e, { steps })
    }
  }
  let stoppedAt = null
  const order = [
    ['签到', () => signInDaily(conn, { dry })],
    ['领档', () => claimSigninTiers(conn, { dry })],
    ['免费宝箱', () => claimFreeChest(conn, { dry })],
  ]
  for (const [label, fn] of order) {
    try {
      await run(label, fn)
    } catch (e) {
      stoppedAt = label
      break
    }
  }

  let exchangeSteps = []
  if (!stoppedAt) {
    const ids = getConfig().items.map((x) => x.goodsId)
    try {
      const r = await exchangeGoods(conn, { goodsIds: ids, dry })
      exchangeSteps = r.steps || []
      steps.push(...exchangeSteps)
    } catch (e) {
      if (e.steps) steps.push(...e.steps)
      else steps.push({ action: '兑换', ok: false, summary: `兑换失败：${e.message}` })
      stoppedAt = '兑换'
    }
  } else {
    steps.push({ action: '兑换', ok: false, skip: true, summary: `因「${stoppedAt}」失败，已停止后续写操作` })
  }
  return { steps, stoppedAt, ok: !stoppedAt }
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
    clean.push({ goodsId: id, name: String(it.name || ''), addedAt: it.addedAt || new Date().toISOString() })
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
