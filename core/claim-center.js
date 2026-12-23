'use strict'

const { lcuRequest } = require('./lcu/api')
const defaultPoro = require('./poro')
const defaultClaims = require('./lol-claims')

const ACTION_ORDER = ['signin', 'tiers', 'chest', 'grants', 'missions', 'events', 'shop']
const PORO_ACTIONS = new Set(['signin', 'tiers', 'chest', 'shop'])

function messageOf(error, fallback = '未知错误') {
  return (error && error.message) || String(error || fallback)
}

// 已达上限、已领过、余额不足等属于「今天已经在别处领过/领不到」的正常情况，按完成处理，不算失败
const BENIGN_TASK_RE = /(已达兑换上限|已达上限|到达上限|已兑换上限|余额不足|钱不够|已领完|已领取|已经领取|今日已签|已签，跳过|已无可领取|已无|没有可领取|没有可领取的档位|未解锁|没有可兑换数量|无可兑换|次数已用完|限购|sold out)/i

function isBenignTaskSummary(summary) {
  return BENIGN_TASK_RE.test(String(summary || ''))
}

function normalizeBenignTask(task) {
  if (!task || task.ok || task.skipped) return task
  if (!isBenignTaskSummary(task.summary)) return task
  return { ...task, ok: true, skipped: true, benign: true }
}

