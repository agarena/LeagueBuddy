'use strict'

const test = require('node:test')
const assert = require('node:assert/strict')

const {
  runWithInputGate,
  sendLinesWithInputGate,
  createClipboardAdapter,
  createNativeInputGate
} = require('../electron/send-gate')

const ENTER = 13
const CTRL = 17
const V = 86
const ESCAPE = 27

function createHarness(overrides = {}) {
  const pressed = new Set(overrides.pressed || [])
  const calls = []
  const states = []
  let now = 0
  let foreground = overrides.foreground !== false

  const deps = {
    isGameForeground: async () => foreground,
    getKeyStates: async () =>
      [...pressed].map((vkCode) => ({ vkCode, pressed: true, scanCode: 0 })),
    sendKey: async (key, press) => {
      calls.push({ at: now, kind: 'key', key, press })
    },
    pasteText: async (text) => {
      calls.push({ at: now, kind: 'paste', text })
    },
    sleep: async (ms) => {
      now += ms
    },
    pollInterval: 10,
    keyPressDelay: 20,
    onState: (state) => states.push(state),
    ...overrides
  }

  return {
    deps,
    calls,
    states,
    pressed,
    setForeground(value) {
      foreground = value
    },
    now: () => now
  }
}

function keyCalls(calls, key) {
  return calls.filter((call) => call.kind === 'key' && call.key === key)
}

test('waits for QWER, skill and mouse buttons to be released before opening chat', async (t) => {
  for (const key of [81, 87, 69, 82, 68, 70, 49, 50, 51, 52, 53, 54, 1, 2, 4, 5, 6]) {
    await t.test(`VK ${key}`, async () => {
      const h = createHarness({ pressed: [key] })
      h.deps.sleep = async (ms) => {

        h.releaseAfter = (h.releaseAfter || 0) + ms
        if (h.releaseAfter >= 30) h.pressed.delete(key)
      }

      const result = await runWithInputGate({ text: 'hello' }, h.deps)

      assert.equal(result.ok, true)
      assert.equal(result.state, 'done')
      assert.ok(h.states.includes('waitingRelease'))
      assert.ok(h.states.includes('armed'))
      assert.ok(h.calls.length > 0)
      assert.equal(h.calls.filter((call) => call.kind === 'paste').length, 1)
    })
  }
})

test('a conflict after arming cancels, releases Enter, sends Escape and never pastes', async (t) => {
  for (const [conflictKey, label] of [[87, 'W'], [6, 'X2 mouse']]) {
    await t.test(label, async () => {
      const h = createHarness()
      const originalSendKey = h.deps.sendKey
      h.deps.sendKey = async (key, press) => {
        await originalSendKey(key, press)
        if (key === ENTER && press) h.pressed.add(conflictKey)
      }

      const result = await runWithInputGate({ text: 'hello' }, h.deps)

      assert.equal(result.ok, false)
      assert.equal(result.state, 'cancelled')
      assert.equal(result.reason, 'conflict')
      assert.deepEqual(result.keys, [conflictKey])
      assert.equal(h.calls.filter((call) => call.kind === 'paste').length, 0)
      assert.deepEqual(
        keyCalls(h.calls, ENTER).map((call) => call.press),
        [true, false]
      )
      assert.deepEqual(
        keyCalls(h.calls, ESCAPE).map((call) => call.press),
        [true, false]
      )
      assert.equal(h.calls.at(-1).kind, 'key')
      assert.equal(h.calls.at(-1).key, ESCAPE)
      assert.equal(h.calls.at(-1).press, false)
    })
  }
})

test('loss of foreground cancels before any input is sent', async () => {
  const h = createHarness({ foreground: false })

  const result = await runWithInputGate({ text: 'hello' }, h.deps)

  assert.equal(result.ok, false)
  assert.equal(result.reason, 'focus')
  assert.equal(h.calls.length, 0)
})

