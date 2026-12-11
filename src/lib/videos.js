

let cache = null

export async function loadVideoMap() {
  if (cache) return cache
  try {
    const r = window.lol && window.lol.videoMap ? await window.lol.videoMap() : null
    cache = (r && r.ok && r.data && r.data.items) || {}
  } catch {
    cache = {}
  }
  return cache
}

export function invalidateVideoMap() {
  cache = null
}

export async function openSkinVideo(skinId, skinName) {
  const id = Number(skinId)
  let item = cache && cache[id]
  if (!item) {
    await loadVideoMap()
    item = cache && cache[id]
  }
  if (item && item.bvid) {
    window.lol.openExternal('https://www.bilibili.com/video/' + item.bvid)
    return
  }
  const kw = encodeURIComponent((skinName || '') + ' 皮肤特效')
  window.lol.openExternal('https://search.bilibili.com/all?keyword=' + kw)
}