function createClaimCenter(options = {}) {
  const poro = options.poro || defaultPoro
  const claims = options.lolClaims || defaultClaims
  const request = options.request || lcuRequest
  const delay = options.delay
  const loadCollection = options.loadCollection || ((conn, opts) => require('./lcu/collection').getCollection(conn, opts))

  async function settled(promise, mapper) {
    try {
      const value = await promise
      return { ok: true, data: mapper ? mapper(value) : value }
    } catch (error) {
      return { ok: false, error: messageOf(error) }
    }
  }

  async function overview(conn, { force = false } = {}) {
    let cred = null
    let credError = ''
    try {
      cred = await poro.getCredential(conn, { force })
    } catch (error) {
      credError = messageOf(error, '未取得登录态')
    }

    let collection = null
    if (cred) {
      try {
        collection = await loadCollection(conn, { force })
      } catch {
        collection = null
      }
    }
    const ownership = collection ? poro.buildOwnershipIndex(collection) : null

    const gameClaimsPromise = claims
      .getGameClaims({ conn, request })
      .catch((error) => ({
        missions: { available: false, items: [], reason: messageOf(error) },
        grants: { available: false, items: [], reason: messageOf(error) },
        events: { available: false, items: [], reason: messageOf(error) },
      }))

    let signin
    let chest
    let wallet
    let tasks
    let fragments
    let shop
    if (!cred) {
      const error = { ok: false, error: credError || '未取得登录态' }
      signin = { ...error }
      chest = { ...error }
      wallet = { ...error, silver: 0, gold: 0, summonerLevel: 0 }
      tasks = { ...error, items: [] }
      fragments = { ...error, items: [] }
      shop = { ...error, items: [] }
    } else {
      const [signinV, chestV, walletV, tasksV, fragmentsV] = await Promise.all([
        settled(poro.fetchSignin(cred), (value) => ({ ok: true, ...value })),
        settled(poro.fetchChestFresh(cred), (value) => ({ ok: true, ...(poro.withChestLog ? poro.withChestLog(value, cred) : value) })),
        settled(poro.fetchWallet(cred), (value) => ({ ok: true, ...value })),
        settled(poro.fetchTasks(cred), (value) => ({ ok: true, items: value })),
        settled(poro.fetchFragments(cred, { collection }), (value) => ({ ok: true, items: value })),
      ])
      signin = signinV.ok ? signinV.data : { ok: false, error: signinV.error }
      chest = chestV.ok ? chestV.data : { ok: false, error: chestV.error }
      wallet = walletV.ok ? walletV.data : { ok: false, error: walletV.error }
      tasks = tasksV.ok ? tasksV.data : { ok: false, error: tasksV.error, items: [] }
      fragments = fragmentsV.ok ? fragmentsV.data : { ok: false, error: fragmentsV.error, items: [] }
      const walletForShop = wallet.ok
        ? wallet
        : { silver: 0, gold: 0, summonerLevel: cred.walletLevel || 0 }
      const fragmentInfo = new Map()
      if (fragments.ok) {
        for (const fragment of fragments.items || []) {
          if (fragment && fragment.code != null) {
            fragmentInfo.set(String(fragment.code), { count: Number(fragment.count) || 0, need: Number(fragment.need) || 0 })
          }
        }
      }
      const shopV = await settled(poro.fetchShop(cred, walletForShop, ownership, fragmentInfo), (value) => ({
        ok: true,
        items: value.items || [],
      }))
      shop = shopV.ok ? shopV.data : { ok: false, error: shopV.error, items: [] }
    }

    const gameClaims = await gameClaimsPromise
    return {
      fetchedAt: Date.now(),
      credential: cred ? { kind: cred.kind, verified: true } : null,
      area: cred ? cred.area : null,
      areaName: cred ? poro.AREA_NAME[cred.area] || String(cred.area) : '',
      ambiguous: !!(cred && cred.ambiguous),
      wallet: wallet.ok ? wallet : { ok: false, error: wallet.error, silver: 0, gold: 0, summonerLevel: 0 },
      signin,
      chest,
      shop,
      fragments,
      tasks,
      gameClaims,
      exchangeConfig: cred ? poro.getConfig().items : [],
    }
  }

  function pushTask(tasks, task) {
    const normalized = normalizeBenignTask(task)
    tasks.push({
      key: normalized.key,
      label: normalized.label,
      category: normalized.category,
      ok: !!normalized.ok,
      skipped: !!normalized.skipped,
      benign: !!normalized.benign,
      summary: normalized.summary || '',
    })
  }

  async function run(conn, payload = {}) {
    const requested = Array.isArray(payload.actions) ? payload.actions.filter((a) => ACTION_ORDER.includes(a)) : []
    const actions = ACTION_ORDER.filter((a) => requested.includes(a))
    const dry = !!payload.dry
    const tasks = []

    let cred = null
    let credError = ''
    if (actions.some((action) => PORO_ACTIONS.has(action))) {
      try {
        cred = await poro.getCredential(conn)
      } catch (error) {
        credError = messageOf(error, '未取得登录态')
      }
    }

    const blockedPoro = (action) => {
      const labels = {
        signin: '喜庆魄罗签到',
        tiers: '喜庆魄罗礼物档位',
        chest: '商城每日宝箱',
        shop: '赏金魄罗商店兑换',
      }
      pushTask(tasks, {
        key: action,
        label: labels[action],
        category: action,
        ok: false,
        summary: `未执行：${credError || '未取得登录态'}`,
      })
    }

    for (const action of actions) {
      if (PORO_ACTIONS.has(action) && !cred) {
        blockedPoro(action)
        continue
      }

      if (action === 'signin') {
        try {
          const r = await poro.signInDaily(conn, { dry })
          pushTask(tasks, {
            key: 'signin',
            label: '喜庆魄罗签到',
            category: 'signin',
            ok: r.ok !== false,
            skipped: !!r.skipped,
            summary: r.summary || (r.ok !== false ? '已完成' : '未确认成功'),
          })
        } catch (error) {
          pushTask(tasks, { key: 'signin', label: '喜庆魄罗签到', category: 'signin', ok: false, summary: messageOf(error) })
        }
        continue
      }

      if (action === 'tiers') {
        try {
          const r = await poro.claimSigninTiers(conn, { dry })
          const steps = Array.isArray(r.steps) ? r.steps : []
          if (!steps.length) {
            pushTask(tasks, { key: 'tiers', label: '喜庆魄罗礼物档位', category: 'tiers', ok: !!r.ok, summary: '没有可领取的档位' })
          } else if (steps.length === 1 && steps[0].stage == null) {
            pushTask(tasks, {
              key: 'tiers',
              label: '喜庆魄罗礼物档位',
              category: 'tiers',
              ok: steps[0].ok !== false && r.ok !== false,
              skipped: !!steps[0].skipped,
              summary: steps[0].summary || '没有可领取的档位',
            })
          } else {
            for (const step of steps) {
              pushTask(tasks, {
                key: `tier-${step.stage}`,
                label: `喜庆魄罗礼物第 ${step.stage} 天档`,
                category: 'tiers',
                ok: step.ok !== false,
                skipped: !!step.skipped,
                summary: step.summary || '',
              })
            }
          }
        } catch (error) {
          pushTask(tasks, { key: 'tiers', label: '喜庆魄罗礼物档位', category: 'tiers', ok: false, summary: messageOf(error) })
        }
        continue
      }

      if (action === 'chest') {
        try {
          const r = await poro.claimFreeChest(conn, { dry })
          pushTask(tasks, {
            key: 'chest',
            label: '商城每日宝箱',
            category: 'chest',
            ok: r.ok !== false,
            skipped: !!r.skipped,
            summary: r.summary || (r.ok !== false ? '已完成' : '未确认成功'),
          })
        } catch (error) {
          pushTask(tasks, { key: 'chest', label: '商城每日宝箱', category: 'chest', ok: false, summary: messageOf(error) })
        }
        continue
      }

      if (action === 'shop') {
        const items = Array.isArray(payload.shopItems) && payload.shopItems.length
          ? payload.shopItems
          : poro.getConfig().items
        if (!items.length) {
          pushTask(tasks, { key: 'shop', label: '赏金魄罗商店兑换', category: 'shop', ok: true, skipped: true, summary: '没有选择要兑换的商品' })
          continue
        }
        try {
          const r = await poro.exchangeGoods(conn, { items, dry })
          const steps = Array.isArray(r.steps) ? r.steps : []
          for (let index = 0; index < steps.length; index += 1) {
            const step = steps[index]
            const label = step.name || step.goodsId || (steps.length === 1 ? '赏金魄罗商店兑换' : `商品 ${index + 1}`)
            pushTask(tasks, {
              key: `shop-${step.goodsId || index}`,
              label: `赏金魄罗商店·${label}`,
              category: 'shop',
              ok: step.ok !== false,
              skipped: !!step.skipped,
              summary: step.summary || '',
            })
          }
          if (!steps.length) {
            pushTask(tasks, { key: 'shop', label: '赏金魄罗商店兑换', category: 'shop', ok: r.ok !== false, summary: '没有可执行的项目' })
          }
        } catch (error) {
          pushTask(tasks, { key: 'shop', label: '赏金魄罗商店兑换', category: 'shop', ok: false, summary: messageOf(error) })
        }
        continue
      }

      if (action === 'missions' || action === 'grants' || action === 'events') {
        const config = {
          missions: {
            label: '任务',
            list: () => claims.listMissions({ conn, request }),
            claim: (item) => claims.claimMission({ conn, mission: item, request }),
            itemLabel: (item) => `任务·${item.title || item.id}`,
          },
          grants: {
            label: '奖励',
            list: () => claims.listGrants({ conn, request }),
            claim: (item) => claims.claimGrant({ conn, grant: item, request }),
            itemLabel: (item) => `奖励·${item.title || item.id}`,
          },
          events: {
            label: '事件中心',
            list: () => claims.listEventRewards({ conn, request }),
            claim: (item) => claims.claimEventReward({ conn, event: item, request, delay }),
            itemLabel: (item) => `事件中心·${item.title || item.id}`,
          },
        }[action]
        try {
          const listed = await config.list()
          if (!listed || listed.available === false) {
            pushTask(tasks, {
              key: action,
              label: config.label,
              category: action,
              ok: false,
              summary: `未执行：${(listed && listed.reason) || '当前客户端没有这个领取入口'}`,
            })
            continue
          }
          const listedItems = Array.isArray(listed.items) ? listed.items : []
          const picked = payload.selection && Array.isArray(payload.selection[action])
            ? payload.selection[action].map((id) => String(id))
            : null
          const items = picked ? listedItems.filter((item) => picked.includes(String(item.id))) : listedItems
          if (!listedItems.length) {
            pushTask(tasks, { key: action, label: config.label, category: action, ok: true, skipped: true, summary: '没有可领取的项目' })
            continue
          }
          if (!items.length) {
            pushTask(tasks, { key: action, label: config.label, category: action, ok: true, skipped: true, summary: '没有勾选可领取的项目' })
            continue
          }
          for (const item of items) {
            if (dry) {
              pushTask(tasks, {
                key: `${action}-${item.id}`,
                label: config.itemLabel(item),
                category: action,
                ok: true,
                summary: '[dry] 将领取',
              })
              continue
            }
            try {
              const r = await config.claim(item)
              pushTask(tasks, {
                key: `${action}-${item.id}`,
                label: config.itemLabel(item),
                category: action,
                ok: r.ok !== false,
                summary: r.summary || r.reason || (r.ok !== false ? '已领取' : '未确认成功'),
              })
            } catch (error) {
              pushTask(tasks, {
                key: `${action}-${item.id}`,
                label: config.itemLabel(item),
                category: action,
                ok: false,
                summary: messageOf(error),
              })
            }
          }
        } catch (error) {
          pushTask(tasks, { key: action, label: config.label, category: action, ok: false, summary: messageOf(error) })
        }
      }
    }

    const succeeded = tasks.filter((task) => task.ok)
    const failed = tasks.filter((task) => !task.ok)
    return {
      ok: failed.length === 0,
      dry,
      startedAt: payload.startedAt || null,
      finishedAt: Date.now(),
      actions,
      tasks,
      succeeded,
      failed,
      counts: { total: tasks.length, succeeded: succeeded.length, failed: failed.length },
    }
  }

  async function gameClaims(conn) {
    return claims.getGameClaims({ conn, request })
  }

  return { overview, run, gameClaims }
}

module.exports = { createClaimCenter, ACTION_ORDER, isBenignTaskSummary, normalizeBenignTask }
