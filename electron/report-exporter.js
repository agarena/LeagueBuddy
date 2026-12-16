'use strict'

// 生涯报告长图导出：离屏 BrowserWindow 加载报告模板 → 注入数据渲染 →
// 等待图片/字体就绪 → 按内容高度重设窗口 → capturePage 导出 PNG。
// 模板是纯静态 HTML（resources/report/report-template.html），无打包器依赖。
// 尺寸策略：模板按 750 CSS px 设计；优先 2x 导出（1500 物理宽），内容过高时
// 自动降低缩放以保整图完整（Chromium 单帧高度上限 ~16000 物理像素）。

const { app, BrowserWindow } = require('electron')
const fs = require('node:fs')
const path = require('node:path')

const VIEW_CSS_WIDTH = 750   // 模板设计宽度（CSS px）
const PREFERRED_ZOOM = 2     // 首选 2x 高清导出
const MAX_PHYS_HEIGHT = 16000

function defaultTemplatePath() {
  if (app && app.isPackaged) {
    return path.join(process.resourcesPath, 'report', 'report-template.html')
  }
  return path.join(__dirname, '..', 'resources', 'report', 'report-template.html')
}

function sleep(ms) {
  return new Promise((resolve) => setTimeout(resolve, ms))
}

async function captureStablePage(webContents, expectedHeight, attempts = 6) {
  let img = null
  for (let i = 0; i < attempts; i += 1) {
    img = await webContents.capturePage()
    const size = img.getSize()
    if (size.height === expectedHeight && i > 0) break
    await sleep(220)
  }
  return img
}

async function exportReportPng({ data, templatePath, outPath } = {}) {
  if (!data) throw Object.assign(new Error('缺少报告数据'), { code: 'NO_DATA' })
  const tpl = templatePath || defaultTemplatePath()
  if (!fs.existsSync(tpl)) {
    throw Object.assign(new Error(`报告模板不存在：${tpl}`), { code: 'TEMPLATE_MISSING' })
  }
  const rawTarget = outPath || path.join(app.getPath('userData'), 'reports', `生涯报告-${stamp()}.png`)
  const target = /\.png$/i.test(rawTarget) ? rawTarget : `${rawTarget}.png`

  const win = new BrowserWindow({
    width: VIEW_CSS_WIDTH * PREFERRED_ZOOM,
    height: 2000,
    show: false,
    frame: false,
    useContentSize: true,
    resizable: false,
    webPreferences: { offscreen: true },
  })
  try {
    const wc = win.webContents
    wc.setFrameRate(5)
    await win.loadFile(tpl)
    // 离屏窗口跟随系统 DPI（如 125%），在默认 zoom 下实测 devicePixelRatio，
    // 反推 zoom 使"视口 CSS 宽 = 750"，输出物理尺寸 = css 尺寸 × 目标倍率。
    const dsf = Math.max(1, Number(await wc.executeJavaScript('window.devicePixelRatio', true)) || 1)
    // 模板内部完成：英雄名拉取 → DOM 渲染 → 图片 decode → fonts.ready → 双帧
    await wc.executeJavaScript(`window.__renderReport(${JSON.stringify(data)})`, true)
    const cssHeight = Math.ceil(Number(await wc.executeJavaScript('window.__getReportHeight()', true)))
    if (!Number.isFinite(cssHeight) || cssHeight <= 0) {
      throw Object.assign(new Error('报告高度测量失败'), { code: 'MEASURE_FAILED' })
    }
    const cssZoom = Math.max(1, Math.min(PREFERRED_ZOOM, MAX_PHYS_HEIGHT / cssHeight))
    // 设备像素/CSS px（devicePixelRatio）= dsf × zoom；capture 尺寸 = innerWidth × dpr。
    // dsf 初值可能有瞬态（loadFile 后立即读会拿到错值），因此闭环校准：
    // 反复调 zoom 直到实测 dpr ≈ cssZoom，此时 capture = css 尺寸 × cssZoom。
    let zoom = cssZoom / dsf
    wc.setZoomFactor(zoom)
    await sleep(120)
    let dpr = Number(await wc.executeJavaScript('window.devicePixelRatio', true)) || cssZoom
    for (let i = 0; i < 3 && Math.abs(dpr - cssZoom) > 0.02; i += 1) {
      zoom = zoom * (cssZoom / dpr)
      wc.setZoomFactor(zoom)
      await sleep(150)
      dpr = Number(await wc.executeJavaScript('window.devicePixelRatio', true)) || dpr
    }
    const physWidth = Math.round(VIEW_CSS_WIDTH * zoom)
    const physHeight = Math.round(cssHeight * zoom)
    win.setContentSize(physWidth, physHeight)
    await sleep(400)
    if (process.env.LEAGUEBUDDY_REPORT_DEBUG === '1') {
      const probe = await wc.executeJavaScript('({iw: innerWidth, ih: innerHeight, dpr: devicePixelRatio, sh: document.documentElement.scrollHeight})', true)
      console.log('[report:debug] zoom=' + zoom.toFixed(3) + ' cssZoom=' + cssZoom + ' cssHeight=' + cssHeight + ' phys=' + physWidth + 'x' + physHeight + ' probe=' + JSON.stringify(probe))
    }
    const img = await captureStablePage(wc, Math.round(cssHeight * dpr))
    if (!img || img.isEmpty()) {
      throw Object.assign(new Error('截图失败：画面为空'), { code: 'CAPTURE_EMPTY' })
    }
    fs.mkdirSync(path.dirname(target), { recursive: true })
    fs.writeFileSync(target, img.toPNG())
    return { outPath: target, width: img.getSize().width, height: img.getSize().height }
  } finally {
    win.destroy()
  }
}

function stamp() {
  const d = new Date()
  const p = (v) => String(v).padStart(2, '0')
  return `${d.getFullYear()}${p(d.getMonth() + 1)}${p(d.getDate())}-${p(d.getHours())}${p(d.getMinutes())}${p(d.getSeconds())}`
}

function suggestReportPath() {
  const name = `生涯报告-${stamp()}.png`
  try {
    return path.join(app.getPath('desktop'), name)
  } catch {
    return path.join(app.getPath('userData'), 'reports', name)
  }
}

module.exports = { exportReportPng, defaultTemplatePath, suggestReportPath }
