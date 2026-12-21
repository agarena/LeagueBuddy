'use strict'

const test = require('node:test')
const assert = require('node:assert/strict')
const fs = require('node:fs')
const Module = require('node:module')
const path = require('node:path')
const { transformSync } = require('esbuild')

function loadChatPageHelpers() {
  const filename = path.join(__dirname, '..', 'src', 'lib', 'chatPage.js')
  const source = fs.readFileSync(filename, 'utf8')
  const { code } = transformSync(source, {
    loader: 'js',
    format: 'cjs',
    target: 'node18',
  })
  const loaded = new Module(filename, module)
  loaded.filename = filename
  loaded.paths = Module._nodeModulePaths(path.dirname(filename))
  loaded._compile(code, filename)
  return loaded.exports
}

test('requestPresetSave returns an explicit failure for an unsuccessful response', async () => {
  const { requestPresetSave } = loadChatPageHelpers()

  const result = await requestPresetSave(
    async () => ({ ok: false, error: '磁盘已满' }),
    [{ id: 'a', text: 'hello', enabled: true }]
  )

  assert.deepEqual(result, { ok: false, error: '磁盘已满' })
})

test('requestPresetSave returns an explicit failure when the save rejects', async () => {
  const { requestPresetSave } = loadChatPageHelpers()

  const result = await requestPresetSave(
    async () => { throw new Error('无法写入') },
    []
  )

  assert.deepEqual(result, { ok: false, error: '无法写入' })
})

test('requestPresetSave returns saved data on success', async () => {
  const { requestPresetSave } = loadChatPageHelpers()
  const saved = [{ id: 'a', text: 'hello', enabled: true }]

  const result = await requestPresetSave(async () => ({ ok: true, data: saved }), saved)

  assert.deepEqual(result, { ok: true, data: saved })
})

test('savePresetEditor preserves the draft and editingId when persistence fails', async () => {
  const { savePresetEditor } = loadChatPageHelpers()
  const editor = {
    draft: { id: 'a', text: '编辑后的内容', enabled: false },
    editingId: 'a',
  }
  const presets = [{ id: 'a', text: '原内容', enabled: true }]

  const result = await savePresetEditor(editor, presets, async () => false)

  assert.equal(result, editor)
  assert.deepEqual(result.draft, { id: 'a', text: '编辑后的内容', enabled: false })
  assert.equal(result.editingId, 'a')
})

test('savePresetEditor clears the draft and editingId after persistence succeeds', async () => {
  const { savePresetEditor } = loadChatPageHelpers()
  const editor = {
    draft: { id: 'a', text: '编辑后的内容', enabled: false },
    editingId: 'a',
  }
  const presets = [{ id: 'a', text: '原内容', enabled: true }]

  const result = await savePresetEditor(editor, presets, async () => true)

  assert.deepEqual(result, {
    draft: { id: '', text: '', enabled: true, hotkey: '' },
    editingId: null,
  })
})

test('hotkey capture converts keyboard events into normalized combos', () => {
  const { hotkeyFromKeyboardEvent, isValidHotkeyDraft } = loadChatPageHelpers()
  assert.equal(hotkeyFromKeyboardEvent({ key: 'F1', code: 'F1', ctrlKey: true }), 'Ctrl+F1')
  assert.equal(hotkeyFromKeyboardEvent({ key: '!', code: 'Digit1', ctrlKey: true, shiftKey: true }), 'Ctrl+Shift+1')
  assert.equal(hotkeyFromKeyboardEvent({ key: 'a', code: 'KeyA', altKey: true }), 'Alt+A')
  assert.equal(hotkeyFromKeyboardEvent({ key: 'Control', code: 'ControlLeft', ctrlKey: true }), null)
  assert.equal(hotkeyFromKeyboardEvent({ key: 'Escape', code: 'Escape' }), '')
  assert.equal(isValidHotkeyDraft(''), true)
  assert.equal(isValidHotkeyDraft('Ctrl+F1'), true)
  assert.equal(isValidHotkeyDraft('Ctrl+Nope'), false)
})

test('canSavePreset counts astral characters as one Unicode code point', () => {
  const { canSavePreset } = loadChatPageHelpers()
  const options = { presetCount: 0, editingId: null, saving: false, sending: false }

  assert.equal(canSavePreset({ text: '😀'.repeat(200), enabled: true }, options), true)
  assert.equal(canSavePreset({ text: '😀'.repeat(201), enabled: true }, options), false)
})
