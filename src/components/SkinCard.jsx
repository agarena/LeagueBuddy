import { rarityClass, rarityHex, tileUrl, fmtRp } from '../lib.js'
import { scoreOf } from '../lib/score.js'
import { openSkinVideo } from '../lib/videos.js'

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
  const currencyText = currencyLabel === undefined ? '点券' : currencyLabel
  const widePath = x.splashPath || x.tilePath
  const iconPath = widePath ? '' : x.iconPath || ''
  const bgPath = widePath || iconPath

  const flagParts = []
  if (!x.owned) {
    if (x.limitedTime) flagParts.push('限时销售')
    if (x.discountPct > 0) flagParts.push('-' + x.discountPct + '%')
    if (x.saleEnd) {
      const m = String(x.saleEnd).match(/^(\d{4})-(\d{2})-(\d{2})/)
      if (m) flagParts.push(m[2] + '-' + m[3] + '结束')
    }
  }

  return (
    <div
      className={
        'skin-card cd-skin-card ' +
        rarityClass(x.rarity) +
        (x.owned ? ' owned' : '') +
        (selectable ? ' selectable' : '') +
        (selected ? ' selected' : '')
      }
      style={{ '--rarity': rarityHex(x.rarity) }}
      onClick={handleClick}
      title={clickHint || (selectable ? name : `查看 ${championName} 的全部皮肤`)}
    >
      <div
        className={'skin-card-bg cd-skin-art' + (iconPath ? ' icon-bg' : '') + (!bgPath ? ' bg-empty' : '')}
        style={bgPath ? { backgroundImage: `url("${tileUrl(bgPath)}")` } : undefined}
      >
        {!bgPath ? (name || '?').slice(0, 1) : null}
      </div>
      <div className="cd-skin-vignette" aria-hidden="true" />

      <div className="cd-skin-topline">
        {x.owned ? <span className="skin-card-ribbon cd-skin-ribbon">已拥有</span> : null}
        {!x.owned && flagParts.length ? (
          <span className="skin-card-flag cd-skin-flag">
            {flagParts.map((part, index) => (
              <span key={part} className="cd-skin-flag-part">
                {index > 0 ? ' ' : ''}{part}
              </span>
            ))}
          </span>
        ) : null}
      </div>

      {selectable ? (
        <span className={'skin-card-check cd-skin-check' + (selected ? ' on' : '')} aria-hidden="true">
          {selected ? '✓' : ''}
        </span>
      ) : null}

      <div className="skin-card-overlay cd-skin-overlay">
        <div className="cd-skin-heading">
          <div className="skin-card-name cd-skin-name" title={name}>
            {name}
          </div>
          {(x.rarityLabel || x.rarity) ? (
            <span className={'rb cd-skin-rarity ' + rarityClass(x.rarity)}>{x.rarityLabel || ''}</span>
          ) : null}
        </div>

        <div className="skin-card-meta cd-skin-meta">
          {ci ? (
            <span className="champ-skin-count">
              {championName} <em>{ci.skinOwned}/{ci.skinTotal}</em>
            </span>
          ) : (
            <span className="champ-skin-count">{championName}</span>
          )}
        </div>

        <div className="skin-card-tags cd-skin-tags">
          {showCategoryTag && x.categoryLabel ? <span className="tag cd-tag">{x.categoryLabel}</span> : null}
          {x.baseSkinOwned === false ? <span className="tag warn cd-tag">缺少原皮肤</span> : null}
          {ci && !ci.hasSkin ? <span className="tag warn cd-tag">无皮肤</span> : null}
          {ci && ci.tierRanked === 1 ? <span className="tag t1 cd-tag">排位T1</span> : null}
          {ci && ci.tierAram === 1 ? <span className="tag t1 cd-tag">乱斗T1</span> : null}
          {ci && x.rarityRank > ci.maxOwnedRank ? (
            <span className="tag up cd-tag" title={`该英雄你拥有的最高档是${ci.maxOwnedLabel}`}>
              未拥有高档（当前{ci.maxOwnedLabel}）
            </span>
          ) : null}
        </div>

        <div className="cd-skin-price-row">
          <div className="skin-card-price cd-skin-price">
            {x.owned ? (
              <span className="cur green cd-cur-owned">已拥有</span>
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
                {currencyText ? <span className="cur">{currencyText}</span> : null}
              </>
            ) : priceText ? (
              <span className="cur purple">{priceText}</span>
            ) : (
              <span className="cur purple">非点券直购</span>
            )}
          </div>

          {!hideDemo ? (
            <div className="skin-card-demo cd-skin-demo">
              <button
                type="button"
                className="demo-link"
                onClick={(event) => {
                  event.stopPropagation()
                  openSkinVideo(skinId, name)
                }}
                title={'在 B 站查看「' + (name || '') + '」的皮肤特效'}
              >
                特效演示
              </button>
            </div>
          ) : null}
        </div>

        <div className="skin-card-foot cd-skin-foot">
          <span className="stats-line">
            {ci && ci.masteryLevel ? <span title={`英雄熟练度 LV.${ci.masteryLevel}`}>LV.{ci.masteryLevel}</span> : null}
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
                type="button"
                className="score-num"
                onClick={(event) => {
                  event.stopPropagation()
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

      {children}
    </div>
  )
}
