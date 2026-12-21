import hotkeys from '../../core/chat/hotkeys.js'
const { normalizeHotkeyCombo, parseHotkeyCombo } = hotkeys

export const EMPTY_PRESET = Object.freeze({ id: '', text: '', enabled: true, hotkey: '' })
export const MAX_TEXT_LENGTH = 200

const CONTROL_CHARS = /[\u0000-\u001f\u007f-\u009f]/u

export function codePointLength(text) {
  return [...text].length
}

export function isValidHotkeyDraft(value) {
  const raw = String(value == null ? '' : value).trim()
  if (!raw) return true
  return !!parseHotkeyCombo(raw)
}

export function hotkeyFromKeyboardEvent(event) {
  if (!event) return null
  const key = String(event.key || '')
  if (['Control', 'Shift', 'Alt', 'Meta', 'OS'].includes(key)) return null
  if (key === 'Escape') return ''
  let main = ''
  const code = String(event.code || '')
  if (/^F([1-9]|1[0-2])$/.test(code)) main = code
  else if (/^Digit[0-9]$/.test(code)) main = code.slice(5)
  else if (/^Key[A-Z]$/.test(code)) main = code.slice(3)
  else if (/^F([1-9]|1[0-2])$/.test(key)) main = key
  else if (/^[0-9]$/.test(key)) main = key
  else if (/^[a-zA-Z]$/.test(key)) main = key.toUpperCase()
  if (!main) return null
  const mods = []
  if (event.ctrlKey) mods.push('Ctrl')
  if (event.shiftKey) mods.push('Shift')
  if (event.altKey) mods.push('Alt')
  if (event.metaKey) mods.push('Win')
  const parsed = parseHotkeyCombo([...mods, main].join('+'))
  return parsed ? normalizeHotkeyCombo(parsed.raw) : null
}

export function canSavePreset(
  draft,
  { presetCount, editingId, saving = false, sending = false }
) {
  return !saving
    && !sending
    && draft.text.trim().length > 0
    && codePointLength(draft.text) <= MAX_TEXT_LENGTH
    && !CONTROL_CHARS.test(draft.text)
    && isValidHotkeyDraft(draft.hotkey)
    && (!!editingId || presetCount < 10)
}

export async function requestPresetSave(save, next) {
  try {
    const response = await save(next)
    if (!response?.ok) return { ok: false, error: response?.error || '操作失败' }
    return { ok: true, data: response.data || [] }
  } catch (error) {
    return { ok: false, error: error?.message || '保存失败' }
  }
}

export async function savePresetEditor(editor, presets, persist) {
  const next = editor.editingId
    ? presets.map((item) => item.id === editor.editingId
      ? { ...item, text: editor.draft.text, enabled: editor.draft.enabled, hotkey: editor.draft.hotkey || '' }
      : item)
    : [...presets, { ...editor.draft, hotkey: editor.draft.hotkey || '' }]
  const saved = await persist(
    next,
    editor.editingId ? '预设已更新' : '预设已添加'
  )
  return saved ? { draft: EMPTY_PRESET, editingId: null } : editor
}

export function insertTemplateVariable(text, variable) {
  const token = `{${variable}}`
  return `${String(text || '')}${token}`
}
