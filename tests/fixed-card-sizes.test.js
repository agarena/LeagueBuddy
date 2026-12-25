'use strict'

const test = require('node:test')
const assert = require('node:assert/strict')
const fs = require('node:fs')
const path = require('node:path')

const ROOT = path.join(__dirname, '..')
const read = (rel) => fs.readFileSync(path.join(ROOT, rel), 'utf8')

test('卡片与物品格固定尺寸，容器按 auto-fill 列数自适应', () => {
  const room = read('src/styles/deck/room.css')
  assert.match(room, /\.lb-pcard\s*\{[^}]*width:\s*300px;\s*height:\s*600px/, '房间玩家卡固定 300×600')
  assert.match(room, /\.lb-seat-empty\s*\{[^}]*width:\s*300px;\s*height:\s*600px/, '房间空位卡固定 300×600')
  assert.match(room, /\.lb-wall\s*\{[^}]*display:\s*flex;[^}]*overflow-x:\s*auto/, '房间卡墙保持横向排列并横向滚动')

  const draft = read('src/styles/deck/draft.css')
  assert.match(draft, /\.d-pc\s*\{[^}]*width:\s*300px;\s*height:\s*66px/, '选人队员卡固定 300×66')
  assert.match(draft, /\.d-pool\s*\{[^}]*repeat\(auto-fill, 104px\)/, '英雄池按固定列宽排布')
  assert.match(draft, /\.d-champ\s*\{[^}]*width:\s*104px;\s*height:\s*132px/, '英雄池格固定 104×132')
  assert.match(draft, /\.d-trow-cards\s*\{[^}]*repeat\(auto-fill, 240px\)/, '选人战绩卡按 240px 列宽自适应换行')
  assert.match(draft, /\.d-tcard\s*\{[^}]*width:\s*280px;\s*height:\s*440px/, '选人战绩卡固定 280×440')

  const ingame = read('src/styles/deck/ingame.css')
  assert.match(ingame, /\.ig-team-cards\s*\{[^}]*repeat\(auto-fill, 240px\)/, '对局中卡片按 240px 列宽自适应换行')
  const akariCard = read('src/styles/deck/akari-player-card.css')
  assert.match(akariCard, /\.akpc-card\s*\{[^}]*width:\s*240px;\s*height:\s*440px/, '阿卡丽原版风格玩家卡固定 240×440')

  const skins = read('src/styles/deck/skins.css')
  assert.match(skins, /\.skin-grid\s*\{[^}]*repeat\(auto-fill, 280px\)/, '皮肤网格按固定列宽排布')
  assert.match(skins, /width:\s*280px;\s*height:\s*373px/, '皮肤卡固定 280×373')

  const loot = read('src/styles/deck/loot.css')
  assert.match(loot, /\.loot-grid\s*\{[^}]*repeat\(auto-fill, 240px\)/, '战利品网格按固定列宽排布')
  assert.match(loot, /\.loot-card\s*\{[^}]*width:\s*240px;\s*height:\s*160px/, '战利品卡固定 240×160')

  const pages = read('src/styles/deck/pages.css')
  assert.match(pages, /\.act-grid\s*\{[^}]*repeat\(auto-fill, 360px\)/, '活动网格按固定列宽排布')
  assert.match(pages, /\.act-card\s*\{[^}]*width:\s*360px;\s*height:\s*320px/, '活动卡固定 360×320')
})
