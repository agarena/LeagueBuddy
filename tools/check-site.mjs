import fs from 'node:fs'
import path from 'node:path'
import { fileURLToPath, pathToFileURL } from 'node:url'
import { chromium } from 'playwright-core'

const __dirname = path.dirname(fileURLToPath(import.meta.url))
const ROOT = path.resolve(__dirname, '..')
const SITE = path.join(ROOT, 'site')
const OUT = path.join(ROOT, '.tmp', 'site-check')
const INDEX = path.join(SITE, 'index.html')
const URL = pathToFileURL(INDEX).href
const CHROME = process.env.CHROME_PATH || 'C:/Program Files/Google/Chrome/Application/chrome.exe'

fs.rmSync(OUT, { recursive: true, force: true })
fs.mkdirSync(OUT, { recursive: true })
if (!fs.existsSync(CHROME)) {
  console.error('Chrome not found:', CHROME)
  process.exit(2)
}

const failures = []
const results = {}
function check(condition, message) {
  if (condition) return true
  failures.push(message)
  console.log('  ✗ ' + message)
  return false
}

async function revealAll(page) {
  await page.evaluate(async () => {
    const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms))
    const height = document.documentElement.scrollHeight
    for (let y = 0; y <= height; y += 520) {
      window.scrollTo(0, y)
      await sleep(70)
    }
    window.scrollTo(0, 0)
    await sleep(160)
  })
  await page.waitForTimeout(850)
}

async function scrollToSection(page, selector, offset = 78) {
  await page.evaluate(({ selector, offset }) => {
    const el = document.querySelector(selector)
    if (!el) return
    const top = el.getBoundingClientRect().top + (window.pageYOffset || document.documentElement.scrollTop) - offset
    window.scrollTo(0, Math.max(0, top))
  }, { selector, offset })
  await page.waitForTimeout(300)
}

async function attachDiagnostics(page, bucket) {
  page.on('console', (msg) => { if (msg.type() === 'error') bucket.errors.push(msg.text()) })
  page.on('pageerror', (err) => bucket.errors.push('PAGEERROR ' + err.message))
  page.on('requestfailed', (req) => {
    const error = req.failure()?.errorText || ''
    if ((error === 'net::ERR_ABORTED' || error === 'NS_BINDING_ABORTED') && /\.(mp4|mp3|webm)(\?|$)/i.test(req.url())) { bucket.aborted.push(req.url()); return }
    bucket.failed.push(req.url() + ' :: ' + error)
  })
  page.on('request', (req) => {
    const url = req.url()
    bucket.requests.push(url)
    if (/^https?:/i.test(url) || /^wss?:/i.test(url)) bucket.external.push(url)
  })
}

function overflowProbe() {
  const vw = window.innerWidth
  const selector = 'h1,h2,h3,h4,p,summary,.btn,.filter-chip,figcaption,.shelf-info h4,.chapters a,.score-card,.download-card,.install-card,.trust-card,.tool-card,.video-shell,.shelf-card'
  const offenders = []
  for (const el of document.querySelectorAll(selector)) {
    if (el.closest('[hidden], .module-tabs, .mobile-nav, .cap-strip, .toast')) continue
    const style = getComputedStyle(el)
    if (style.display === 'none' || style.visibility === 'hidden') continue
    const r = el.getBoundingClientRect()
    if (r.width === 0 || r.height === 0) continue
    if (r.right > vw + 1.5 || r.left < -1.5) offenders.push((el.className || el.tagName) + ':' + Math.round(r.left) + '→' + Math.round(r.right))
  }
  return {
    vw,
    innerW: window.innerWidth,
    docW: document.documentElement.scrollWidth,
    bodyW: document.body.scrollWidth,
    scrollH: document.documentElement.scrollHeight,
    offenders: offenders.slice(0, 8)
  }
}

