'use strict'

const https = require('node:https')

const SOURCE = 'https://ossweb-img.qq.com/images/clientpop/act/lol/lol_act_1_index.js?v=43'
const CACHE_MS = 10 * 60 * 1000

let cache = null
let pending = null

function getText(url, redirects = 0) {
  return new Promise((resolve, reject) => {
    const req = https.get(
      url,
      {
        headers: {
          'User-Agent':
            'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/130.0 Safari/537.36',
          Referer: 'https://lol.qq.com/activity/index.shtml',
        },
      },
      (res) => {
        if ([301, 302, 307, 308].includes(res.statusCode) && res.headers.location && redirects < 3) {
          res.resume()
          resolve(getText(new URL(res.headers.location, url).href, redirects + 1))
          return
        }
        if (res.statusCode !== 200) {
          res.resume()
          reject(new Error('活动数据读取失败（HTTP ' + res.statusCode + '）'))
          return
        }
        let body = ''
        res.setEncoding('utf8')
        res.on('data', (chunk) => {
          body += chunk
        })
        res.on('end', () => resolve(body))
      }
    )
    req.on('error', reject)
    req.setTimeout(15000, () => req.destroy(new Error('活动数据请求超时')))
  })
}

function classify(name, desc) {
  const text = String(name || '') + ' ' + String(desc || '')
  const price = text.match(/(\d+(?:\.\d+)?)\s*(?:元|Q币)/)
  if (/免费|登录送|登录即领|登录领取|领皮肤|送皮肤|赢皮肤|宝箱|免费解锁/.test(text) && !price) {
    return 'free'
  }
  if (price || /夺宝|抽奖|召唤|幸运之门|寻宝|开箱/.test(text)) return 'low'
  return null
}

function daysLeft(end) {
  const day = String(end || '').slice(0, 10)
  if (!/^\d{4}-\d{2}-\d{2}$/.test(day)) return null
  const t = new Date(day + 'T23:59:59+08:00').getTime()
  if (!Number.isFinite(t)) return null
  return Math.ceil((t - Date.now()) / 86400000)
}

function clean(text) {
  return String(text || '')
    .replace(/&gt;/g, '>')
    .replace(/&lt;/g, '<')
    .replace(/&amp;/g, '&')
    .replace(/&quot;/g, '"')
}

function normalize(raw) {
  const name = clean(raw.sName)
  const desc = clean(raw.sDescripion)
  const category = classify(name, desc)
  if (!category) return null
  const left = daysLeft(raw.dtEnd)
  if (left != null && left < 0) return null
  const img = String(raw.sSmallnewImgUrl || '')
  return {
    id: raw.iActId,
    name,
    desc,
    category,
    begin: String(raw.dtBegin || '').slice(0, 10),
    end: String(raw.dtEnd || '').slice(0, 10),
    daysLeft: left,
    url: clean(raw.sActDetailUrl),
    image: img ? (img.startsWith('//') ? 'https:' + img : img) : '',
  }
}

async function fetchActivities() {
  const text = await getText(SOURCE)
  const start = text.indexOf('[')
  const end = text.lastIndexOf(']')
  if (start < 0 || end <= start) throw new Error('活动数据格式异常')

  const all = JSON.parse(text.slice(start, end + 1))
  const items = all
    .filter((x) => x && x.iStatus === 1)
    .map(normalize)
    .filter(Boolean)
    .sort((a, b) => {
      if (a.category !== b.category) return a.category === 'free' ? -1 : 1
      return (a.daysLeft == null ? 999 : a.daysLeft) - (b.daysLeft == null ? 999 : b.daysLeft)
    })

  return {
    fetchedAt: Date.now(),
    source: 'https://lol.qq.com/activity/index.shtml',
    items,
    freeCount: items.filter((x) => x.category === 'free').length,
    lowCount: items.filter((x) => x.category === 'low').length,
  }
}

async function getActivities({ force = false } = {}) {
  if (!force && cache && Date.now() - cache.at < CACHE_MS) return cache.data
  if (pending) return pending

  pending = fetchActivities()
    .then((data) => {
      cache = { at: Date.now(), data }
      pending = null
      return data
    })
    .catch((e) => {
      pending = null
      if (cache) return cache.data
      throw e
    })

  return pending
}

module.exports = { getActivities, SOURCE }
