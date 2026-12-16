'use strict'
// offscreen capture 尺寸探针：打印 dsf/zoom/视口/capture 关系，跑完即退
const { app, BrowserWindow } = require('electron')
const path = require('node:path')

app.disableHardwareAcceleration()

app.whenReady().then(async () => {
  const tpl = path.join(__dirname, '..', 'resources', 'report', 'report-template.html')
  const data = { version: 1, generatedAt: new Date().toISOString(), puuid: 'x', serverId: 'TENCENT_HN1', season: { first: Date.UTC(2026, 2, 8), last: Date.UTC(2026, 11, 6), spanDays: 273, storedGames: 86 }, profile: { gameName: '夜航星', tagLine: 'CN1', signatureChampionId: 266, signatureGames: 20, signatureWinRate: 0.6, signatureKda: 3.2 }, numbers: { games: 86, wins: 56, losses: 30, winRate: 0.65, kills: 500, deaths: 300, assists: 700, kda: 4, pentas: 1, quadras: 2, bestStreak: 9, worstStreak: 5, lpPeak: 1150, lpPeakKnown: true, lpNet: 350, lpNetKnown: true, peakDamage: 41300, aloneGames: 40, aloneWinRate: 0.55 }, timeGrid: { timeZone: 'Asia/Shanghai', cells: Array.from({ length: 28 }, (_, i) => ({ weekday: i % 7, weekdayLabel: '周' + (i % 7), timeBucket: Math.floor(i / 7), timeLabel: '0' + Math.floor(i / 7) * 6 + ':00-0' + (Math.floor(i / 7) * 6 + 6) + ':00', games: i === 3 ? 12 : i % 3, wins: 1, losses: 0, winRate: 0.6 })) }, bestCell: { weekday: 0, timeBucket: 3, weekdayLabel: '周一', timeLabel: '18:00-24:00', games: 12, winRate: 0.66 }, nightShare: { games: 34, share: 0.4, winRate: 0.62 }, champions: [{ championId: 266, games: 20, wins: 12, winRate: 0.6, kda: 3.5 }, { championId: 103, games: 12, wins: 7, winRate: 0.58, kda: 3.1 }], highlights: [], duo: { friends: [], self: { games: 86, wins: 56, losses: 30, winRate: 0.65, aloneGames: 40, aloneWinRate: 0.55, lpDeltaSum: 350, lpKnown: 40 } }, rivals: [], partners: [], title: { key: 'penta', title: '五杀收藏家', subtitle: '这一年，{n} 次五杀响彻峡谷。' } }

  const win = new BrowserWindow({ width: 1500, height: 2000, show: false, frame: false, useContentSize: true, webPreferences: { offscreen: true } })
  const wc = win.webContents
  wc.setFrameRate(5)
  await win.loadFile(tpl)
  const dpr0 = await wc.executeJavaScript('window.devicePixelRatio', true)
  await wc.executeJavaScript(`window.__renderReport(${JSON.stringify(data)})`, true)
  const cssHeight = await wc.executeJavaScript('window.__getReportHeight()', true)
  console.log('[probe] dpr0=' + dpr0 + ' cssHeight=' + cssHeight)

  for (const zoom of [1, 1.6, 2]) {
    wc.setZoomFactor(zoom)
    await new Promise((r) => setTimeout(r, 300))
    const p = await wc.executeJavaScript('({iw: innerWidth, ih: innerHeight, dpr: devicePixelRatio})', true)
    win.setContentSize(Math.round(750 * zoom), Math.round(cssHeight * zoom))
    await new Promise((r) => setTimeout(r, 400))
    const p2 = await wc.executeJavaScript('({iw: innerWidth, ih: innerHeight, dpr: devicePixelRatio})', true)
    const img = await wc.capturePage()
    console.log('[probe] zoom=' + zoom + ' after-load=' + JSON.stringify(p) + ' after-resize=' + JSON.stringify(p2) + ' capture=' + JSON.stringify(img.getSize()))
  }
  win.destroy()
  app.quit()
})