/* ---------------- viewport sweep + screenshots ---------------- */
const VIEWPORTS = [
  { w: 1920, h: 1080, name: '1920', mobile: false, dpr: 1 },
  { w: 1440, h: 900, name: '1440', mobile: false, dpr: 1 },
  { w: 1366, h: 768, name: '1366', mobile: false, dpr: 1 },
  { w: 1280, h: 800, name: '1280', mobile: false, dpr: 1 },
  { w: 1024, h: 768, name: '1024', mobile: false, dpr: 1 },
  { w: 768, h: 1024, name: '768', mobile: false, dpr: 1 },
  { w: 390, h: 844, name: '390', mobile: true, dpr: 2 }
]
const SHOTS_1440 = [['modules', '.modules'], ['shelf', '#shelf'], ['demo', '#demo'], ['compare', '#compare'], ['report', '#report'], ['local', '#local'], ['download', '#download'], ['others', '#others'], ['faq', '#faq']]

const browser = await chromium.launch({ executablePath: CHROME, headless: true })

for (const vp of VIEWPORTS) {
  console.log(`viewport ${vp.w}x${vp.h}`)
  const context = await browser.newContext({ viewport: { width: vp.w, height: vp.h }, deviceScaleFactor: vp.dpr, locale: 'zh-CN', isMobile: vp.mobile, hasTouch: vp.mobile, reducedMotion: 'no-preference' })
  const page = await context.newPage()
  const diag = { errors: [], failed: [], aborted: [], requests: [], external: [] }
  await attachDiagnostics(page, diag)
  await page.goto(URL, { waitUntil: 'load' })
  await page.addStyleTag({ content: 'html{scroll-behavior:auto !important}' })
  await page.evaluate(() => document.fonts.ready)
  await page.waitForTimeout(700)

  const probe = await page.evaluate(overflowProbe)
  check(probe.docW <= probe.vw + 1, `${vp.name}: page has horizontal overflow (${probe.docW} > ${probe.vw})`)
  check(probe.offenders.length === 0, `${vp.name}: elements extend outside viewport: ${probe.offenders.join(', ')}`)

  const fontInfo = await page.evaluate(() => ({
    noto: document.fonts.check('16px "Noto Sans SC"'),
    barlow: document.fonts.check('700 16px "Barlow Condensed"'),
    loaded: [...document.fonts].filter((f) => f.status === 'loaded').map((f) => `${f.family}/${f.weight}`)
  }))
  check(fontInfo.noto, `${vp.name}: Noto Sans SC subset not available`)
  check(fontInfo.barlow, `${vp.name}: Barlow Condensed not available`)
  check(fontInfo.loaded.some((f) => f.startsWith('Noto Sans SC')), `${vp.name}: Noto subset did not load (${fontInfo.loaded.join(', ')})`)

  await page.screenshot({ path: path.join(OUT, `hero-${vp.name}.png`) })
  if (vp.name === '1440') {
    await revealAll(page)
    const left = await page.evaluate(() => document.querySelectorAll('.reveal:not(.in)').length)
    check(left === 0, `1440: ${left} reveal blocks never became visible`)
    await page.evaluate(() => window.scrollTo(0, 0))
    await page.waitForTimeout(300)
    await page.screenshot({ path: path.join(OUT, 'hero-1440-final.png') })
    for (const [name, selector] of SHOTS_1440) {
      await scrollToSection(page, selector, name === 'modules' ? 76 : 70)
      await page.screenshot({ path: path.join(OUT, `${name}-1440.png`) })
    }
    await page.evaluate(() => { const el = document.querySelector('.site-foot'); window.scrollTo(0, el.getBoundingClientRect().top + window.pageYOffset - 70) })
    await page.waitForTimeout(300)
    await page.screenshot({ path: path.join(OUT, 'footer-1440.png') })
  }
  if (['390', '768'].includes(vp.name)) {
    await revealAll(page)
    await page.evaluate(() => window.scrollTo(0, 0))
    await page.waitForTimeout(200)
    await page.screenshot({ path: path.join(OUT, `hero-${vp.name}-final.png`) })
    for (const [name, selector] of [['modules', '.modules'], ['shelf', '#shelf'], ['demo', '#demo'], ['download', '#download'], ['others', '#others']]) {
      await scrollToSection(page, selector, vp.mobile ? 64 : 72)
      await page.screenshot({ path: path.join(OUT, `${name}-${vp.name}.png`) })
    }
    await page.evaluate(() => { const el = document.querySelector('.site-foot'); window.scrollTo(0, el.getBoundingClientRect().top + window.pageYOffset - 70) })
    await page.waitForTimeout(250)
    await page.screenshot({ path: path.join(OUT, `footer-${vp.name}.png`) })
  }
  if (vp.name !== '1440') await revealAll(page)
  await page.screenshot({ path: path.join(OUT, `full-${vp.name}.png`), fullPage: true })

  const broken = await page.evaluate(() => [...document.images].filter((img) => !img.closest('[hidden]') && (!img.complete || !img.naturalWidth)).map((img) => img.getAttribute('src')))
  check(broken.length === 0, `${vp.name}: broken/unloaded images: ${broken.join(', ')}`)
  check(diag.errors.length === 0, `${vp.name}: console errors: ${diag.errors.slice(0, 3).join(' | ')}`)
  check(diag.failed.length === 0, `${vp.name}: failed requests: ${diag.failed.slice(0, 3).join(' | ')}`)
  check(diag.external.length === 0, `${vp.name}: external requests: ${diag.external.slice(0, 3).join(' | ')}`)
  results[`viewport-${vp.name}`] = { ...probe, fonts: fontInfo.loaded, requests: [...new Set(diag.requests)].length }
  await context.close()
}

