'use strict'

const test = require('node:test')
const assert = require('node:assert/strict')
const Module = require('node:module')

class FakeWindow {
  constructor(options) {
    this.bounds = { x: options.x, y: options.y, width: options.width, height: options.height }
    this.visible = false
    this.destroyed = false
    this.webContents = { on() {}, send() {} }
  }
  on() {}
  setMenuBarVisibility() {}
  setAlwaysOnTop() {}
  loadURL() {}
  showInactive() { this.visible = true }
  hide() { this.visible = false }
  isVisible() { return this.visible }
  isDestroyed() { return this.destroyed }
  getBounds() { return { ...this.bounds } }
  setBounds(next) { this.bounds = { ...this.bounds, ...next } }
  getPosition() { return [this.bounds.x, this.bounds.y] }
  destroy() { this.destroyed = true }
}

test('悬浮窗尺寸：小胶囊贴合内容，展开时面板宽度固定并保持折叠时记住的大小', () => {
  const originalLoad = Module._load
  const displays = [{ workArea: { x: 0, y: 0, width: 1920, height: 1080 } }]
  Module._load = function (request, parent, isMain) {
    if (request === 'electron') {
      return {
        screen: {
          getPrimaryDisplay: () => displays[0],
          getDisplayMatching: () => displays[0],
        },
        BrowserWindow: FakeWindow,
      }
    }
    return originalLoad.call(this, request, parent, isMain)
  }
  try {
    const { createFloatWindow } = require('../electron/float-window')
    const floatWindow = createFloatWindow({ getPrefs: () => ({}), preloadPath: 'preload.js' })
    floatWindow.show({ phase: 'ChampSelect' })
    const win = floatWindow.getWindow()
    assert.ok(win)
    assert.equal(win.getBounds().width, 240, '默认初始宽度')
    assert.equal(win.getBounds().height, 40)

    floatWindow.resizeHeight({ width: 176, height: 40 })
    assert.equal(win.getBounds().width, 176, '收起时宽度贴合胶囊内容')
    assert.equal(win.getBounds().height, 40)

    floatWindow.setExpanded(true)
    assert.equal(win.getBounds().width, 640, '展开后面板宽度固定为 640')
    assert.equal(win.getBounds().height, 680)

    floatWindow.resizeHeight({ width: 999, height: 430 })
    assert.equal(win.getBounds().width, 640, '展开时不会被内容宽度撑开')
    assert.equal(win.getBounds().height, 430, '展开时高度按内容贴合')

    floatWindow.resizeHeight(320)
    assert.equal(win.getBounds().height, 320, '兼容旧的只传高度调用')

    floatWindow.setExpanded(false)
    assert.equal(win.getBounds().width, 176, '收起时恢复到之前记住的胶囊宽度')
    assert.equal(win.getBounds().height, 40)
    floatWindow.destroy()
  } finally {
    Module._load = originalLoad
  }
})
