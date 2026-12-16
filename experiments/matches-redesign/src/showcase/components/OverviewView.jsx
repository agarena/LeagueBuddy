import { useEffect, useRef, useState } from 'react'
import Panel from '../../redesign/components/Panel.jsx'
import AnimatedNumber from '../../redesign/components/AnimatedNumber.jsx'
import { IconSync } from '../../redesign/components/Icons.jsx'
import { IconArrowUp } from '../../../../../src/components/Icon.jsx'
import { analysisPreview, fmtRp, overviewData } from '../data.js'
import { ChampAvatar, SkinArt } from './MediaImage.jsx'
import PageHead from './PageHead.jsx'

const EXAMPLE_PROMPT = '灵魂莲华 阿狸；真实伤害 亚索；西部魔影 古拉加斯'

function KpiCard({ code, label, en, value, unit, sub, bar, tone = 'teal', delay = 60 }) {
  return (
    <div className={`cd-kpi-card tone-${tone}`} style={{ '--rd-delay': `${delay}ms` }}>
      <div className="cd-kpi-head">
        <span className="rd-code">{code}</span>
        <span className="cd-kpi-label">{label}</span>
        <span className="rd-meta-mono cd-kpi-en">{en}</span>
      </div>
      <div className="cd-kpi-value">
        {value}
        {unit ? <em>{unit}</em> : null}
      </div>
      <div className="cd-kpi-sub">{sub}</div>
      {bar != null ? (
        <div className="cd-kpi-bar" aria-hidden="true">
          <i style={{ width: `${Math.max(2, Math.min(100, bar))}%` }} />
        </div>
      ) : null}
    </div>
  )
}

function GapGroup({ label, hint, items, tone = 'amber' }) {
  return (
    <div className={`cd-gap-group tone-${tone}`}>
      <div className="cd-gap-group-head">
        <span className="cd-gap-dot" aria-hidden="true" />
        <b>{label}</b>
        <em>{items.length}</em>
      </div>
      <small>{hint}</small>
      <div className="cd-gap-chips">
        {items.length ? (
          items.map((champ) => (
            <span className="cd-gap-chip" key={champ.id} title={champ.name}>
              <ChampAvatar id={champ.id} icon={champ.icon} name={champ.name} size={22} />
              <span>{champ.name}</span>
            </span>
          ))
        ) : (
          <span className="cd-gap-none">无</span>
        )}
      </div>
    </div>
  )
}

function GapPanel({ data }) {
  const { tiers, gaps } = data
  return (
    <Panel
      code="O2"
      title="收藏缺口"
      en="COLLECTION GAPS"
      className="cd-panel-gaps"
      delay={240}
      meta={<span className="rd-chip is-line">重点英雄样本</span>}
    >
      <div className="cd-gap-section">
        <div className="cd-section-label">
          <span>稀有度覆盖</span>
          <small>TIER COVERAGE</small>
        </div>
        <div className="cd-tier-list">
          {tiers.map((tier, index) => (
            <div className="cd-tier-row" key={tier.key} style={{ '--rd-i': index }}>
              <span className={`cd-rarity-badge tone-${tier.tone}`}>{tier.label}</span>
              <div className="cd-tier-track">
                <i className={`tone-${tier.tone}`} style={{ width: `${tier.total ? Math.max(tier.owned ? 4 : 0, tier.rate * 100) : 0}%` }} />
              </div>
              <span className="cd-tier-num">
                <b>{tier.owned}</b>
                <em>/ {tier.total}</em>
              </span>
            </div>
          ))}
        </div>
      </div>

      <div className="cd-gap-section">
        <div className="cd-section-label">
          <span>缺口英雄</span>
          <small>CHAMPIONS TO FILL</small>
        </div>
        <div className="cd-gap-groups">
          <GapGroup label="零皮肤英雄" hint="已拥有 · 尚无皮肤" items={gaps.zeroSkin} tone="amber" />
          <GapGroup label="无史诗及以上" hint="最高仅普通 / 稀有" items={gaps.noEpic} tone="coral" />
          <GapGroup label="无传说及以上" hint="缺少高阶藏品" items={gaps.noLegend} tone="violet" />
        </div>
      </div>
    </Panel>
  )
}