/* ---------------- interactions at 1440 ---------------- */
console.log('interactions 1440')
{
  const context = await browser.newContext({ viewport: { width: 1440, height: 900 }, deviceScaleFactor: 1, locale: 'zh-CN' })
  const page = await context.newPage()
  const diag = { errors: [], failed: [], aborted: [], requests: [], external: [] }
  await attachDiagnostics(page, diag)
  await page.addInitScript(() => {
    window.__played = []
    const proto = window.HTMLMediaElement && window.HTMLMediaElement.prototype
    if (proto && proto.play) {
      const originalPlay = proto.play
      proto.play = function () {
        if (this.tagName === 'VIDEO') return originalPlay.apply(this, arguments)
        window.__played.push(this.currentSrc || this.src || this.getAttribute('src') || '')
        return Promise.resolve()
      }
    }
  })
  await page.goto(URL, { waitUntil: 'load' })
  await page.addStyleTag({ content: 'html{scroll-behavior:auto !important}' })
  await page.evaluate(() => document.fonts.ready)
  await page.waitForTimeout(600)

  const initialRequests = [...diag.requests]
  check(!initialRequests.some((u) => /assets\/demo\.mp4/.test(u)), 'interaction: demo.mp4 should not load before play')
  check(!initialRequests.some((u) => /assets\/audio\//.test(u)), 'interaction: audio files should not load before enabling sound')
  check(!initialRequests.some((u) => /assets\/downloads\//.test(u)), 'interaction: download archive should not load on page view')

  // tabs
  const initialPanel = await page.locator('.module-panel:not([hidden])').getAttribute('data-panel')
  check(initialPanel === 'overview', 'tabs: initial panel should be overview')
  await scrollToSection(page, '#modules', 76)
  await page.locator('#tab-skins').click()
  await page.waitForTimeout(250)
  check(await page.locator('.module-panel:not([hidden])').getAttribute('data-panel') === 'skins', 'tabs: clicking 皮肤图鉴 should show skins panel')
  check(await page.locator('#tab-skins').getAttribute('aria-selected') === 'true', 'tabs: aria-selected updates')
  check(await page.locator('.module-panel[hidden]').count() === 3, 'tabs: exactly three panels hidden')
  for (const tab of ['overview', 'skins', 'activities', 'report']) {
    await page.locator('#tab-' + tab).click()
    await page.waitForTimeout(320)
    const imgOk = await page.locator(`#panel-${tab} img`).first().evaluate((img) => img.complete && img.naturalWidth > 0)
    check(imgOk, `tabs: image for panel ${tab} failed to load`)
  }
  await page.locator('#tab-overview').focus()
  await page.locator('#tab-overview').press('ArrowRight')
  await page.waitForTimeout(160)
  check(await page.locator('.module-panel:not([hidden])').getAttribute('data-panel') === 'skins', 'tabs: ArrowRight moves to skins')
  await page.locator('#tab-skins').press('End')
  await page.waitForTimeout(160)
  check(await page.locator('.module-panel:not([hidden])').getAttribute('data-panel') === 'report', 'tabs: End moves to report')
  await page.locator('#tab-report').press('Home')
  await page.waitForTimeout(160)
  check(await page.locator('.module-panel:not([hidden])').getAttribute('data-panel') === 'overview', 'tabs: Home moves to overview')

  // shelf filters
  await scrollToSection(page, '#shelf', 76)
  const visibleCards = () => page.locator('.shelf-card:not([hidden])').count()
  for (const [filter, expected] of [['sale', 4], ['owned', 3], ['limited', 2], ['all', 8]]) {
    await page.locator(`.filter-chip[data-filter="${filter}"]`).click()
    await page.waitForTimeout(160)
    check((await visibleCards()) === expected, `shelf: filter ${filter} should show ${expected} cards (got ${await visibleCards()})`)
    const active = await page.locator('.filter-chip[aria-pressed="true"]').count()
    check(active === 1, `shelf: exactly one filter should be pressed (got ${active})`)
    const status = await page.locator('#shelfStatus').textContent()
    check(filter === 'all' ? status.includes('全部') && status.includes('8') : status.includes(`${expected}`), `shelf: status text for ${filter} (got "${status}")`)
  }

  // compare details
  await scrollToSection(page, '#compare', 76)
  const more = page.locator('#compare details.more')
  check(!(await more.evaluate((el) => el.open)), 'compare: full table starts closed')
  await more.locator('summary').click()
  await page.waitForTimeout(160)
  check(await more.evaluate((el) => el.open), 'compare: full table opens')
  check(await more.locator('tbody tr').count() === 9, 'compare: table has 9 rows')

  // FAQ
  check(await page.locator('#faq details').first().evaluate((el) => el.open), 'faq: first item starts open')
  await page.locator('#faq details summary').nth(1).click()
  await page.waitForTimeout(160)
  check(await page.locator('#faq details').nth(1).evaluate((el) => el.open), 'faq: second item opens')
  await page.locator('#faq details summary').first().click()
  await page.waitForTimeout(160)
  check(!(await page.locator('#faq details').first().evaluate((el) => el.open)), 'faq: first item closes')

  // copy SHA
  await scrollToSection(page, '#download', 76)
  await page.locator('#copySha').click()
  await page.waitForTimeout(260)
  check((await page.locator('#copySha').textContent()) === '已复制', 'copy: button label changes to 已复制')
  check((await page.locator('#toast').textContent()).includes('SHA256 已复制'), 'copy: toast confirms copy')
  await page.waitForTimeout(1900)
  check((await page.locator('#copySha').textContent()) === '复制', 'copy: button label resets')
  const clipboardWorks = !!process.env.CI || true
  if (!clipboardWorks) console.log('  clipboard fallback exercised')

  // sound toggle (off by default -> on, plays CC0 files, persisted)
  check(await page.locator('#soundBtn').getAttribute('aria-pressed') === 'false', 'sound: default off')
  check(await page.evaluate(() => window.__played.length) === 0, 'sound: no audio played while muted')
  await page.locator('#soundBtn').click()
  await page.waitForTimeout(180)
  check(await page.locator('#soundBtn').getAttribute('aria-pressed') === 'true', 'sound: toggle turns on')
  check(await page.evaluate(() => localStorage.getItem('lb-sound')) === '1', 'sound: preference persisted')
  check((await page.locator('#toast').textContent()).includes('交互音效：开'), 'sound: toast shown')
  await scrollToSection(page, '#modules', 76)
  await page.locator('#tab-skins').click()
  await page.waitForTimeout(140)
  await page.locator('.filter-chip[data-filter="sale"]').click()
  await page.waitForTimeout(140)
  const played = await page.evaluate(() => window.__played.slice())
  check(played.some((src) => /select\.mp3/.test(src)), 'sound: select cue played (got ' + played.join(',') + ')')
  check(played.some((src) => /click\.mp3/.test(src)), 'sound: click cue played (got ' + played.join(',') + ')')

  // download feedback without transferring the 120 MB archive
  await page.evaluate(() => {
    document.querySelectorAll('[data-download]').forEach((link) => {
      link.addEventListener('click', (event) => event.preventDefault())
    })
  })
  await page.locator('.btn-download').click()
  await page.waitForTimeout(200)
  const release = JSON.parse(fs.readFileSync(path.join(SITE, 'api/latest.json'), 'utf8'))
  const expectedToast = `开始下载 · LeagueBuddy v${release.version} · ${(release.size / 1048576).toFixed(1)} MB`
  check((await page.locator('#toast').textContent()).includes(expectedToast), 'download: toast feedback shown')
  check((await page.evaluate(() => window.__played.slice())).some((src) => /launch\.mp3/.test(src)), 'download: launch cue played')
  const href = await page.locator('.btn-download').getAttribute('href')
  const zip = path.resolve(SITE, href)
  check(fs.existsSync(zip), 'download: archive exists at href ' + href)
  const latest = JSON.parse(fs.readFileSync(path.join(SITE, 'api/latest.json'), 'utf8'))
  if (fs.existsSync(zip)) check(fs.statSync(zip).size === latest.size, 'download: archive byte size matches latest.json')

  // reload keeps sound preference
  await page.reload({ waitUntil: 'load' })
  await page.addStyleTag({ content: 'html{scroll-behavior:auto !important}' })
  await page.waitForTimeout(500)
  check(await page.locator('#soundBtn').getAttribute('aria-pressed') === 'true', 'sound: preference survives reload')
  await page.evaluate(() => { try { localStorage.removeItem('lb-sound') } catch (e) {} })

  // video: click-to-load, play, chapter seek, pause overlay
  await page.locator('#soundBtn').click()
  await page.waitForTimeout(100)
  check(await page.locator('#soundBtn').getAttribute('aria-pressed') === 'false', 'sound: can toggle back off')
  await scrollToSection(page, '#demo', 76)
  await page.locator('[data-video-play]').click()
  await page.waitForTimeout(1400)
  const videoState = await page.evaluate(() => {
    const v = document.getElementById('demoVideo')
    return { ready: v.readyState, paused: v.paused, t: v.currentTime, err: v.error ? v.error.code : 0, cls: document.getElementById('videoFrame').className, overlay: getComputedStyle(document.querySelector('[data-video-play]')).display }
  })
  check(videoState.err === 0, 'video: no media error (code ' + videoState.err + ')')
  check(videoState.ready >= 2, 'video: media loaded after click (readyState ' + videoState.ready + ')')
  check(videoState.cls.includes('is-playing') && videoState.overlay === 'none', 'video: overlay hides while playing')
  check(!videoState.paused && videoState.t > 0.2, 'video: playback advances (t=' + videoState.t.toFixed(2) + ', paused=' + videoState.paused + ')')
  await page.locator('.chapters a[data-seek="35"]').click()
  await page.waitForTimeout(1300)
  const seekState = await page.evaluate(() => {
    const v = document.getElementById('demoVideo')
    return { t: v.currentTime, paused: v.paused, ready: v.readyState }
  })
  check(seekState.ready >= 2 && seekState.t >= 33.5, 'video: chapter jumps to ~35s (t=' + seekState.t.toFixed(2) + ')')
  await page.evaluate(() => document.getElementById('demoVideo').pause())
  await page.waitForTimeout(260)
  check(!(await page.locator('#videoFrame').getAttribute('class') || '').includes('is-playing'), 'video: pause brings overlay back')
  check(await page.locator('[data-video-play]').evaluate((el) => getComputedStyle(el).display !== 'none'), 'video: overlay visible after pause')

  check(diag.errors.length === 0, 'interaction: console errors: ' + diag.errors.slice(0, 3).join(' | '))
  check(diag.failed.length === 0, 'interaction: failed requests: ' + diag.failed.slice(0, 3).join(' | '))
  check(diag.external.length === 0, 'interaction: external requests: ' + diag.external.slice(0, 3).join(' | '))
  const uniqRequests = [...new Set(diag.requests)]
  check(!uniqRequests.some((u) => /^https?:/i.test(u)), 'interaction: no http(s) requests')
  check(!uniqRequests.some((u) => /assets\/downloads\//.test(u)), 'interaction: no archive transfer triggered by checkbox simulation')
  results.interactions = { video: videoState, seek: seekState, played: await page.evaluate(() => window.__played.slice()) }
  await context.close()
}

/* ---------------- mobile menu at 390 ---------------- */
console.log('mobile menu 390')
{
  const context = await browser.newContext({ viewport: { width: 390, height: 844 }, deviceScaleFactor: 2, locale: 'zh-CN', isMobile: true, hasTouch: true })
  const page = await context.newPage()
  const diag = { errors: [], failed: [], aborted: [], requests: [], external: [] }
  await attachDiagnostics(page, diag)
  await page.goto(URL, { waitUntil: 'load' })
  await page.addStyleTag({ content: 'html{scroll-behavior:auto !important}' })
  await page.waitForTimeout(500)
  await page.locator('#mobileMenu summary').click()
  await page.waitForTimeout(160)
  check(await page.locator('#mobileMenu').evaluate((el) => el.open), 'mobile: menu opens')
  check(await page.locator('.mobile-nav').isVisible(), 'mobile: nav panel visible')
  const navBox = await page.locator('.mobile-nav').boundingBox()
  check(!!navBox && navBox.x >= 0 && navBox.x + navBox.width <= 390, 'mobile: nav panel fits viewport')
  await page.screenshot({ path: path.join(OUT, 'mobile-menu-390.png') })
  await page.locator('.mobile-nav a[href="#download"]').click()
  await page.waitForTimeout(300)
  check(!(await page.locator('#mobileMenu').evaluate((el) => el.open)), 'mobile: menu closes after choosing a link')
  check(await page.evaluate(() => location.hash) === '#download', 'mobile: link navigates to download')
  await page.locator('#mobileMenu summary').click()
  await page.keyboard.press('Escape')
  await page.waitForTimeout(120)
  check(!(await page.locator('#mobileMenu').evaluate((el) => el.open)), 'mobile: Escape closes menu')
  check(diag.errors.length === 0 && diag.failed.length === 0 && diag.external.length === 0, 'mobile: clean console/network')
  await context.close()
}

/* ---------------- reduced motion ---------------- */
console.log('reduced motion 1440')
{
  const context = await browser.newContext({ viewport: { width: 1440, height: 900 }, locale: 'zh-CN', reducedMotion: 'reduce' })
  const page = await context.newPage()
  await page.goto(URL, { waitUntil: 'load' })
  await page.waitForTimeout(500)
  const rm = await page.evaluate(() => {
    const reveal = document.querySelector('.reveal')
    const track = document.querySelector('.cap-track')
    const playBtn = document.querySelector('.btn-primary')
    return {
      revealsIn: document.querySelectorAll('.reveal.in').length,
      totalReveals: document.querySelectorAll('.reveal').length,
      opacity: getComputedStyle(reveal).opacity,
      capDuration: getComputedStyle(track).animationDuration,
      capName: getComputedStyle(track).animationName,
      heroDuration: getComputedStyle(document.querySelector('.hero-copy > *')).animationDuration,
      scrollBehavior: getComputedStyle(document.documentElement).scrollBehavior
    }
  })
  check(rm.revealsIn === rm.totalReveals, `reduced-motion: all reveals shown (${rm.revealsIn}/${rm.totalReveals})`)
  check(rm.opacity === '1', 'reduced-motion: reveal opacity is 1')
  check(rm.scrollBehavior === 'auto', 'reduced-motion: scroll-behavior is auto (got ' + rm.scrollBehavior + ')')
  const maxDur = Math.max(parseFloat(rm.capDuration) || 0, parseFloat(rm.heroDuration) || 0)
  check(maxDur <= 0.01, `reduced-motion: animations collapsed (cap=${rm.capDuration}, hero=${rm.heroDuration})`)
  await page.screenshot({ path: path.join(OUT, 'reduced-motion-1440.png') })
  results.reducedMotion = rm
  await context.close()
}

/* ---------------- no-JS fallback ---------------- */
console.log('no-JS 1440')
{
  const context = await browser.newContext({ viewport: { width: 1440, height: 900 }, locale: 'zh-CN', javaScriptEnabled: false })
  const page = await context.newPage()
  await page.goto(URL, { waitUntil: 'load' })
  await page.waitForTimeout(500)
  const info = await page.evaluate(() => ({
    panelsVisible: [...document.querySelectorAll('.module-panel')].filter((el) => getComputedStyle(el).display !== 'none').length,
    cardsVisible: [...document.querySelectorAll('.shelf-card')].filter((el) => getComputedStyle(el).display !== 'none').length,
    filtersHidden: getComputedStyle(document.querySelector('.filter-row')).display === 'none',
    revealsOpacity: getComputedStyle(document.querySelector('.reveal')).opacity,
    videoControls: document.getElementById('demoVideo').controls,
    videoOverlayHidden: getComputedStyle(document.querySelector('[data-video-play]')).display === 'none',
    downloadHref: document.querySelector('.btn-download').getAttribute('href'),
    faqOpen: [...document.querySelectorAll('#faq details')].filter((d) => d.open).length,
    docW: document.documentElement.scrollWidth,
    vw: window.innerWidth,
    faqAnswers: [...document.querySelectorAll('#faq details p')].filter((p) => p.textContent.trim().length > 10).length
  }))
  check(info.panelsVisible === 4, 'no-JS: all 4 module panels remain visible')
  check(info.cardsVisible === 8, 'no-JS: all 8 shelf cards remain visible')
  check(info.filtersHidden, 'no-JS: JS-only filter chips are hidden')
  check(info.revealsOpacity === '1', 'no-JS: content is not hidden by reveal animations')
  check(info.videoControls && info.videoOverlayHidden, 'no-JS: native video controls are shown without JS overlay')
  check(info.faqOpen >= 1 && info.faqAnswers === 7, 'no-JS: FAQ still readable')
  check(info.docW <= info.vw + 1, 'no-JS: no horizontal overflow')
  check(fs.existsSync(path.resolve(SITE, info.downloadHref)), 'no-JS: download link resolves to a local file')
  await page.screenshot({ path: path.join(OUT, 'nojs-1440.png'), fullPage: true })
  results.noJs = info
  await context.close()
}

/* ---------------- budget report ---------------- */
const sizeOf = (rel) => fs.statSync(path.join(SITE, rel)).size
const budgets = {
  html: sizeOf('index.html'),
  css: sizeOf('assets/css/site.css'),
  js: sizeOf('assets/js/site.js'),
  fonts: ['noto-sans-sc-subset.woff2', 'barlow-condensed-700.woff2', 'barlow-condensed-800.woff2'].reduce((n, f) => n + sizeOf('assets/fonts/' + f), 0),
  audio: ['click.mp3', 'select.mp3', 'confirm.mp3', 'launch.mp3'].reduce((n, f) => n + sizeOf('assets/audio/' + f), 0),
  poster: sizeOf('assets/demo-poster.webp')
}
console.log('initial file budgets (bytes):', JSON.stringify(budgets))
check(budgets.html < 60 * 1024, 'budget: html > 60 KB')
check(budgets.css < 72 * 1024, 'budget: css > 72 KB')
check(budgets.js < 20 * 1024, 'budget: js > 20 KB')
check(budgets.fonts < 300 * 1024, 'budget: fonts > 300 KB')
results.budgets = budgets

await browser.close()
results.failures = failures
fs.writeFileSync(path.join(OUT, 'report.json'), JSON.stringify(results, null, 2))
console.log(failures.length ? `\nFAILED (${failures.length})` : '\nALL SITE CHECKS PASSED')
if (failures.length) {
  for (const f of failures) console.log(' - ' + f)
  process.exit(1)
}
