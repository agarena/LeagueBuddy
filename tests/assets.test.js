'use strict'

// assets：champion-summary 的经典/Jade 变体过滤与同名去重

const test = require('node:test')
const assert = require('node:assert')

const assetsMod = require('../core/matches/assets')

test('assets：过滤经典/Jade 变体与同名英雄，保留正常英雄最新皮肤', async () => {
  assetsMod.clearGameAssets()
  const request = async (_conn, apiPath) => {
    if (apiPath === '/lol-game-data/assets/v1/champion-summary.json') {
      return {
        status: 200,
        json: [
          { id: 105, name: '法外狂徒', alias: 'Graves' },
          { id: 60105, name: '法外狂徒', alias: 'Jade_Graves' },
          { id: 103, name: '九尾妖狐', alias: 'Jade_Ahri' },
          { id: 164, name: '青钢影', alias: 'Camille' },
          { id: 900, name: '青钢影', alias: 'CamilleAlt' },
          { id: -1, name: '无', alias: '' }
        ]
      }
    }
    if (apiPath === '/lol-game-data/assets/v1/skins.json') {
      return {
        status: 200,
        json: {
          '105000': { id: 105000, name: '格雷福斯 默认', isBase: true },
          '105031': { id: 105031, name: '法外狂徒 新皮肤', isBase: false, uncenteredSplashPath: '/lol-game-data/assets/ASSETS/Characters/Graves/Skins/Skin31/Images/Graves_Splash.jpg' },
          '60105001': { id: 60105001, name: '经典格雷福斯', isBase: false, uncenteredSplashPath: '/lol-game-data/assets/ASSETS/Characters/Graves/Skins/Jade/Images/Jade_Splash.jpg' },
          '164044': { id: 164044, name: '踏雪寻梅 卡蜜尔', isBase: false, uncenteredSplashPath: '/lol-game-data/assets/ASSETS/Characters/Camille/Skins/Skin44/Images/Camille_Splash.jpg' }
        }
      }
    }
    return { status: 404, json: null }
  }
  try {
    const data = await assetsMod.getGameAssets({ force: true }, { request, getConnection: async () => ({ port: 1, token: 't' }) })
    assert.equal(data.champions[105].name, '法外狂徒')
    assert.equal(data.champions[60105], undefined, '60000+ 经典变体应被过滤')
    assert.equal(data.champions[103], undefined, 'Jade_ 别名应被过滤')
    assert.equal(data.champions[164].name, '青钢影')
    assert.equal(data.champions[900], undefined, '同名英雄只保留正常 id（较小 id）')
    assert.equal(data.champions[-1], undefined)
    const names = Object.values(data.champions).map((c) => c.name)
    assert.equal(new Set(names).size, names.length, '英雄名称不应重复')
    assert.equal(data.champions[105].latestSkin.id, 105031, '正常英雄最新皮肤保留')
    assert.equal(data.champions[105].latestSkin.splash, 'lcu://lol-game-data/assets/ASSETS/Characters/Graves/Skins/Skin31/Images/Graves_Splash.jpg')
    assert.equal(data.champions[164].latestSkin.id, 164044)
  } finally {
    assetsMod.clearGameAssets()
  }
})

test('assets：海克斯强化合并 gtimg 说明（悬停提示可用，旧磁盘缓存也会补齐）', async () => {
  assetsMod.clearGameAssets()
  const request = async (_conn, apiPath) => {
    if (apiPath === '/lol-game-data/assets/v1/cherry-augments.json') {
      return { status: 200, json: [{ id: 1001, nameTRA: '泰坦的坚决', augmentSmallIconPath: '/lol-game-data/assets/a.png', rarity: 'kPrismatic' }] }
    }
    if (apiPath === '/lol-game-data/assets/v1/champion-summary.json') return { status: 200, json: [{ id: 1, name: '测试英雄', alias: 'Test' }] }
    return { status: 404, json: null }
  }
  try {
    const data = await assetsMod.getGameAssets({ force: true }, { request, getConnection: async () => ({ port: 1, token: 't' }) })
    assert.equal(data.augments[1001].name, '泰坦的坚决')
    assert.equal(data.augments[1001].rarity, 'kPrismatic')
    assert.ok(data.augments[1001].tooltipHtml && data.augments[1001].tooltipHtml.length > 0, '海克斯说明来自 data/augment-tooltips.json')
  } finally {
    assetsMod.clearGameAssets()
  }
})
