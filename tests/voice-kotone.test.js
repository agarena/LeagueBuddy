'use strict'

const test = require('node:test')
const assert = require('node:assert/strict')
const fs = require('node:fs')
const os = require('node:os')
const path = require('node:path')
const { EventEmitter } = require('node:events')

const voiceSettings = require('../core/chat/voice-settings')
const { createVoiceHotkey } = require('../electron/voice-hotkey')

const ROOT = path.resolve(__dirname, '..')

test('voice settings normalize defaults and clamp record limit', () => {
  const cfg = voiceSettings.normalizeVoiceSettings({ mode: 'bogus', channel: 'all', recordsMode: 'capped', recordsMax: 0, filter: false })
  assert.equal(cfg.mode, 'hold')
  assert.equal(cfg.channel, 'all')
  assert.equal(cfg.recordsMax, 1)
  assert.equal(cfg.filter, false)
  assert.equal(cfg.processEnabled, true)
  assert.equal(voiceSettings.normalizeVoiceSettings(null).recordsMode, 'capped')
  assert.equal(voiceSettings.normalizeVoiceSettings({ mode: 'always' }).mode, 'always')
})

test('hotword parsing skips comments and duplicates', () => {
  const words = voiceSettings.parseHotwords('# 注释\n德莱文\n\n德莱文\n永恩  \n# x\n海克斯闪现\n')
  assert.deepEqual(words, ['德莱文', '永恩', '海克斯闪现'])
})

test('blocklist replaces longest first and supports default mask', () => {
  const rules = voiceSettings.parseBlocklist('# c\n傻逼,***\n妈的\n他妈的,***\n')
  assert.equal(rules[0].from, '他妈的')
  assert.equal(voiceSettings.applyBlocklist('他妈的傻逼', rules), '******')
  assert.equal(voiceSettings.applyBlocklist('正常报点：下路 miss', rules), '正常报点：下路 miss')
})

test('hotword file uses sherpa BPE tokens from the model vocabulary', () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'lol-voice-hotwords-'))
  try {
    const tokensFile = path.join(dir, 'tokens.txt')
    fs.writeFileSync(tokensFile, '▁德 1\n▁莱 2\n▁文 3\n▁永 4\n▁恩 5\n', 'utf8')
    const builtinFile = path.join(dir, 'builtin.txt')
    fs.writeFileSync(builtinFile, '# builtin\n德莱文\n', 'utf8')
    const outFile = path.join(dir, 'active.txt')
    const result = voiceSettings.writeHotwordsFile({
      builtinFile,
      customText: '永恩\n不存在字',
      tokensFile,
      outFile,
    })
    assert.equal(result.file, outFile)
    assert.equal(result.count, 2)
    const lines = fs.readFileSync(outFile, 'utf8').trim().split('\n')
    assert.deepEqual(lines, ['▁德 ▁莱 ▁文 :1.5', '▁永 ▁恩 :1.5'])
    const builtin = voiceSettings.parseHotwords(fs.readFileSync(path.join(ROOT, 'data', 'voice-hotwords.txt'), 'utf8'))
    assert.ok(builtin.includes('德莱文'))
    assert.ok(builtin.includes('闪现'))
    const blocklist = voiceSettings.loadBlocklist(path.join(ROOT, 'data', 'voice-blocklist.csv'))
    assert.ok(blocklist.length >= 10)
    assert.equal(voiceSettings.applyBlocklist('他妈的', blocklist), '***')
  } finally {
    fs.rmSync(dir, { recursive: true, force: true })
  }
})

test('voice records respect off mode, cap limit and last record update', () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'lol-voice-records-'))
  try {
    const file = path.join(dir, 'voice-records.jsonl')
    assert.equal(voiceSettings.appendRecord(file, { text: 'a' }, { recordsMode: 'off' }), null)
    assert.equal(fs.existsSync(file), false)
    for (let i = 0; i < 5; i += 1) voiceSettings.appendRecord(file, { raw: `r${i}`, text: `t${i}` }, { recordsMode: 'capped', recordsMax: 3 })
    let rows = voiceSettings.readRecords(file, { recordsMode: 'capped', recordsMax: 3 })
    assert.deepEqual(rows.map((r) => r.text), ['t2', 't3', 't4'])
    const updated = voiceSettings.updateLastRecord(file, { sent: true })
    assert.equal(updated.sent, true)
    rows = voiceSettings.readRecords(file, { recordsMode: 'all' })
    assert.equal(rows.length, 3)
    assert.equal(rows[2].sent, true)
    assert.deepEqual(voiceSettings.readRecords(file, { recordsMode: 'off' }), [])
  } finally {
    fs.rmSync(dir, { recursive: true, force: true })
  }
})

