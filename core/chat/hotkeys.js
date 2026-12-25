'use strict'

const MODIFIER_CODES = Object.freeze({ ctrl: 17, control: 17, shift: 16, alt: 18, win: 91, meta: 91 })
const MODIFIER_ORDER = Object.freeze([17, 16, 18, 91])
const MODIFIER_NAMES = Object.freeze({ 17: 'Ctrl', 16: 'Shift', 18: 'Alt', 91: 'Win' })
const MODIFIER_VKS = new Set([16, 17, 18, 91, 92, 160, 161, 162, 163, 164, 165])

// 原生钩子可能透传左右修饰键的扩展 VK（如左 Shift 160、左 Ctrl 162、左 Alt 164），统一归一为 16/17/18/91
const VK_ALIAS = Object.freeze({ 160: 16, 161: 16, 162: 17, 163: 17, 164: 18, 165: 18, 92: 91 })

function normalizeVk(vk) {
  const n = Number(vk)
  if (!Number.isInteger(n)) return NaN
  return Object.prototype.hasOwnProperty.call(VK_ALIAS, n) ? VK_ALIAS[n] : n
}

const KEY_CODES = (() => {
  const map = {}
  for (let i = 1; i <= 12; i += 1) map[`f${i}`] = 111 + i
  for (let i = 0; i <= 9; i += 1) map[String(i)] = 48 + i
  for (let i = 0; i < 26; i += 1) map[String.fromCharCode(97 + i)] = 65 + i
  map.space = 32
  map.up = 38
  map.down = 40
  map.left = 37
  map.right = 39
  return map
})()

function keyDisplayName(vk) {
  if (vk >= 112 && vk <= 123) return `F${vk - 111}`
  if (vk >= 48 && vk <= 57) return String(vk - 48)
  if (vk >= 65 && vk <= 90) return String.fromCharCode(vk)
  if (vk === 32) return 'Space'
  if (vk === 38) return 'Up'
  if (vk === 40) return 'Down'
  if (vk === 37) return 'Left'
  if (vk === 39) return 'Right'
  return `VK${vk}`
}

function parseHotkeyCombo(input) {
  const raw = String(input == null ? '' : input).trim()
  if (!raw) return null
  const parts = raw.split('+').map((part) => part.trim()).filter(Boolean)
  if (!parts.length) return null
  const mainName = parts[parts.length - 1].toLowerCase()
  if (Object.prototype.hasOwnProperty.call(MODIFIER_CODES, mainName)) return null
  const main = KEY_CODES[mainName]
  if (!main) return null
  const mods = []
  for (const part of parts.slice(0, -1)) {
    const code = MODIFIER_CODES[part.toLowerCase()]
    if (!code) return null
    if (!mods.includes(code)) mods.push(code)
  }
  mods.sort((a, b) => MODIFIER_ORDER.indexOf(a) - MODIFIER_ORDER.indexOf(b))
  const normalized = [...mods.map((code) => MODIFIER_NAMES[code]), keyDisplayName(main)].join('+')
  return { raw, normalized, mods, main }
}

function normalizeHotkeyCombo(input) {
  const parsed = parseHotkeyCombo(input)
  return parsed ? parsed.normalized : ''
}

function isModifierVk(vk) {
  return MODIFIER_VKS.has(Number(vk)) || MODIFIER_VKS.has(normalizeVk(vk))
}

function currentModifiers(held) {
  const codes = new Set()
  for (const value of held) codes.add(normalizeVk(value))
  const mods = []
  if (codes.has(16)) mods.push(16)
  if (codes.has(17)) mods.push(17)
  if (codes.has(18)) mods.push(18)
  if (codes.has(91)) mods.push(91)
  return mods.sort((a, b) => MODIFIER_ORDER.indexOf(a) - MODIFIER_ORDER.indexOf(b))
}

function sameModifiers(a, b) {
  if (a.length !== b.length) return false
  for (const code of a) if (!b.includes(code)) return false
  return true
}

function createHotkeyMatcher(getBindings = () => []) {
  const held = new Set()

  function matches(vk) {
    const mods = currentModifiers(held)
    const bindings = getBindings() || []
    for (const binding of bindings) {
      const parsed = binding && binding.parsed ? binding.parsed : parseHotkeyCombo(binding && binding.hotkey)
      if (!parsed || parsed.main !== vk) continue
      if (sameModifiers(parsed.mods, mods)) return binding
    }
    return null
  }

  function handle(vkInput, down) {
    const vk = normalizeVk(vkInput)
    if (!Number.isInteger(vk) || vk <= 0 || vk > 255) return null
    if (down) {
      if (held.has(vk)) return null
      held.add(vk)
      if (isModifierVk(vk)) return null
      return matches(vk)
    }
    held.delete(vk)
    return null
  }

  function reset() {
    held.clear()
  }

  function isDown(vk) {
    return held.has(normalizeVk(vk))
  }

  function modifiers() {
    return currentModifiers(held)
  }

  return { handle, reset, isDown, modifiers, heldCount: () => held.size }
}

module.exports = {
  MODIFIER_CODES,
  MODIFIER_VKS,
  KEY_CODES,
  normalizeVk,
  parseHotkeyCombo,
  normalizeHotkeyCombo,
  keyDisplayName,
  isModifierVk,
  currentModifiers,
  sameModifiers,
  createHotkeyMatcher,
}
