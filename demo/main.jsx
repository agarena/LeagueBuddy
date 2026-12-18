import { createRoot } from 'react-dom/client'
import '../src/styles.css'
import '../src/styles/deck/index.css'
import data from './demo-data.json'

const ok = (value) => Promise.resolve({ ok: true, data: value })
const no = (error) => Promise.resolve({ ok: false, error })

const demoPlans = (data.plans || []).map((p) => ({ ...p, skinIds: [...(p.skinIds || [])] }))

window.lol = {
  info: () => ok(data.info),
  status: () => ok(data.status),
  collection: () => ok(data.collection),
  catalogLoad: () => ok(data.catalog),
  catalogClear: () => ok(true),
  storeProbe: () =>
    ok({
      available: true,
      salesCount: 0,
      catalogCount: data.storeItems.items.length,
      probedAt: Date.now(),
      note: '演示数据',
      endpoints: [],
    }),
  storePrices: () => ok({ prices: {}, sales: [], fetchedAt: Date.now() }),
  storeItems: () => ok(data.storeItems),
  storeMythic: () => ok({ available: false, reason: '演示环境不加载神话商店' }),
  usage: () => ok(data.usage),
  championStats: () => ok(data.stats),
  activities: () =>
    ok({
      fetchedAt: Date.now(),
      freeCount: 3,
      lowCount: 5,
      items: [
        { id: 1, name: 'BLG夺冠庆典开启', desc: '免费领皮肤、臻彩宝箱', category: 'free', begin: '2026-11-19', end: '2026-12-27', daysLeft: 37, url: 'https://lol.qq.com/activity/index.shtml', image: 'https://ossweb-img.qq.com/images/clientpop/act/lol_1795054584_uploadnewsImg.jpg' },
        { id: 2, name: '助威BLG总决赛赢皮肤活动上线', desc: '助威 BLG 总决赛，赢取皮肤奖励', category: 'free', begin: '2026-11-01', end: '2026-12-20', daysLeft: 30, url: 'https://lol.qq.com/activity/index.shtml', image: 'https://ossweb-img.qq.com/images/clientpop/act/lol_1794362452_uploadnewsImg.jpg' },
        { id: 3, name: '参与虚幻引擎新赛季测试', desc: '免费解锁随机神话级小小英雄 / 棋盘', category: 'free', begin: '2026-11-10', end: '2026-12-02', daysLeft: 12, url: 'https://lol.qq.com/activity/index.shtml', image: 'https://ossweb-img.qq.com/images/clientpop/act/lol_1788266231_uploadnewsImg.jpg' },
        { id: 4, name: '璀璨臻彩召唤', desc: '自选奖池夺宝，12 元赢全新臻彩', category: 'low', begin: '2026-11-12', end: '2026-11-29', daysLeft: 9, url: 'https://lol.qq.com/activity/index.shtml', image: 'https://ossweb-img.qq.com/images/clientpop/act/lol_1793586279_uploadnewsImg.jpg' },
        { id: 5, name: '全球总决赛限定 T1 小小加里奥', desc: '以我之名，不朽传奇！首次召唤仅 6 元', category: 'low', begin: '2026-10-20', end: '2026-12-02', daysLeft: 12, url: 'https://lol.qq.com/activity/index.shtml', image: 'https://ossweb-img.qq.com/images/clientpop/act/lol_1792634820_uploadnewsImg.jpg' },
        { id: 6, name: '全球总决赛限定 T1 小小芸阿娜', desc: '首次 3 元即有机会解锁全球总决赛限定小小英雄', category: 'low', begin: '2026-10-20', end: '2026-12-02', daysLeft: 12, url: 'https://lol.qq.com/activity/index.shtml', image: 'https://ossweb-img.qq.com/images/clientpop/act/lol_1792634780_uploadnewsImg.jpg' },
        { id: 7, name: '魔女 不朽乐芙兰', desc: '限时夺宝开启，黑夜使者不朽亚索回归', category: 'low', begin: '2026-10-05', end: '2027-01-07', daysLeft: 47, url: 'https://lol.qq.com/activity/index.shtml', image: 'https://ossweb-img.qq.com/images/clientpop/act/lol_1791510794_uploadnewsImg.jpg' },
        { id: 8, name: 'K/DA 不朽阿狸', desc: '限时夺宝开启，黑夜使者不朽亚索回归', category: 'low', begin: '2026-11-05', end: '2027-01-26', daysLeft: 67, url: 'https://lol.qq.com/activity/index.shtml', image: 'https://ossweb-img.qq.com/images/clientpop/act/lol_1795140327_uploadnewsImg.jpg' },
      ],
    }),

  videoMap: () =>
    ok({
      generatedAt: 0,
      count: 4,
      sourceMid: 9385598,
      items: {
        157054: { bvid: 'BV1TWALeWE2D', title: '神龙尊者 昼日真龙 亚索 双生传说皮肤 正式版展示' },
        157018: { bvid: 'BV1XV4y127Ts', title: '真实伤害 亚索 T3史诗皮肤 全炫彩展示' },
        103014: { bvid: 'BV1tD4y1N76A', title: '星之守护者 阿狸 ASU优化 T2皮肤' },
        103027: { bvid: 'BV1QT41197Ry', title: '灵魂莲华 阿狸 传说皮肤 2023ASU' },
      },
    }),
  videoRefresh: () => ok({ updated: false }),
  checkUpdate: () => ok({ hasUpdate: false, currentVersion: data.info.version, latest: null }),
  listPlans: () => ok({ plans: demoPlans }),
  savePlan: (payload = {}) => {
    const p = demoPlans.find((x) => x.id === payload.id)
    if (!p) return no('演示环境只支持编辑已有方案')
    if (Array.isArray(payload.skinIds)) p.skinIds = payload.skinIds.map(Number).filter(Boolean)
    if (payload.name != null) p.name = String(payload.name).slice(0, 60)
    if (payload.expiresAt !== undefined) p.expiresAt = payload.expiresAt || null
    p.updatedAt = new Date().toISOString()
    return ok(p)
  },
  deletePlan: (id) => {
    const i = demoPlans.findIndex((x) => x.id === id)
    if (i >= 0) demoPlans.splice(i, 1)
    return ok(true)
  },
  sharePlan: () => no('演示模式不支持分享方案'),
  importPlan: () => no('演示模式不支持导入方案'),
  skinParse: () => ok({ items: [], summary: { matched: 0 }, expiresAt: null }),
  analyze: () => no('演示模式不提供自动分析'),
  copyText: () => ok(true),
  openExternal: (url) => {
    if (url) window.open(url, '_blank', 'noopener,noreferrer')
    return ok(true)
  },
  relaunchElevated: () => ok(true),
  winMinimize: () => ok(true),
  winToggleMaximize: () => ok(true),
  winClose: () => ok(true),
}

import('../src/App.jsx').then(({ default: App }) => {
  createRoot(document.getElementById('root')).render(<App />)
})