test('loss of foreground after pasting cancels without pressing Enter to send', async () => {
  const h = createHarness()
  h.deps.pasteText = async (text) => {
    h.calls.push({ at: h.now(), kind: 'paste', text })
    h.setForeground(false)
  }

  const result = await runWithInputGate({ text: 'hello' }, h.deps)

  assert.equal(result.ok, false)
  assert.equal(result.reason, 'focus')
  assert.equal(keyCalls(h.calls, ENTER).length, 2)
  assert.equal(keyCalls(h.calls, ESCAPE).length, 0)
})

test('abort before starting cancels without input', async () => {
  const h = createHarness()
  const controller = new AbortController()
  controller.abort()

  const result = await runWithInputGate(
    { text: 'hello' },
    { ...h.deps, signal: controller.signal }
  )

  assert.equal(result.ok, false)
  assert.equal(result.reason, 'abort')
  assert.equal(h.calls.length, 0)
})

test('abort wakes a gate that is waiting for physical key release', async () => {
  const h = createHarness({ pressed: [81] })
  const controller = new AbortController()
  let waiting
  const enteredWait = new Promise((resolve) => {
    waiting = resolve
  })
  h.deps.sleep = (_ms, signal) =>
    new Promise((resolve) => {
      signal.addEventListener('abort', () => resolve(), { once: true })
      waiting()
    })

  const pending = runWithInputGate(
    { text: 'hello' },
    { ...h.deps, signal: controller.signal }
  )
  await enteredWait
  controller.abort()
  const result = await pending

  assert.equal(result.ok, false)
  assert.equal(result.reason, 'abort')
  assert.equal(h.calls.length, 0)
})

test('paste failure is not retried and stops the send', async () => {
  const h = createHarness()
  let pasteAttempts = 0
  h.deps.pasteText = async () => {
    pasteAttempts += 1
    h.calls.push({ at: h.now(), kind: 'paste', text: 'hello' })
    throw new Error('paste failed')
  }

  const result = await runWithInputGate({ text: 'hello' }, h.deps)

  assert.equal(result.ok, false)
  assert.equal(result.reason, 'error')
  assert.match(result.error, /paste failed/)
  assert.equal(pasteAttempts, 1)
  assert.equal(keyCalls(h.calls, ENTER).length, 2)
  assert.equal(keyCalls(h.calls, ESCAPE).length, 2)
})

test('missing clipboard without explicit pasteText fails closed before opening chat', async (t) => {
  for (const source of ['options', 'task']) {
    await t.test(source, async () => {
      const h = createHarness()
      const { pasteText, ...deps } = h.deps
      const task = { text: 'hello' }
      if (source === 'task') task.pasteText = undefined

      const result = await runWithInputGate(task, deps)

      assert.equal(result.ok, false)
      assert.equal(result.state, 'cancelled')
      assert.equal(result.reason, 'clipboard')
      assert.equal(result.code, 'CLIPBOARD_REQUIRED')
      assert.equal(result.sent, false)
      assert.equal(h.calls.length, 0)
    })
  }
})

test('task clipboard also supplies the default Ctrl+V paste path', async () => {
  const h = createHarness()
  const { pasteText, ...deps } = h.deps
  let text = 'original'
  const clipboard = {
    availableFormats: () => ['text/plain'],
    readText: () => text,
    writeText: (value) => {
      text = value
    }
  }

  const result = await runWithInputGate(
    { text: 'hello', clipboard: createClipboardAdapter(clipboard) },
    deps
  )

  assert.equal(result.ok, true)
  assert.equal(text, 'original')
  assert.deepEqual(
    keyCalls(h.calls, V).map((call) => call.press),
    [true, false]
  )
})

test('explicit pasteText remains supported without a clipboard adapter', async () => {
  const h = createHarness()
  const { pasteText, ...deps } = h.deps

  const result = await runWithInputGate({ text: 'hello' }, {
    ...deps,
    pasteText: async (text) => h.calls.push({ kind: 'paste', text })
  })

  assert.equal(result.ok, true)
  assert.deepEqual(
    h.calls.filter((call) => call.kind === 'paste').map((call) => call.text),
    ['hello']
  )
  assert.equal(keyCalls(h.calls, ENTER).filter((call) => call.press).length, 2)
  assert.equal(keyCalls(h.calls, ENTER).filter((call) => !call.press).length, 2)
})

