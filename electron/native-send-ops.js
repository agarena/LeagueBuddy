'use strict'

const VK = {
  enter: 13,
  return: 13,
  esc: 27,
  escape: 27,
  tab: 9,
  space: 32,
  backspace: 8,
  delete: 46,
  del: 46,
  shift: 16,
  ctrl: 17,
  control: 17,
  alt: 18,
  win: 91,
  capslock: 20,
  caps: 20,
  scrolllock: 145,
  pause: 19,
  insert: 45,
  home: 36,
  end: 35,
  pageup: 33,
  pagedown: 34,
  up: 38,
  down: 40,
  left: 37,
  right: 39,
  f1: 112,
  f2: 113,
  f3: 114,
  f4: 115,
  f5: 116,
  f6: 117,
  f7: 118,
  f8: 119,
  f9: 120,
  f10: 121,
  f11: 122,
  f12: 123,
}

function vkForName(rawName) {
  const name = String(rawName || '').trim()
  if (!name) return null
  const lower = name.toLowerCase()
  if (Object.prototype.hasOwnProperty.call(VK, lower)) return VK[lower]
  if (name.length === 1) {
    const code = name.toUpperCase().charCodeAt(0)
    if ((code >= 65 && code <= 90) || (code >= 48 && code <= 57)) return code
  }
  return null
}

function parseKeySpec(spec) {
  const parts = String(spec || '').split('+').map((part) => part.trim()).filter(Boolean)
  if (!parts.length) throw Object.assign(new Error(`键名「${spec}」为空`), { code: 'BAD_KEY' })
  const mainName = parts[parts.length - 1]
  const main = vkForName(mainName)
  if (!main) throw Object.assign(new Error(`无法识别的键名「${mainName}」`), { code: 'BAD_KEY' })
  const mods = []
  for (const name of parts.slice(0, -1)) {
    const vk = vkForName(name)
    if (!vk) throw Object.assign(new Error(`无法识别的修饰键「${name}」`), { code: 'BAD_KEY' })
    mods.push(vk)
  }
  return { mods, main }
}

function delay(ms) {
  return new Promise((resolve) => setTimeout(resolve, ms))
}

function getRawNative() {
  return require('../core/vendor/akari/akari-input-win64.node')
}

function createNativeSendOps({ nativeInputService, clipboard, raw = null, holdMs = 50 } = {}) {
  const getNative = () => raw || getRawNative()
  const clip = clipboard || require('electron').clipboard

  async function keyDownUp(spec) {
    const { mods, main } = parseKeySpec(spec)
    const native = getNative()
    let firstError = null
    for (const vk of mods) {
      try { await native.sendKey(vk, true) } catch (error) { firstError = firstError || error }
    }
    try {
      await native.sendKey(main, true)
    } catch (error) {
      firstError = firstError || error
      for (const vk of [...mods].reverse()) {
        try { await native.sendKey(vk, false) } catch { /* ignore */ }
      }
      throw firstError
    }
    await delay(holdMs)
    try {
      await native.sendKey(main, false)
    } catch (error) {
      firstError = firstError || error
    }
    for (const vk of [...mods].reverse()) {
      try { await native.sendKey(vk, false) } catch (error) { firstError = firstError || error }
    }
    if (firstError) throw firstError
  }

  async function sendUnicode(text) {
    await getNative().sendString(String(text || ''))
  }

  function beginSendWindow(ms) {
    const native = getNative()
    if (typeof native.beginSendWindow === 'function') native.beginSendWindow(ms)
  }

  function endSendWindow() {
    const native = getNative()
    if (typeof native.endSendWindow === 'function') native.endSendWindow()
  }

  function modifierKeysDown() {
    const native = getNative()
    return typeof native.modifierKeysDown === 'function' ? !!native.modifierKeysDown() : false
  }

  function clipboardSave(text) {
    const formats = clip.availableFormats().map((format) => String(format).toLowerCase())
    const allowed = new Set(['text/plain', 'text/html'])
    const unsupported = formats.filter((format) => !allowed.has(format))
    if (unsupported.length) {
      throw Object.assign(new Error('当前剪贴板含无法安全备份的内容（图片/文件等）；请在「对局 → 游戏内发送」关闭剪贴板粘贴后重试'), { code: 'CLIPBOARD_UNSUPPORTED' })
    }
    const snapshot = {
      text: clip.readText(),
      html: formats.includes('text/html') ? clip.readHTML() : null,
    }
    clip.writeText(String(text || ''))
    const written = clip.readText()
    let restored = false
    return () => {
      if (restored) return
      restored = true
      try {
        if (clip.readText() !== written) return
        if (snapshot.html != null) clip.write({ text: snapshot.text, html: snapshot.html })
        else clip.writeText(snapshot.text)
      } catch {
        /* restore failure must not break sending */
      }
    }
  }

  return {
    raw: getNative,
    keyDownUp,
    sendUnicode,
    beginSendWindow,
    endSendWindow,
    modifierKeysDown,
    clipboardSave,
  }
}

function isGameProcessForeground(raw = null) {
  try {
    const native = raw || getRawNative()
    const info = typeof native.getForegroundInfo === 'function' ? native.getForegroundInfo() : null
    const processName = String((info && info.process) || '').toLowerCase()
    return processName === 'league of legends.exe'
  } catch {
    return false
  }
}

module.exports = {
  vkForName,
  parseKeySpec,
  createNativeSendOps,
  isGameProcessForeground,
  getRawNative,
}