function MainChampionsPanel({ data }) {
  return (
    <Panel
      code="O3"
      title="常玩英雄"
      en="MAIN CHAMPIONS"
      className="cd-panel-mains"
      delay={300}
      meta={
        <>
          <span className="rd-chip is-line">按综合熟练度排序</span>
          <span className="rd-meta-mono">TOP {data.mainChampions.length}</span>
        </>
      }
    >
      <div className="cd-main-list">
        {data.mainChampions.map((champ, index) => {
          const skinLabel = champ.totalSkins ? `${champ.ownedSkinCount}/${champ.totalSkins} 皮肤` : '目录 0 皮肤'
          return (
            <div className="cd-main-row" key={champ.id} style={{ '--rd-i': index }}>
              <span className="cd-main-rank">{String(index + 1).padStart(2, '0')}</span>
              <ChampAvatar id={champ.id} icon={champ.icon} name={champ.name} size={38} />
              <div className="cd-main-id">
                <b>{champ.name}</b>
                <span>
                  Lv.{champ.level} · {champ.games} 场 · 胜率 {champ.winRate}%
                </span>
              </div>
              <div className="cd-main-skins">
                <div className="cd-main-thumbs">
                  {champ.thumbs.length ? (
                    champ.thumbs.map((skin) => (
                      <span
                        key={skin.id}
                        className={`cd-mini-skin tone-${skin.tone}${skin.owned ? ' is-owned' : ' is-missing'}`}
                        title={`${skin.name}${skin.owned ? ' · 已拥有' : ' · 未拥有'}`}
                      >
                        <SkinArt src={skin.image} alt={skin.name} fallbackIcon={champ.icon} tone={skin.tone} />
                        {!skin.owned ? <i>缺</i> : null}
                      </span>
                    ))
                  ) : (
                    <span className="cd-no-skin">暂无皮肤</span>
                  )}
                </div>
                <span className={`cd-skin-count${champ.ownedSkinCount === 0 ? ' is-zero' : ''}`}>{skinLabel}</span>
              </div>
            </div>
          )
        })}
      </div>
    </Panel>
  )
}

function PlanComposer({ notify }) {
  const [prompt, setPrompt] = useState('')
  const [error, setError] = useState('')
  const [loading, setLoading] = useState(false)
  const [result, setResult] = useState(null)
  const timerRef = useRef(0)

  useEffect(() => () => window.clearTimeout(timerRef.current), [])

  const submit = () => {
    if (loading) return
    if (!prompt.trim()) {
      setError('先输入想比较的皮肤名，或点「填入示例」后再生成建议。')
      return
    }
    setError('')
    setResult(null)
    setLoading(true)
    timerRef.current = window.setTimeout(() => {
      setLoading(false)
      setResult(analysisPreview)
      notify('示例分析已生成')
    }, 720)
  }

  const summary = analysisPreview.summary

  return (
    <Panel
      code="O4"
      title="AI 选皮肤顾问"
      en="PLAN COMPOSER"
      className="cd-panel-composer"
      delay={380}
      meta={
        <>
          <span className="rd-chip is-line">MOCK ANALYSIS</span>
          <span className="rd-meta-mono">示例模型 · 不写入方案库</span>
        </>
      }
    >
      <div className="cd-composer">
        <div className="cd-composer-head">
          <div>
            <span className="rd-eyebrow">DECISION INPUT</span>
            <h3>把想比较的皮肤丢进来，按你的收藏给出分级建议。</h3>
          </div>
          <p className="cd-composer-hint">支持一次输入多款皮肤（用分号或换行分隔），结合已拥有最高档与当前折扣给出 S–D 分级。</p>
        </div>

        <div className={'cd-composer-box' + (error ? ' has-error' : '')}>
          <textarea
            value={prompt}
            onChange={(event) => {
              setPrompt(event.target.value)
              if (error) setError('')
            }}
            placeholder="例如：灵魂莲华 阿狸；真实伤害 亚索；西部魔影 古拉加斯"
            aria-label="输入想比较的皮肤名称"
            rows={3}
          />
          <div className="cd-composer-tools">
            <div className="cd-composer-chips">
              <button type="button" className="cd-ghost-chip" onClick={() => { setPrompt(EXAMPLE_PROMPT); setError('') }}>
                填入示例
              </button>
              <span className="cd-example-text">示例：{EXAMPLE_PROMPT}</span>
            </div>
            <button type="button" className="cd-send-btn" onClick={submit} disabled={loading}>
              {loading ? (
                <>
                  <span className="cd-spin" aria-hidden="true" />
                  分析中…
                </>
              ) : (
                <>
                  生成分级建议
                  <IconArrowUp size={14} />
                </>
              )}
            </button>
          </div>
        </div>

        {error ? (
          <div className="cd-inline-error" role="alert">
            {error}
          </div>
        ) : null}

        {result ? (
          <div className="cd-plan-result">
            <div className="cd-result-head">
              <div>
                <div className="rd-eyebrow">ANALYSIS RESULT <em>//</em> 方案摘要</div>
                <h3>
                  已匹配 {summary.matched} 条 <i aria-hidden="true" /> 合计 {fmtRp(summary.totalPrice)} 点券
                </h3>
              </div>
              <div className="cd-result-tiers" aria-label="分级数量">
                {['S', 'A', 'B', 'C', 'D'].map((tier) => (
                  <span className={`cd-tier-chip tier-${tier.toLowerCase()}`} key={tier}>
                    {tier}
                    <b>{summary.byTier[tier] || 0}</b>
                  </span>
                ))}
                <span className="cd-tier-chip is-skip">
                  跳过<b>{summary.byTier.skip || 0}</b>
                </span>
              </div>
            </div>
            <div className="cd-result-grid">
              {analysisPreview.topItems.map((item, index) => (
                <article className="cd-result-card" key={item.skinId} style={{ '--rd-i': index }}>
                  <div className={`cd-result-thumb tone-${item.tone}`}>
                    <SkinArt src={item.image} alt={item.skinName} fallbackIcon={item.championIcon} tone={item.tone} />
                    <span className={`cd-tier-chip tier-${item.tier.toLowerCase()}`}>{item.tier}</span>
                  </div>
                  <div className="cd-result-info">
                    <b>{item.skinName}</b>
                    <p>{item.reason}</p>
                    <span className="cd-result-price">
                      {item.price?.rp != null ? `${fmtRp(item.price.rp)} 点券` : '非直售 / 收藏向'}
                    </span>
                  </div>
                </article>
              ))}
            </div>
            <div className="cd-result-foot">
              <span>未匹配 {summary.unresolved} 条：至臻 阿狸 2024</span>
              <span>已拥有跳过 {summary.byTier.skip || 0} 条</span>
              <span className="cd-result-foot-note">示例数据 · 不写入方案库</span>
            </div>
          </div>
        ) : null}
      </div>
    </Panel>
  )
}

