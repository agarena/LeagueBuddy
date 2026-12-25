'use strict'

// OP.GG 英雄数据请求代理：渲染进程通过 IPC 请求，主进程发 HTTPS，避免 CORS 限制。
// 同一次运行内对相同 URL/参数做内存缓存与并发合并，来回切英雄、切页签不再重复走网络。
const axios = require('axios')

const CACHE_TTL_MS = 10 * 60 * 1000
const CACHE_MAX = 400
const cache = new Map()
const inflight = new Map()

function makeKey(baseURL, url, params) {
  const q = Object.keys(params || {})
    .filter((key) => params[key] != null && params[key] !== '')
    .sort()
    .map((key) => `${key}=${params[key]}`)
    .join('&')
  return `${baseURL || ''}|${url}|${q}`
}

async function requestOpgg({ baseURL, url, params }) {
  try {
    const response = await axios.get(url, {
      baseURL: baseURL || undefined,
      params: params || undefined,
      timeout: 15000,
      proxy: false,
      headers: {
        'User-Agent': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/143.0.0.0 Safari/537.36 Edg/143.0.0.0',
        Accept: 'application/json',
        Origin: 'https://op.gg',
        Referer: 'https://op.gg/lol/champions'
      }
    })
    return { status: response.status, data: response.data }
  } catch (error) {
    const status = error && error.response ? error.response.status : 0
    return { status, error: (error && error.message) || 'OP.GG 请求失败' }
  }
}

function registerOpggIpc(handle) {
  handle('opgg:request', async (payload) => {
    const { baseURL, url, params, force } = payload || {}
    if (!url) return { error: '缺少请求地址' }
    const key = makeKey(baseURL, url, params)
    if (!force) {
      const hit = cache.get(key)
      if (hit && Date.now() - hit.at < CACHE_TTL_MS) return hit.value
      const pending = inflight.get(key)
      if (pending) return pending
    }
    const task = requestOpgg({ baseURL, url, params })
      .then((value) => {
        if (value && !value.error) {
          cache.delete(key)
          cache.set(key, { at: Date.now(), value })
          if (cache.size > CACHE_MAX) {
            const oldest = cache.keys().next().value
            cache.delete(oldest)
          }
        }
        return value
      })
      .finally(() => {
        if (inflight.get(key) === task) inflight.delete(key)
      })
    inflight.set(key, task)
    return task
  })
}

module.exports = { registerOpggIpc, CACHE_TTL_MS }
