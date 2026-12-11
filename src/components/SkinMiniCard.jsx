import { tileUrl } from '../lib.js'

export default function SkinMiniCard({ skin: s, clickable = false, onClick }) {
  if (!s) return null

  const promo = (() => {
    const parts = []
    if (s.limitedTime) parts.push('限时销售')
    if (s.discountPct > 0) parts.push('-' + s.discountPct + '%')
    return parts.length ? parts.join(' ') : null
  })()

  return (
    <div
      className={'mini-skin ' + (s.owned ? 'owned' : 'missing') + (clickable ? ' clickable' : '')}
      onClick={clickable ? onClick : undefined}
      title={s.name}
    >
      <div className="mini-skin-media">
        <img className="mini-skin-img" src={tileUrl(s.splashPath || s.tilePath)} alt="" loading="lazy" />
        <span className="mini-skin-ribbon">{s.owned ? '已拥有' : '未拥有'}</span>
        {!s.owned && promo ? <span className="mini-skin-promo">{promo}</span> : null}
      </div>
      <div className="mini-skin-name">{s.name}</div>
    </div>
  )
}
