import { rarityClass, rarityHex, tileUrl, fmtRp } from '../lib.js'
import { scoreOf } from '../lib/score.js'
import { openSkinVideo } from '../lib/videos.js'
import Thumb from './Thumb.jsx'

export default function SkinCard({
  skin: x,
  champInfo: ci,
  chromaInfo: cm,
  ctxMap,
  onOpenChamp,
  onScore,
  selectable = false,
  selected = false,
  selectionKey,
  onToggle,
  priceValue,
  priceFormatter = fmtRp,
  currencyLabel,
  priceText,
  showCategoryTag = false,
  hideDemo = false,
  clickHint,
  children,
}) {
  if (!x) return null

  const skinId = x.skinId != null ? x.skinId : x.id
  const name = x.name != null ? x.name : x.skinName
  const championName = x.championName || (ci && ci.name) || ''

  const sc =
    ctxMap && !selectable
      ? scoreOf(
          {
            ...x,
            id: skinId,
            rarity: x.rarity,
            price: { originalRp: x.originalRp },
            legacy: x.legacy,
            releaseLabel: x.releaseLabel,
            releaseAt: x.releaseDate,
          },
          {
            ownedByRarity: (ctxMap.byRarity && ctxMap.byRarity[x.championId]) || {},
            chromaOwned: cm ? cm.chromaOwned : 0,
            prestigeOwned: cm ? cm.prestigeOwned : 0,
            champSkinOwned: ci ? ci.skinOwned : 0,
            masteryLevel: ci ? ci.masteryLevel : 0,
          }
        )
      : null

  const handleClick = () => {
    if (selectable) {
      onToggle && onToggle(selectionKey ?? skinId)
    } else {
      onOpenChamp && onOpenChamp()
    }
  }

  const displayPrice = priceValue ?? x.rp
  const formatPrice = priceFormatter || fmtRp

  return (
    <div
      className={'skin-card ' + rarityClass(x.rarity) + (x.owned ? ' owned' : '') + (selectable ? ' selectable' : '') + (selected ? ' selected' : '')}
      style={{ '--rarity': rarityHex(x.rarity) }}
      onClick={handleClick}
      title={clickHint || (selectable ? name : `查看 ${championName} 的全部皮肤`)}
    >
      {(() => {
        const widePath = x.splashPath || x.tilePath
        const iconPath = widePath ? '' : x.iconPath || ''
        const bgPath = widePath || iconPath
        return (
          <div
            className={'skin-card-bg' + (iconPath ? ' icon-bg' : '') + (!bgPath ? ' bg-empty' : '')}
            style={bgPath ? { backgroundImage: `url("${tileUrl(bgPath)}")` } : undefined}
          >
            {!bgPath ? (name || '?').slice(0, 1) : null}
          </div>
        )
      })()}

      {/* ① 右上角：已拥有 → 绿丝带；未拥有 → 折扣/限时角标 */}
      {x.owned ? (
        <span className="skin-card-ribbon">已拥有</span>
      ) : (
        (() => {
          const parts = []
          if (x.limitedTime) parts.push('限时销售')
          if (x.discountPct > 0) parts.push('-' + x.discountPct + '%')
          if (x.saleEnd) {
            const m = String(x.saleEnd).match(/^(\d{4})-(\d{2})-(\d{2})/)
            if (m) parts.push(m[2] + '-' + m[3] + '结束')
          }
          if (!parts.length) return null
          return <span className="skin-card-flag">{parts.join(' ')}</span>
        })()
      )}

      {/* 勾选态（确认弹窗、蓝色精粹购买） */}
      {selectable ? <span className="skin-card-check">{selected ? '✓' : ''}</span> : null}

      <div className="skin-card-overlay">
        {/* ③ 名称 */}
        <div className="skin-card-name" title={name}>
          {name}
        </div>

        {/* ④ 英雄名 · 拥有数 · 稀有度 */}
        <div className="skin-card-meta">
          {ci ? (
            <span className="champ-skin-count">
              {championName} {ci.skinOwned}/{ci.skinTotal}
            </span>
          ) : (
            <span className="champ-skin-count">{championName}</span>
          )}
          <span className={'rb ' + rarityClass(x.rarity)}>{x.rarityLabel || ''}</span>
        </div>

        {/* ⑤ 状态标签 */}
        <div className="skin-card-tags">
          {showCategoryTag && x.categoryLabel ? <span className="tag">{x.categoryLabel}</span> : null}
          {x.baseSkinOwned === false ? <span className="tag warn">缺少原皮肤</span> : null}
          {ci && !ci.hasSkin ? <span className="tag warn">无皮肤</span> : null}
          {ci && ci.tierRanked === 1 ? <span className="tag t1">排位T1</span> : null}
          {ci && ci.tierAram === 1 ? <span className="tag t1">乱斗T1</span> : null}
          {ci && x.rarityRank > ci.maxOwnedRank ? (
            <span className="tag up" title={`该英雄你拥有的最高档是${ci.maxOwnedLabel}`}>
              未拥有高档（当前{ci.maxOwnedLabel}）
            </span>
          ) : null}
        </div>

        {/* ⑥ 价格 */}
        <div className="skin-card-price">
          {x.owned ? (
            <span className="cur green">已拥有</span>
          ) : x.mythicSale ? (
            <>
              <span className="price-now">{x.mythicSale.price}</span>
              <span className="price-old">{x.mythicSale.originalPrice}</span>
              <span className="price-off">-{x.mythicSale.discountPct}%</span>
              <span className="cur">神话精萃</span>
            </>
          ) : x.purchasable || displayPrice != null ? (
            <>
              <span className="price-now">{formatPrice(displayPrice)}</span>
              {x.discountPct > 0 ? (
                <>
                  <span className="price-old">{fmtRp(x.originalRp)}</span>
                  <span className="price-off">-{x.discountPct}%</span>
                </>
              ) : null}
              {currencyLabel ? <span className="cur">{currencyLabel}</span> : null}
            </>
          ) : priceText ? (
            <span className="cur purple">{priceText}</span>
          ) : (
            <span className="cur purple">非点券直购</span>
          )}
        </div>

        {/* 特效演示：有映射直开视频，没有则回退 B 站搜索 */}
        {!hideDemo ? (
          <div className="skin-card-demo">
            <button
              className="demo-link"
              onClick={(e) => {
                e.stopPropagation()
                openSkinVideo(skinId, name)
              }}
              title={'在 B 站查看「' + (name || '') + '」的皮肤特效'}
            >
              特效演示
            </button>
          </div>
        ) : null}

        {/* ⑦ 元信息 + 推荐值 */}
        <div className="skin-card-foot">
          <span className="stats-line">
            {ci && ci.masteryLevel ? <span>LV.{ci.masteryLevel}</span> : null}
            {x.releaseLabel ? (
              <span className="rel-date" title={'上线 ' + x.releaseLabel}>
                {String(x.releaseLabel).slice(0, 7)}
              </span>
            ) : null}
            {cm && cm.chromaTotal ? (
              <span title={`炫彩 ${cm.chromaOwned}/${cm.chromaTotal}`}>
                炫{cm.chromaOwned}/{cm.chromaTotal}
              </span>
            ) : null}
            {cm && cm.prestigeTotal ? (
              <span className="gold" title={`臻彩 ${cm.prestigeOwned}/${cm.prestigeTotal}`}>
                臻{cm.prestigeOwned}/{cm.prestigeTotal}
              </span>
            ) : null}
          </span>
          {sc ? (
            <span className="score-chip">
              <button
                className="score-num"
                onClick={(e) => {
                  e.stopPropagation()
                  onScore &&
                    onScore({
                      ...x,
                      id: skinId,
                      price: { originalRp: x.originalRp },
                    })
                }}
                title="查看推荐值明细"
              >
                <span className="score-label">推荐</span>
                {sc.total}
              </button>
            </span>
          ) : null}
        </div>
      </div>

      {/* 卡内扩展位：蓝色精粹炫彩按钮/抽屉用，普通皮肤页不传 children 时不渲染 */}
      {children}
    </div>
  )
}
