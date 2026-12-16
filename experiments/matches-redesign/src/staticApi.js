// 静态快照 API 适配器：让主项目现有的 MatchStatsPage 不改一行代码即可在浏览器里回放。
// 运行期只读实验目录 public/data 下的静态 JSON，不连接 LCU / SGP，不写文件。

const dataUrl = (name) => `${import.meta.env.BASE_URL}data/${name}`

const cache = new Map()

async function loadJson(name) {
  if (!cache.has(name)) {
    const job = fetch(dataUrl(name)).then(async (response) => {
      if (!response.ok) throw new Error(`读取静态快照失败：${name}（HTTP ${response.status}）`)
      return response.json()
    })
    cache.set(name, job)
    job.catch(() => cache.delete(name))
  }
  return cache.get(name)
}

const responseOf = async (name) => {
  try {
    return { ok: true, data: await loadJson(name) }
  } catch (error) {
    return { ok: false, error: error.message || '静态快照读取失败' }
  }
}

const staticOnly = (action) => ({
  ok: false,
  code: 'STATIC_SNAPSHOT',
  error: `现状回放使用静态快照，不执行${action}`,
})

export const loadSnapshotJson = (name) => loadJson(name)

export const staticApi = {
  matchAssets: () => responseOf('assets.json'),
  matchLocal: ({ mode = 'normal' } = {}) => responseOf(`stats-${mode}.json`),
  matchGames: ({ mode = 'normal' } = {}) => responseOf(`games-${mode}.json`),
  matchGameDetail: ({ gameId } = {}) => responseOf(`details/${gameId}.json`),
  matchSync: () => staticOnly('同步'),
  matchExport: () => staticOnly('导出'),
  matchReportExport: () => staticOnly('生成分享图'),
  onMatchSyncProgress: () => () => {},
}