test('clipboard restore preserves content copied by the user during sending', async () => {
  let text = 'original'
  let html = '<b>original</b>'
  const writes = []
  const clipboard = {
    availableFormats: () => ['text/plain', 'text/html'],
    readText: () => text,
    readHTML: () => html,
    writeText: (value) => {
      writes.push(['text', value])
      text = value
      html = ''
    },
    write: (value) => {
      writes.push(['rich', value])
      text = value.text
      html = value.html
    }
  }
  const h = createHarness()
  h.deps.pasteText = async () => {

    text = 'new user copy'
    html = '<i>new user copy</i>'
  }

  const result = await runWithInputGate(
    { text: 'party message', clipboard: createClipboardAdapter(clipboard) },
    h.deps
  )

  assert.equal(result.ok, true)
  assert.equal(result.clipboardRestore, 'skipped')
  assert.deepEqual(writes, [['text', 'party message']])
  assert.equal(text, 'new user copy')
  assert.equal(html, '<i>new user copy</i>')
})

test('clipboard adapter restore reports skipped when the tool write was replaced', async () => {
  let text = 'original'
  const clipboard = {
    availableFormats: () => ['text/plain'],
    readText: () => text,
    writeText: (value) => {
      text = value
    }
  }
  const adapter = createClipboardAdapter(clipboard)
  const snapshot = await adapter.save()
  await adapter.write('tool text')
  text = 'user replacement'

  const restore = await adapter.restore(snapshot)

  assert.equal(restore.status, 'skipped')
  assert.equal(text, 'user replacement')
})

test('text clipboard is saved, replaced for one paste, and restored', async () => {
  let text = 'user clipboard'
  let html = '<b>user clipboard</b>'
  const writes = []
  const clipboard = {
    availableFormats: () => ['text/plain', 'text/html'],
    readText: () => text,
    readHTML: () => html,
    writeText: (value) => {
      writes.push(['text', value])
      text = value
      html = ''
    },
    write: (value) => {
      writes.push(['rich', value])
      text = value.text
      html = value.html
    }
  }
  const h = createHarness()

  const result = await runWithInputGate(
    { text: 'party message', clipboard: createClipboardAdapter(clipboard) },
    h.deps
  )

  assert.equal(result.ok, true)
  assert.deepEqual(writes, [
    ['text', 'party message'],
    ['rich', { text: 'user clipboard', html: '<b>user clipboard</b>' }]
  ])
  assert.equal(text, 'user clipboard')
  assert.equal(html, '<b>user clipboard</b>')
  assert.equal(h.calls.filter((call) => call.kind === 'paste').length, 1)
})

test('a non-text clipboard format cancels before chat input or clipboard writes', async () => {
  for (const format of ['image/png', 'Files', 'text/uri-list']) {
    let writes = 0
    const clipboard = {
      availableFormats: () => ['text/plain', format],
      readText: () => 'do not touch',
      readHTML: () => '',
      writeText: () => {
        writes += 1
      },
      write: () => {
        writes += 1
      }
    }
    const h = createHarness()

    const result = await runWithInputGate(
      { text: 'party message', clipboard: createClipboardAdapter(clipboard) },
      h.deps
    )

    assert.equal(result.ok, false, format)
    assert.equal(result.reason, 'clipboard', format)
    assert.equal(result.code, 'CLIPBOARD_NOT_TEXT', format)
    assert.equal(writes, 0, format)
    assert.equal(h.calls.length, 0, format)
  }
})