export default function OverviewView({ onAction, notify }) {
  const data = overviewData

  return (
    <div className="cd-page cd-overview-page">
      <PageHead
        code="OVERVIEW"
        en="COLLECTION COMMAND"
        title="收藏总览"
        meta={<p>从收藏完成度、缺口英雄到常玩英雄，一屏定位下一步补哪款皮肤；底部输入想比较的皮肤生成分级建议。</p>}
        actions={
          <button type="button" className="rd-action-btn is-primary" onClick={() => onAction('同步藏品')}>
            <IconSync />
            <span>同步藏品</span>
          </button>
        }
        strip={[
          { label: '召唤师', value: `${data.summoner.gameName}#${data.summoner.tagLine}` },
          { label: '藏品目录', value: `${data.stats.skinTotal.toLocaleString('en-US')} 款皮肤` },
          { label: '英雄名册', value: `${data.stats.championTotal} 位英雄` },
          { label: '数据源', value: '示例快照 · 本地只读' },
        ]}
      />

      <div className="cd-kpi-row">
        <KpiCard
          code="K1"
          label="皮肤收藏率"
          en="SKIN RATE"
          tone="teal"
          delay={80}
          value={<AnimatedNumber value={data.stats.skinRate * 100} duration={820} delay={160} format={(v) => v.toFixed(1)} />}
          unit="%"
          sub={
            <>
              已拥有 <b>{data.stats.skinOwned}</b> / {data.stats.skinTotal.toLocaleString('en-US')} 款皮肤
            </>
          }
          bar={data.stats.skinRate * 100}
        />
        <KpiCard
          code="K2"
          label="英雄覆盖"
          en="HERO COVERAGE"
          tone="blue"
          delay={140}
          value={<AnimatedNumber value={data.stats.championOwned} duration={820} delay={240} format={(v) => String(Math.round(v))} />}
          unit={`/ ${data.stats.championTotal}`}
          sub={`已拥有英雄覆盖 ${(data.stats.championRate * 100).toFixed(1)}%`}
          bar={data.stats.championRate * 100}
        />
        <KpiCard
          code="K3"
          label="零皮肤英雄"
          en="NO-SKIN HEROES"
          tone="amber"
          delay={200}
          value={<AnimatedNumber value={data.gaps.zeroSkin.length} duration={720} delay={340} format={(v) => String(Math.round(v))} />}
          unit="位"
          sub="已拥有英雄中尚无任何皮肤"
        />
        <KpiCard
          code="K4"
          label="高阶缺口"
          en="HIGH-TIER GAP"
          tone="violet"
          delay={260}
          value={<AnimatedNumber value={data.gaps.noLegend.length} duration={720} delay={420} format={(v) => String(Math.round(v))} />}
          unit="位"
          sub={`无传说及以上皮肤 · 其中 ${data.gaps.noEpic.length} 位无史诗+`}
        />
      </div>

      <div className="cd-overview-grid">
        <GapPanel data={data} />
        <MainChampionsPanel data={data} />
      </div>

      <PlanComposer notify={notify} />
    </div>
  )
}
