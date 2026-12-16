import { fmtRp } from '../data.js'
import { SkinArt } from './MediaImage.jsx'

export default function SkinCard({ item, index, onClick }) {
  return (
    <button
      type="button"
      className={`cd-skin-card tone-${item.rarityTone}${item.owned ? ' is-owned' : ''}`}
      style={{ '--rd-i': Math.min(index, 12) }}
      onClick={onClick}
      aria-label={`${item.name} · ${item.championName}${item.owned ? ' · 已拥有' : ''}`}
    >
      <span className="cd-skin-art">
        <SkinArt src={item.image} alt={item.name} fallbackIcon={item.championIcon} tone={item.rarityTone} />
        <span className="cd-skin-shade" aria-hidden="true" />
        <span className={`cd-rarity-badge tone-${item.rarityTone}`}>{item.rarityLabel}</span>
        <span className="cd-skin-badges">
          {item.owned ? (
            <span className="cd-state-badge is-owned">已拥有</span>
          ) : item.discountPct > 0 ? (
            <span className="cd-state-badge is-sale">-{item.discountPct}%</span>
          ) : item.limitedTime ? (
            <span className="cd-state-badge is-limited">限时</span>
          ) : null}
        </span>
        <span className="cd-skin-art-title">
          <b>{item.name}</b>
          <small>{item.series || '藏品皮肤'}</small>
        </span>
      </span>

      <span className="cd-skin-info">
        <span className="cd-skin-price">
          {item.owned ? (
            <b className="is-owned">已拥有</b>
          ) : item.rp != null ? (
            <>
              <b>
                {fmtRp(item.rp)}
                <small> 点券</small>
              </b>
              {item.discountPct > 0 ? <s>{fmtRp(item.originalRp)}</s> : null}
            </>
          ) : (
            <b className="is-muted">非直售</b>
          )}
        </span>
        <span className="cd-skin-meta">
          <span className="cd-skin-champ">
            <img
              src={item.championIcon}
              alt=""
              loading="lazy"
              draggable={false}
              onError={(event) => {
                event.currentTarget.style.display = 'none'
              }}
            />
            <span>{item.championName}</span>
          </span>
          <span className="cd-skin-date">{item.releaseLabel || '—'}</span>
        </span>
      </span>
    </button>
  )
}
