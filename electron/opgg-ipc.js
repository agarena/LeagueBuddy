'use strict'

// OP.GG 英雄数据请求代理：渲染进程通过 IPC 请求，主进程发 HTTPS，避免 CORS 限制。
const axios = require('axios')

function registerOpggIpc(handle) {
  handle('opgg:request', async (payload) => {
    const { baseURL, url, params } = payload || {}
    if (!url) return { error: '缺少请求地址' }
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
  })
}

module.exports = { registerOpggIpc }
