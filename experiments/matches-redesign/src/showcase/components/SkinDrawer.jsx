import { useEffect, useRef } from 'react'
import { createPortal } from 'react-dom'
import { IconClose } from '../../redesign/components/Icons.jsx'
import { SkinArt, ChampAvatar } from './MediaImage.jsx'
import { fmtRp } from '../data.js'

function PriceBlock({ item, compact = false }) {
  if (item.owned) {
    return (
      <span className={'cd-price' + (compact ? ' is-compact' : '')}>
        <b className="is-owned">已拥有</b>
      </span>
    )
  }
  if (item.mythicSale) {
    return (
      <span className={'cd-price' + (compact ? ' is-compact' : '')}>
        <b>{fmtRp(item.mythicSale.price)}<small> 神话精萃</small></b>
        <s>{fmtRp(item.mythicSale.originalPrice)}</s>
        <em className="cd-price-off">-{item.mythicSale.discountPct}%</em>
      </span>
    )
  }
  if (item.rp == null) {
    return (
      <span className={'cd-price' + (compact ? ' is-compact' : '')}>
        <b className="is-muted">非直售</b>
      </span>
    )
  }
  return (
    <span className={'cd-price' + (compact ? ' is-compact' : '')}>
      <b>{fmtRp(item.rp)}<small> 点券</small></b>
      {item.discountPct > 0 ? <s>{fmtRp(item.originalRp)}</s> : null}
      {item.discountPct > 0 ? <em className="cd-price-off">-{item.discountPct}%</em> : null}
    </span>
  )
}

export default function SkinDrawer({ item, onClose, onAction }) {
  const open = !!item
  const closeRef = useRef(null)

  useEffect(() => {
    if (!open) return undefined
    const timer = window.setTimeout(() => closeRef.current?.focus(), 80)
    const onKey = (event) => {
      if (event.key === 'Escape') onClose()
    }
    document.addEventListener('keydown', onKey)
    const previousOverflow = document.body.style.overflow
    document.body.style.overflow = 'hidden'
    return () => {
      window.clearTimeout(timer)
      document.removeEventListener('keydown', onKey)
      document.body.style.overflow = previousOverflow
    }
  }, [open, onClose])

  return createPortal(
    <div className={'rd-drawer-root cd-skin-drawer' + (open ? ' is-open' : '')} aria-hidden={!open}>
      <button type="button" className="rd-drawer-backdrop" tabIndex={-1} aria-label="关闭皮肤详情" onClick={onClose} />
      <aside className="rd-drawer" role="dialog" aria-modal="true" aria-label="皮肤档案">
        {item ? (
          <>
            <header className="rd-drawer-head">
              <div className="cd-drawer-title">
                <div className="rd-eyebrow">
                  <i className="rd-eyebrow-tick" aria-hidden="true" />
                  SKIN ARCHIVE <em>//</em> 藏品档案
                </div>
                <h2>{item.name}</h2>
                <div className="cd-drawer-sub">
                  <ChampAvatar id={item.championId} icon={item.championIcon} name={item.championName} size={20} />
                  <span>{item.championName}</span>
                  <i aria-hidden="true" />
                  <span className={`cd-rarity-text tone-${item.rarityTone}`}>{item.rarityLabel}</span>
                </div>
              </div>
              <div className="rd-drawer-head-right">
                <span className="rd-meta-mono">#{item.skinId}</span>
                <button type="button" className="rd-drawer-close" onClick={onClose} ref={closeRef} aria-label="关闭">
                  <IconClose size={18} />
                </button>
              </div>
            </header>

            <div className="cd-drawer-body">
              <div className={`cd-drawer-art tone-${item.rarityTone}`}>
                <SkinArt src={item.image} alt={item.name} fallbackIcon={item.championIcon} tone={item.rarityTone} />
                <span className="cd-drawer-art-shade" aria-hidden="true" />
                <span className="cd-drawer-art-name">{item.name}</span>
              </div>

              <div className="cd-drawer-chips">
                <span className={`cd-rarity-badge tone-${item.rarityTone}`}>{item.rarityLabel}</span>
                {item.owned ? <span className="cd-state-badge is-owned">已拥有</span> : <span className="cd-state-badge is-missing">未拥有</span>}
                {item.discountPct > 0 && !item.owned ? <span className="cd-state-badge is-sale">-{item.discountPct}%</span> : null}
                {item.limitedTime ? <span className="cd-state-badge is-limited">限时销售</span> : null}
              </div>

              <div className="cd-drawer-grid">
                <div>
                  <label>所属英雄</label>
                  <b>{item.championName}</b>
                </div>
                <div>
                  <label>稀有度</label>
                  <b>{item.rarityLabel}</b>
                </div>
                <div>
                  <label>首发 / 上架</label>
                  <b>{item.releaseLabel || '—'}</b>
                </div>
                <div>
                  <label>皮肤系列</label>
                  <b>{item.series || '—'}</b>
                </div>
              </div>

              <div className="cd-drawer-price-card">
                <div>
                  <label>当前价格</label>
                  <PriceBlock item={item} />
                </div>
                {item.discountPct > 0 && !item.owned ? (
                  <div className="cd-drawer-discount">
                    <span>折扣</span>
                    <b>-{item.discountPct}%</b>
                    {item.saleEnd ? <small>{String(item.saleEnd).slice(5, 10).replace('-', '/')} 结束</small> : null}
                  </div>
                ) : (
                  <div className="cd-drawer-discount is-neutral">
                    <span>商城状态</span>
                    <b>{item.owned ? '已收藏' : '原价在售'}</b>
                    <small>{item.owned ? '无需再次购买' : '非折扣期'}</small>
                  </div>
                )}
              </div>

              <p className="cd-drawer-note">当前为样式原型示例数据，仅展示皮肤档案，不触发购买或赠送操作。</p>
            </div>

            <footer className="cd-drawer-foot">
              <button type="button" className="rd-action-btn" onClick={onClose}>
                关闭
              </button>
              <button type="button" className="rd-action-btn is-primary" onClick={() => onAction('加入对比清单')}>
                {item.owned ? '查看同英雄皮肤' : '加入对比清单'}
              </button>
            </footer>
          </>
        ) : null}
      </aside>
    </div>,
    document.body
  )
}