test('clipboard is restored when a conflict happens after pasting', async (t) => {
  for (const [key, label] of [[69, 'E'], [6, 'X2 mouse']]) {
    await t.test(label, async () => {
      let text = 'original'
      const clipboard = {
        availableFormats: () => ['text/plain'],
        readText: () => text,
        writeText: (value) => {
          text = value
        }
      }
      const h = createHarness()
      h.deps.pasteText = async () => {
        h.pressed.add(key)
      }

      const result = await runWithInputGate(
        { text: 'party message', clipboard: createClipboardAdapter(clipboard) },
        h.deps
      )

      assert.equal(result.ok, false)
      assert.equal(result.reason, 'conflict')
      assert.equal(result.clipboardRestore, 'restored')
      assert.equal(text, 'original')
      assert.equal(keyCalls(h.calls, ESCAPE).length, 2)
    })
  }
})

test('multiple lines are pasted and sent in order with at least 600ms between sends', async () => {
  const h = createHarness()
  const sentAt = []
  const originalSendKey = h.deps.sendKey
  let enterPresses = 0
  h.deps.sendKey = async (key, press) => {
    await originalSendKey(key, press)
    if (key === ENTER && press) {
      enterPresses += 1
      if (enterPresses % 2 === 0) sentAt.push(h.now())
    }
  }

  const result = await sendLinesWithInputGate(['first', '', 'second', 'third'], h.deps)

  assert.equal(result.ok, true)
  assert.equal(result.sent, 3)
  assert.deepEqual(
    h.calls.filter((call) => call.kind === 'paste').map((call) => call.text),
    ['first', 'second', 'third']
  )
  assert.equal(sentAt.length, 3)
  assert.ok(sentAt[1] - sentAt[0] >= 600)
  assert.ok(sentAt[2] - sentAt[1] >= 600)
})

test('a failure on the second line stops the batch without retrying later lines', async () => {
  const h = createHarness()
  let pasteAttempts = 0
  h.deps.pasteText = async (text) => {
    pasteAttempts += 1
    h.calls.push({ at: h.now(), kind: 'paste', text })
    if (text === 'second') throw new Error('second line failed')
  }

  const result = await sendLinesWithInputGate(['first', 'second', 'third'], h.deps)

  assert.equal(result.ok, false)
  assert.equal(result.sent, 1)
  assert.deepEqual(
    h.calls.filter((call) => call.kind === 'paste').map((call) => call.text),
    ['first', 'second']
  )
  assert.equal(pasteAttempts, 2)
})

test('native adapter construction and start require clipboard', async () => {
  const nativeModule = {
    isLoaded: () => true,
    instance: {
      isInstalled: false
    }
  }

  assert.throws(
    () => createNativeInputGate({ nativeModule, getGamePid: async () => 4242 }),
    { name: 'TypeError', message: /clipboard/i }
  )
})

test('native adapter filters self-injection by keeping physical key states unchanged', async () => {
  const physicalKeys = []
  const nativeCalls = []
  let installed = false
  let loaded = false
  const nativeModule = {
    isLoaded: () => loaded,
    load: () => {
      loaded = true
    },
    instance: {
      get isInstalled() {
        return installed
      },
      install: () => {
        installed = true
      },
      uninstall: () => {
        installed = false
      },
      getKeyStates: () => physicalKeys,
      isProcessForeground: (pid) => pid === 4242,
      sendKey: async (key, press) => {
        nativeCalls.push([key, press])

      }
    }
  }
  const gate = createNativeInputGate({
    nativeModule,
    getGamePid: async () => 4242,
    clipboard: {
      availableFormats: () => ['text/plain'],
      readText: () => 'original',
      writeText: () => {}
    }
  })

  assert.equal(loaded, false)
  assert.equal(installed, false)
  await gate.start()
  const result = await gate.sendLinesWithInputGate(['hello'], {})
  gate.stop()

  assert.equal(result.ok, true)
  assert.equal(result.sent, 1)
  assert.equal(installed, false)
  assert.ok(nativeCalls.some(([key, press]) => key === ENTER && press))
  assert.ok(nativeCalls.some(([key, press]) => key === V && press))
  assert.equal(nativeCalls.filter(([key]) => key === ESCAPE).length, 0)
})
