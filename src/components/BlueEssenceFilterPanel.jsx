import { useMemo, useState } from 'react'
import ChampAvatar from './ChampAvatar.jsx'
import { formatBlueEssence } from '../lib/blueEssence.js'

function Group({ title, badge, children, defaultOpen = true }) {
  const [open, setOpen] = useState(defaultOpen)
  return (
    <section className="fg">
      <button className="fg-head" onClick={() => setOpen((value) => !value)}>
        <span className="fg-title">{title}</span>
        {badge != null ? <span className="fg-badge">{badge}</span> : null}
        <span className={'fg-arrow' + (open ? ' open' : '')}>▾</span>
      </button>
      {open ? <div className="fg-body">{children}</div> : null}
    </section>
  )
}

function Radio({ options, value, onChange }) {
  return (
    <div className="fg-list">
      {options.map((option) => (
        <button key={option.value} className={'fg-opt' + (value === option.value ? ' on' : '')} onClick={() => onChange(option.value)}>
          <span className="radio-dot" />
          <span className="fg-label">{option.label}</span>
          {option.count != null ? <span className="fg-count">{option.count}</span> : null}
        </button>
      ))}
    </div>
  )
}

export default function BlueEssenceFilterPanel({ items = [], categories = [], priceOptions = [], filters, onChange, champions = [] }) {
  const [champQuery, setChampQuery] = useState('')
  const set = (patch) => onChange({ ...filters, ...patch })
  const priceTotal = priceOptions.reduce((sum, option) => sum + (option.count || 0), 0)
  const priceRadios = [
    { value: 'all', label: `全部（${priceTotal}）` },
    ...priceOptions.map((option) => ({
      value: option.value,
      label: `${formatBlueEssence(Number(option.value))}（${option.count || 0}）`,
    })),
  ]
  const visibleChampions = useMemo(() => {
    const query = champQuery.trim().toLowerCase()
    return champions.filter((champion) => !query || champion.name.toLowerCase().includes(query))
  }, [champions, champQuery])

  return (
    <aside className="filter-panel cd-filter-panel">
      <div className="fp-console-head"><b>BE</b> 购买筛选 <span className="rd-meta-mono">FILTER CONSOLE</span></div>
      <div className="fp-scroll">
        <div className="fp-top">
          <input className="input fp-search" placeholder="搜索皮肤 / 炫彩 / 英雄" value={filters.search} onChange={(event) => set({ search: event.target.value })} />
        </div>

        <Group title="快速视图">
          <Radio
            options={categories.map(([value, label, count]) => ({ value, label, count }))}
            value={filters.category}
            onChange={(value) => set({ category: value })}
          />
          <button className={'fg-opt' + (filters.owned === 'no' ? ' on' : '')} onClick={() => set({ owned: filters.owned === 'no' ? 'all' : 'no' })}>
            <span className={'check-box' + (filters.owned === 'no' ? ' on' : '')} />
            <span className="fg-label">只看未拥有</span>
          </button>
        </Group>

        <Group title="精粹价格">
          <Radio
            options={priceRadios}
            value={filters.price || 'all'}
            onChange={(value) => set({ price: value })}
          />
        </Group>

        <Group title="是否有原皮肤">
          <Radio
            options={[
              { value: 'all', label: '全部' },
              { value: 'owned', label: '已有原皮肤' },
            ]}
            value={filters.baseSkin}
            onChange={(value) => set({ baseSkin: value })}
          />
        </Group>

        <Group title="英雄" badge={filters.championId || null}>
          <input className="input fp-search" placeholder="搜索英雄" value={champQuery} onChange={(event) => setChampQuery(event.target.value)} />
          <div className="fp-champ-grid">
            {visibleChampions.map((champion) => (
              <button
                key={champion.id}
                className={'fp-champ' + (String(filters.championId) === String(champion.id) ? ' on' : '')}
                title={champion.name}
                onClick={() => set({ championId: String(filters.championId) === String(champion.id) ? '' : String(champion.id) })}
              >
                <ChampAvatar id={champion.id} name={champion.name} size={28} radius={5} />
              </button>
            ))}
          </div>
          {filters.championId ? <button className="fg-more" onClick={() => set({ championId: '' })}>清空英雄筛选</button> : null}
          {!visibleChampions.length ? <div className="small dim">没有符合条件的英雄</div> : null}
        </Group>
      </div>
    </aside>
  )
}
