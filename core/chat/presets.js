'use strict'
const fs = require('node:fs')
const path = require('node:path')
const crypto = require('node:crypto')

const MAX_PRESETS = 10
const MAX_TEXT_LENGTH = 200

const { parseHotkeyCombo } = require('./hotkeys')

const CONTROL_CHARS = /[\u0000-\u001f\u007f-\u009f]/u

function invalid(message) {
  return Object.assign(new Error(message), { code: 'INVALID_PRESET' })
}

function validatePreset(item) {
  if (!item || typeof item !== 'object') throw invalid('预设必须是对象')
  if (typeof item.id !== 'string' || !item.id.trim()) throw invalid('预设 id 不能为空')
  if (typeof item.text !== 'string') throw invalid('预设内容必须是文本')
  if (!item.text.trim()) throw invalid('预设内容不能为空行')
  if (CONTROL_CHARS.test(item.text)) throw invalid('预设内容不能包含控制字符或换行')
  if ([...item.text].length > MAX_TEXT_LENGTH) throw invalid(`预设内容不能超过 ${MAX_TEXT_LENGTH} 个字符`)
  if (item.enabled !== undefined && typeof item.enabled !== 'boolean') throw invalid('预设启用状态必须是布尔值')
  let hotkey = ''
  if (item.hotkey != null && String(item.hotkey).trim()) {
    const parsed = parseHotkeyCombo(item.hotkey)
    if (!parsed) throw invalid(`快捷键「${String(item.hotkey).trim()}」格式不支持，请填类似 Ctrl+F1、Alt+1 或 F8`)
    hotkey = parsed.normalized
  }
  return { id: item.id, text: item.text, enabled: item.enabled !== false, hotkey }
}

function validatePresets(items) {
  if (!Array.isArray(items)) throw invalid('预设列表必须是数组')
  if (items.length > MAX_PRESETS) throw invalid(`最多只能保存 ${MAX_PRESETS} 条预设`)
  const ids = new Set()
  const hotkeys = new Set()
  return items.map((item) => {
    const preset = validatePreset(item)
    if (ids.has(preset.id)) throw invalid(`预设 id 重复：${preset.id}`)
    ids.add(preset.id)
    if (preset.hotkey) {
      if (hotkeys.has(preset.hotkey)) throw invalid(`快捷键 ${preset.hotkey} 已被其他预设占用`)
      hotkeys.add(preset.hotkey)
    }
    return preset
  })
}

function loadPresets(file = defaultFile()) {
  let raw
  try {
    raw = fs.readFileSync(file, 'utf8')
  } catch (error) {
    if (error.code === 'ENOENT') return []
    throw error
  }
  const parsed = JSON.parse(raw)
  return validatePresets(Array.isArray(parsed) ? parsed : parsed.presets)
}

function savePresets(file, items) {
  const presets = validatePresets(items)
  fs.mkdirSync(path.dirname(file), { recursive: true })
  const temp = `${file}.${process.pid}.tmp`
  try {
    fs.writeFileSync(temp, JSON.stringify({ version: 1, presets }, null, 2) + '\n', 'utf8')
    fs.renameSync(temp, file)
  } finally {
    try { fs.unlinkSync(temp) } catch { /* already renamed */ }
  }
  return presets
}

function defaultFile() {
  const base = process.env.LOL_CHAT_DATA_DIR || path.join(process.env.APPDATA || osTmp(), 'LeagueBuddy')
  return path.join(base, 'chat-presets.json')
}

function osTmp() {
  return require('node:os').tmpdir()
}

function createPreset(file, item) {
  const all = loadPresets(file)
  const preset = validatePreset({ ...item, id: (item && item.id) || crypto.randomUUID() })
  if (all.length >= MAX_PRESETS) throw invalid(`最多只能保存 ${MAX_PRESETS} 条预设`)
  all.push(preset)
  savePresets(file, all)
  return preset
}

function updatePreset(file, id, patch) {
  const all = loadPresets(file)
  const index = all.findIndex((item) => item.id === id)
  if (index < 0) throw Object.assign(new Error('预设不存在'), { code: 'NOT_FOUND' })
  all[index] = validatePreset({ ...all[index], ...patch, id })
  savePresets(file, all)
  return all[index]
}

function removePreset(file, id) {
  const all = loadPresets(file)
  const next = all.filter((item) => item.id !== id)
  if (next.length === all.length) throw Object.assign(new Error('预设不存在'), { code: 'NOT_FOUND' })
  return savePresets(file, next)
}

function movePreset(file, id, delta) {
  const all = loadPresets(file)
  const from = all.findIndex((item) => item.id === id)
  if (from < 0) throw Object.assign(new Error('预设不存在'), { code: 'NOT_FOUND' })
  const to = from + Number(delta)
  if (!Number.isInteger(to) || to < 0 || to >= all.length) return all
  const [item] = all.splice(from, 1)
  all.splice(to, 0, item)
  return savePresets(file, all)
}

function setPresetEnabled(file, id, enabled) {
  return updatePreset(file, id, { enabled: !!enabled })
}

module.exports = {
  MAX_PRESETS, MAX_TEXT_LENGTH, validatePreset, validatePresets,
  loadPresets, savePresets, createPreset, updatePreset, removePreset,
  movePreset, setPresetEnabled,
}