test('processTranscript applies filter only when enabled', () => {
  const blocklist = [{ from: '傻逼', to: '***' }]
  assert.deepEqual(voiceSettings.processTranscript('  你 傻逼 ', { settings: { filter: true }, blocklist }), { text: '你 ***', filtered: true })
  assert.deepEqual(voiceSettings.processTranscript('你 傻逼', { settings: { filter: false }, blocklist }), { text: '你 傻逼', filtered: false })
  assert.deepEqual(voiceSettings.processTranscript('正常', { settings: { processEnabled: false }, blocklist }), { text: '正常', filtered: false })
})

test('voice hotkey captures and swallows configured key with reference-counted native service', () => {
  const calls = []
  const listeners = []
  const input = {
    isInstalled: false,
    install() { calls.push('install'); this.isInstalled = true },
    uninstall() { calls.push('uninstall'); this.isInstalled = false },
    onKeyEvent(cb) { listeners.push(cb) },
    setSwallowedKey(vk, on) { calls.push(`swallow:${vk}:${on}`) },
  }
  const nativeInputService = {
    acquire() { calls.push('acquire'); return () => calls.push('release') },
    get instance() { return input },
  }
  const ptt = []
  const hotkey = createVoiceHotkey({
    nativeInputService,
    getSettings: () => ({ voiceInput: { hotkey: 'CapsLock' } }),
    onPtt: (action) => ptt.push(action),
  })
  assert.equal(hotkey.start(), true)
  assert.equal(hotkey.vk, 20)
  const dispatch = listeners[listeners.length - 1]
  dispatch('20,DOWN')
  dispatch('20,DOWN')
  dispatch('81,DOWN')
  dispatch('20,UP')
  dispatch('20,UP')
  assert.deepEqual(ptt, ['down', 'up'])
  hotkey.refresh()
  hotkey.stop()
  assert.equal(hotkey.running, false)
  assert.ok(calls.includes('swallow:20:true'))
  assert.ok(calls.includes('swallow:20:false'))
  assert.equal(calls[calls.length - 1], 'release')
})

test('voice hotkey switches key at runtime when settings change', () => {
  const calls = []
  const listeners = []
  let hotkeyName = 'CapsLock'
  const input = {
    isInstalled: false,
    install() { this.isInstalled = true },
    uninstall() { this.isInstalled = false },
    onKeyEvent(cb) { listeners.push(cb) },
    setSwallowedKey(vk, on) { calls.push(`${vk}:${on}`) },
  }
  const hotkey = createVoiceHotkey({
    nativeInputService: { acquire: () => () => {}, get instance() { return input } },
    getSettings: () => ({ voiceInput: { hotkey: hotkeyName } }),
  })
  hotkey.start()
  hotkeyName = 'F8'
  hotkey.refresh()
  assert.equal(hotkey.vk, 119)
  assert.deepEqual(calls, ['20:true', '20:false', '119:true'])
  hotkey.stop()
})

test('voice service filters transcript with blocklist and writes capped records', async () => {
  const { createVoiceService } = require('../electron/voice-service')
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'lol-voice-service-settings-'))
  try {
    const dataDir = path.join(dir, 'data')
    fs.mkdirSync(dataDir, { recursive: true })
    const service = createVoiceService({
      modelDir: path.join(ROOT, 'resources', 'models', 'asr-zh'),
      dataDir,
      configFile: path.join(dir, 'voice-config.json'),
      getSettings: () => ({ voiceInput: { filter: true, recordsMode: 'capped', recordsMax: 50, hotwords: '' } }),
      spawnWorker: () => {
        const worker = new EventEmitter()
        worker.postMessage = (message) => {
          if (message.type === 'init') {
            worker.sessionId = message.sessionId
            queueMicrotask(() => worker.emit('message', { type: 'ready', sessionId: message.sessionId }))
          } else if (message.type === 'end') {
            queueMicrotask(() => {
              worker.emit('message', { type: 'transcript', text: '傻逼打野来抓', sessionId: worker.sessionId })
              worker.emit('message', { type: 'end', sessionId: worker.sessionId })
            })
          }
        }
        queueMicrotask(() => worker.emit('message', { type: 'booted' }))
        return worker
      },
    })
    await service.start()
    await service.startRecording()
    await service.endRecording()
    await new Promise((resolve) => setTimeout(resolve, 10))
    assert.equal(service.getStatus().transcript, '***打野来抓')
    const records = service.getRecords()
    assert.equal(records.length, 1)
    assert.equal(records[0].text, '***打野来抓')
    assert.equal(records[0].filtered, true)
    const activeHotwords = fs.readFileSync(path.join(dataDir, 'voice-hotwords-active.txt'), 'utf8')
    assert.match(activeHotwords, /▁德 ▁莱 ▁文/)
    await service.stop()
  } finally {
    fs.rmSync(dir, { recursive: true, force: true })
  }
})
