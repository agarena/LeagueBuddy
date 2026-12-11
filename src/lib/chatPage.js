export const EMPTY_PRESET = Object.freeze({ id: '', text: '', enabled: true })
export const MAX_TEXT_LENGTH = 200

const CONTROL_CHARS = /[\u0000-\u001f\u007f-\u009f]/u

export function codePointLength(text) {
  return [...text].length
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
      ? { ...item, text: editor.draft.text, enabled: editor.draft.enabled }
      : item)
    : [...presets, { ...editor.draft }]
  const saved = await persist(
    next,
    editor.editingId ? '预设已更新' : '预设已添加'
  )
  return saved ? { draft: EMPTY_PRESET, editingId: null } : editor
}
