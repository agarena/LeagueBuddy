import { useEffect, useState } from 'react'
import { IconRefresh } from '../components/Icon.jsx'

const CAT_LABEL = { free: '免费', low: '低价抽奖' }

function leftText(days) {
  if (days == null) return '长期'
  if (days <= 0) return '今天结束'
  if (days === 1) return '明天结束'
  return days + ' 天后结束'
}

export default function ActivityPage() {
  const [loading, setLoading] = useState(true)
  const [data, setData] = useState(null)
  const [err, setErr] = useState(null)

  function load(force) {
    if (!window.lol || !window.lol.activities) {
      setErr('活动接口不可用')
      setLoading(false)
      return
    }
    setLoading(true)
    setErr(null)
    window.lol
      .activities(!!force)
      .then((r) => {
        if (r && r.ok) setData(r.data)
        else setErr((r && r.error) || '活动读取失败')
        setLoading(false)
      })
      .catch((e) => {
        setErr(e.message || '活动读取失败')
        setLoading(false)
      })
  }

  useEffect(() => {
    load(false)

    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [])

  const items = (data && data.items) || []
  const updated = data && data.fetchedAt ? new Date(data.fetchedAt) : null

  return (
    <div className="act-page">
      <header className="act-head">
        <div>
          <h2>活动</h2>
          <p>国服当前可参与的免费与低价皮肤活动，数据来自官方活动中心。</p>
        </div>
        <div className="act-head-side">
          {updated ? (
            <span className="act-updated">
              更新于{' '}
              {updated.toLocaleTimeString('zh-CN', { hour: '2-digit', minute: '2-digit' })}
            </span>
          ) : null}
          <button className="act-refresh" onClick={() => load(true)} disabled={loading}>
            <IconRefresh size={14} />
            {loading ? '读取中' : '刷新'}
          </button>
        </div>
      </header>

      <div className="act-summary">
        <span className="act-sum-item free">
          <b>{data ? data.freeCount : '-'}</b> 个免费
        </span>
        <span className="act-sum-item low">
          <b>{data ? data.lowCount : '-'}</b> 个低价抽奖
        </span>
        <span className="act-sum-tip">活动规则与奖励以官方页面为准</span>
      </div>

      <div className="act-scroll">
        {err ? (
          <div className="act-state">
            <p>{err}</p>
            <button className="act-retry" onClick={() => load(true)}>
              重试
            </button>
          </div>
        ) : null}

        {!err && loading && !data ? <div className="act-state">正在读取官方活动列表…</div> : null}

        {!err && data && !items.length ? (
          <div className="act-state">当前没有进行中的免费或低价皮肤活动</div>
        ) : null}

        <div className="act-grid">
          {items.map((a) => (
            <article key={a.id} className={'act-card ' + a.category}>
              <div
                className="act-media"
                style={a.image ? { backgroundImage: `url("${a.image}")` } : undefined}
              >
                <span className={'act-badge ' + a.category}>{CAT_LABEL[a.category]}</span>
                <span className="act-left">{leftText(a.daysLeft)}</span>
              </div>
              <div className="act-body">
                <h3 title={a.name}>{a.name}</h3>
                <p title={a.desc}>{a.desc || '暂无活动说明'}</p>
                <div className="act-foot">
                  <span className="act-date">
                    {a.begin} ~ {a.end}
                  </span>
                  <button className="act-go" onClick={() => window.lol.openExternal(a.url)}>
                    去参与
                  </button>
                </div>
              </div>
            </article>
          ))}
        </div>
      </div>
    </div>
  )
}
