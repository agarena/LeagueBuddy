import { fmtRp } from '../data.js'
import { SkinArt } from './MediaImage.jsx'

function skinFlags(item) {
  if (item.owned) return []
  const parts = []
  if (item.limitedTime) parts.push('限时销售')
  if (item.discountPct > 0) parts.push(`-${item.discountPct}%`)
  const match = item.saleEnd ? String(item.saleEnd).match(/^(\d{4})-(\d{2})-(\d{2})/) : null
  if (match) parts.push(`${match[2]}-${match[3]}结束`)
  return parts
}

function skinTags(item, showCategoryTag) {
  const ci = item.champInfo
  const tags = []
  if (showCategoryTag && item.categoryLabel) tags.push({ label: item.categoryLabel, tone: 'neutral' })
  if (item.baseSkinOwned === false) tags.push({ label: '缺少原皮肤', tone: 'warn' })
  if (ci && !ci.hasSkin) tags.push({ label: '无皮肤', tone: 'warn' })
  if (ci && ci.tierRanked === 1) tags.push({ label: '排位T1', tone: 't1' })
  if (ci && ci.tierAram === 1) tags.push({ label: '乱斗T1', tone: 't1' })
  if (ci && item.rarityRank > ci.maxOwnedRank) {
    tags.push({
      label: `未拥有高档（当前${ci.maxOwnedLabel}）`,
      tone: 'up',
      title: `该英雄你拥有的最高档是${ci.maxOwnedLabel}`,
    })
  }
  return tags
}

function PriceContent({ item }) {
  if (item.owned) return <b className="is-owned">已拥有</b>
  if (item.mythicSale) {
    return (
      <>
        <b>{fmtRp(item.mythicSale.price)}</b>
        <s>{fmtRp(item.mythicSale.originalPrice)}</s>
        <em className="cd-price-off">-{item.mythicSale.discountPct}%</em>
        <small>神话精萃</small>
      </>
    )
  }
  if (item.purchasable || item.rp != null) {
    return (
      <>
        <b>{fmtRp(item.rp)}</b>
        {item.discountPct > 0 ? (
          <>
            <s>{fmtRp(item.originalRp)}</s>
            <em className="cd-price-off">-{item.discountPct}%</em>
          </>
        ) : null}
        <small>点券</small>
      </>
    )
  }
  if (item.priceText) return <b className="is-text">{item.priceText}</b>
  return <b className="is-text">非点券直购</b>
}

export default function SkinCard({ item, index, onClick, onDemo, onScore, showCategoryTag = false, hideDemo = false }) {
  const ci = item.champInfo || null
  const cm = item.chromaInfo || null
  const flags = skinFlags(item)
  const tags = skinTags(item, showCategoryTag)
  const score = item.score || null

  return (
    <div
      role="button"
      tabIndex={0}
      className={`cd-skin-card tone-${item.rarityTone}${item.owned ? ' is-owned' : ''}`}
      style={{ '--rd-i': Math.min(index, 12) }}
      onClick={onClick}
      onKeyDown={(event) => {
        if (event.key === 'Enter' || event.key === ' ') {
          event.preventDefault()
          onClick && onClick(event)
        }
      }}
      aria-label={`${item.name} · ${item.championName}${item.owned ? ' · 已拥有' : ''}`}
    >
      <span className="cd-skin-art">
        <SkinArt src={item.image} alt={item.name} fallbackIcon={item.championIcon} tone={item.rarityTone} />
        <span className="cd-skin-shade" aria-hidden="true" />
        <span className={`cd-rarity-badge tone-${item.rarityTone}`}>{item.rarityLabel}</span>
        <span className="cd-skin-flags">
          {item.owned ? (
            <span className="cd-state-badge is-owned">已拥有</span>
          ) : flags.length ? (
            <span className="cd-skin-flag">{flags.join(' · ')}</span>
          ) : null}
        </span>
        <span className="cd-skin-art-title">
          <b>{item.name}</b>
          <small>
            {ci ? `${item.championName} ${ci.skinOwned}/${ci.skinTotal}` : item.championName}
          </small>
        </span>
      </span>

      <span className="cd-skin-body">
        <span className="cd-skin-tags">
          {tags.map((tag) => (
            <span key={tag.label} className={`cd-skin-tag is-${tag.tone}`} title={tag.title || undefined}>
              {tag.label}
            </span>
          ))}
        </span>

        <span className="cd-skin-price-row">
          <span className="cd-skin-price">
            <PriceContent item={item} />
          </span>
          {!hideDemo ? (
            <button
              type="button"
              className="cd-demo-btn"
              onClick={(event) => {
                event.stopPropagation()
                onDemo && onDemo(item)
              }}
              title={`在 B 站查看「${item.name}」的皮肤特效`}
            >
              特效演示
            </button>
          ) : null}
        </span>

        <span className="cd-skin-foot-row">
          <span className="cd-skin-stats">
            {ci && ci.masteryLevel ? <span>LV.{ci.masteryLevel}</span> : null}
            {item.releaseLabel ? (
              <span title={`上线 ${item.releaseLabel}`}>{String(item.releaseLabel).slice(0, 7)}</span>
            ) : null}
            {cm && cm.chromaTotal ? (
              <span title={`炫彩 ${cm.chromaOwned}/${cm.chromaTotal}`}>
                炫{cm.chromaOwned}/{cm.chromaTotal}
              </span>
            ) : null}
            {cm && cm.prestigeTotal ? (
              <span className="is-gold" title={`臻彩 ${cm.prestigeOwned}/${cm.prestigeTotal}`}>
                臻{cm.prestigeOwned}/{cm.prestigeTotal}
              </span>
            ) : null}
          </span>
          {score ? (
            <button
              type="button"
              className="cd-score-btn"
              onClick={(event) => {
                event.stopPropagation()
                onScore && onScore(item)
              }}
              title="查看推荐值明细"
            >
              <small>推荐</small>
              <b>{score.total}</b>
            </button>
          ) : null}
        </span>
      </span>
    </div>
  )
}
