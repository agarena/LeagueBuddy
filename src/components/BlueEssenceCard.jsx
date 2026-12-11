import SkinCard from './SkinCard.jsx'
import { formatBlueEssence } from '../lib/blueEssence.js'

export default function BlueEssenceCard({
  entry,
  selectedKeys = new Set(),
  onToggle,
  showCategoryTag = true,
  hideDemo,
}) {
  const widePath = entry.splashPath || entry.tilePath
  const skin = {
    ...entry,
    skinId: entry.skinId ?? entry.itemId,
    splashPath: widePath || '',
    tilePath: widePath || '',
    iconPath: widePath ? '' : entry.imagePath || '',
    purchasable: true,
    rp: entry.price,
    rarity: '',
    rarityLabel: '',
    limitedTime: false,
    discountPct: 0,
    saleEnd: null,
  }

  return (
    <SkinCard
      skin={skin}
      selectable={!entry.owned}
      selected={selectedKeys.has(entry.key)}
      selectionKey={entry.key}
      onToggle={onToggle}
      priceValue={entry.price}
      priceFormatter={formatBlueEssence}
      currencyLabel="蓝色精粹"
      showCategoryTag={showCategoryTag}
      hideDemo={hideDemo !== undefined ? hideDemo : !['skin', 'chroma'].includes(entry.category)}
      clickHint={entry.owned ? '已拥有' : '勾选加入购买清单'}
    />
  )
}
