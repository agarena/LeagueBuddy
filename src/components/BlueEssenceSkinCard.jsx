import { useState } from 'react'
import SkinCard from './SkinCard.jsx'
import { tileUrl } from '../lib.js'
import { formatBlueEssence } from '../lib/blueEssence.js'

function shortName(item, baseName) {
  const name = String(item?.name || '')
  if (baseName && name.startsWith(baseName)) return name.slice(baseName.length).trim() || name
  const parts = name.trim().split(/\s+/)
  return parts.length > 1 ? parts[parts.length - 1] : name
}

function ChromaRow({ chroma, baseName, baseArt, selected, onToggle }) {

  const [stage, setStage] = useState(0)
  const remote =
    chroma.championId != null && chroma.itemId != null
      ? `https://raw.communitydragon.org/16.1/plugins/rcp-be-lol-game-data/global/default/v1/champion-chroma-images/${chroma.championId}/${chroma.itemId}.png`
      : ''
  const sources = [chroma.imagePath, remote, chroma.chromaFallbackPath, baseArt].filter(Boolean)
  const src = sources[stage] || ''
  const label = shortName(chroma, baseName)
  const locked = !chroma.owned && chroma.baseSkinOwned === false
  const lockTitle = `需先拥有原皮肤${baseName ? `「${baseName}」` : ''}`

  return (
    <div
      className={'be-chroma-row' + (chroma.owned ? ' owned' : '') + (locked ? ' locked' : '') + (selected && !locked ? ' selected' : '')}
      onClick={() => {
        if (!chroma.owned && !locked) onToggle?.(chroma.key)
      }}
      title={chroma.owned ? '已拥有' : locked ? `${lockTitle}，购买后无法使用` : `勾选「${chroma.name || label}」`}
      aria-disabled={locked ? 'true' : undefined}
    >
      {src ? (
        <img
          className="be-chroma-thumb"
          src={tileUrl(src)}
          alt=""
          loading="lazy"
          draggable={false}
          onError={() => setStage((value) => value + 1)}
        />
      ) : (
        <span className="be-chroma-thumb be-chroma-thumb-empty">{label.slice(0, 1) || '彩'}</span>
      )}
      <div className="be-chroma-main">
        <div className="be-chroma-name" title={chroma.name}>{label}</div>
        <div className="be-chroma-action">
          {chroma.owned ? (
            <span className="be-chroma-owned">已拥有</span>
          ) : locked ? (
            <span className="be-chroma-locked">{lockTitle}</span>
          ) : (
            <>
              <span className="be-chroma-price">{formatBlueEssence(chroma.price)}</span>
              <span className={'be-chroma-check' + (selected ? ' on' : '')}>{selected ? '✓' : ''}</span>
            </>
          )}
        </div>
      </div>
    </div>
  )
}

export default function BlueEssenceSkinCard({
  card,
  selectedKeys = new Set(),
  onToggle,
  open = false,
  onOpenChange,
  onHoverOpen,
  onHoverLeave,
}) {
  const hasChromas = card.chromaTotal > 0
  const chromas = Array.isArray(card.chromas) ? card.chromas : []
  const sorted = [...chromas].sort((a, b) =>
    a.owned === b.owned ? String(a.name || '').localeCompare(String(b.name || ''), 'zh-Hans-CN') : a.owned ? 1 : -1
  )
  const unowned = chromas.filter((chroma) => !chroma.owned)
  const buyable = unowned.filter((chroma) => chroma.baseSkinOwned !== false)
  const lockedCount = unowned.length - buyable.length
  const allLocked = lockedCount > 0 && buyable.length === 0
  const tagLabel = !card.hasBaseInStore
    ? '原皮肤不在蓝色精粹商城'
    : card.baseOwned
      ? '原皮肤已拥有'
      : allLocked
        ? '需先拥有原皮肤'
        : `${buyable.length} 件炫彩可购`
  const hint = !card.hasBaseInStore
    ? '原皮肤不在蓝色精粹商城，悬停或点击打开炫彩'
    : card.baseOwned
      ? '原皮肤已拥有，悬停或点击打开炫彩'
      : allLocked
        ? '需先拥有原皮肤，点击打开炫彩查看'
        : '悬停或点击打开炫彩'
  const priceText = buyable.length > 0 ? '点开选择炫彩' : unowned.length > 0 ? '需先拥有原皮肤' : '炫彩已集齐'
  const drawerFoot = lockedCount > 0
    ? (allLocked ? '需先拥有原皮肤才可购买' : `另有 ${lockedCount} 件需先拥有原皮肤`)
    : '未拥有优先 · 已拥有垫底'

  return (
    <div className="be-chroma-carrier" onMouseEnter={onHoverOpen} onMouseLeave={onHoverLeave}>
      <SkinCard
        skin={{
          ...card,
          skinId: card.skinId,
          name: card.name,
          championName: card.championName,
          splashPath: card.artPath,
          owned: false,
          purchasable: false,
          rp: null,
          rarity: '',
          rarityLabel: '',
          categoryLabel: tagLabel,
          limitedTime: false,
          discountPct: 0,
          saleEnd: null,
        }}
        selectable={false}
        priceValue={null}
        priceFormatter={formatBlueEssence}
        currencyLabel="蓝色精粹"
        priceText={priceText}
        clickHint={hint}
        showCategoryTag
        chromaInfo={hasChromas ? { chromaOwned: card.chromaOwned, chromaTotal: card.chromaTotal } : undefined}
        onOpenChamp={() => onOpenChange?.(true)}
        hideDemo
      >
        {hasChromas ? (
          <>
            <button
              type="button"
              className={'be-chroma-open' + (open ? ' on' : '')}
              onClick={(event) => {
                event.stopPropagation()
                onOpenChange?.(!open)
              }}
              title={hint}
            >
              炫彩 {card.unownedCount} {open ? '‹' : '›'}
            </button>

            <div
              className={'be-chroma-drawer' + (open ? ' open' : '')}
              onClick={(event) => event.stopPropagation()}
            >
              <div className="be-drawer-head">
                <span>炫彩 {card.chromaOwned}/{card.chromaTotal}</span>
                <button type="button" className="be-drawer-close" onClick={() => onOpenChange?.(false)} title="关闭">
                  ×
                </button>
              </div>
              <div className="be-drawer-rows">
                {sorted.map((chroma) => (
                  <ChromaRow
                    key={chroma.key}
                    chroma={chroma}
                    baseName={card.carrier?.name || card.name || ''}
                    baseArt={card.artPath}
                    selected={selectedKeys.has(chroma.key)}
                    onToggle={onToggle}
                  />
                ))}
              </div>
              <div className="be-drawer-foot">{drawerFoot}</div>
            </div>
          </>
        ) : null}
      </SkinCard>
    </div>
  )
}
