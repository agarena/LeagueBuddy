import { useEffect, useRef, useState } from 'react'
import {
  championOf,
  fmtDateTime,
  formatClock,
  formatExtremeNumber,
  matchQueueLabel,
  matchTagColor,
} from '../data.js'
import { IconChevron } from './Icons.jsx'
import MatchDetail, { MatchDetailSkeleton } from './MatchDetail.jsx'

const MIN_DETAIL_LOAD_MS = 260

export default function MatchRow({ game, index = 0, assets, selfPuuid, loadDetail, compact = false }) {
  const [expanded, setExpanded] = useState(false)
  const [state, setState] = useState({ status: 'idle', detail: null, error: '' })
  const tokenRef = useRef(0)
  const champ = championOf(assets, game.championId)
  const kp = Math.round((Number(game.killParticipation) || 0) * 100)
  const damageShare = Math.round(Number(game.damageShare) || 0)
  const tags = (game.tags || []).slice(0, 2)
  const extraTags = Math.max(0, (game.tags || []).length - 2)

  useEffect(() => () => {
    tokenRef.current += 1
  }, [])

  const beginLoad = () => {
    const token = ++tokenRef.current
    setState({ status: 'loading', detail: null, error: '' })
    const startedAt = typeof performance !== 'undefined' ? performance.now() : Date.now()
    Promise.resolve()
      .then(() => loadDetail(game.gameId))
      .then(async (detail) => {
        const elapsed = (typeof performance !== 'undefined' ? performance.now() : Date.now()) - startedAt
        if (elapsed < MIN_DETAIL_LOAD_MS) await new Promise((resolve) => setTimeout(resolve, MIN_DETAIL_LOAD_MS - elapsed))
        if (token !== tokenRef.current) return
        setState({ status: 'ready', detail, error: '' })
      })
      .catch((error) => {
        if (token !== tokenRef.current) return
        setState({ status: 'error', detail: null, error: error?.message || '详情读取失败' })
      })
  }

  const toggle = () => {
    if (expanded) {
      setExpanded(false)
      return
    }
    setExpanded(true)
    if (state.status === 'idle' || state.status === 'error') beginLoad()
  }

  const retry = () => beginLoad()

  return (
    <div
      className={
        'rd-match' +
        (expanded ? ' is-open' : '') +
        (game.win ? ' is-win' : ' is-loss') +
        (compact ? ' is-compact' : '')
      }
      style={{ '--rd-i': index }}
    >
      <button type="button" className="rd-match-row" onClick={toggle} aria-expanded={expanded}>
        <span className="rd-match-result">
          <b>{game.win ? '胜' : '负'}</b>
          <small>{game.win ? 'WIN' : 'LOSS'}</small>
        </span>

        <span className="rd-match-champ">
          <img
            className="rd-match-champ-img"
            src={champ.icon}
            alt=""
            loading="lazy"
            draggable={false}
            onError={(event) => {
              event.currentTarget.style.visibility = 'hidden'
            }}
          />
          <span className="rd-match-champ-text">
            <b title={champ.name}>{champ.name}</b>
            <small title={matchQueueLabel(game)}>{matchQueueLabel(game)}</small>
          </span>
        </span>

        <span className="rd-match-kda">
          <b>
            {game.kills}
            <i>/</i>
            {game.deaths}
            <i>/</i>
            {game.assists}
          </b>
          <small>
            KDA {Number(game.kda || 0).toFixed(2)} · 参团 {kp}%
          </small>
        </span>

        <span className="rd-match-dmg">
          <span className="rd-match-dmg-top">
            <b>{damageShare}%</b>
            <small>{formatExtremeNumber(game.damageDealt)} 伤害</small>
          </span>
          <span className="rd-match-dmg-bar" aria-hidden="true">
            <i style={{ width: `${Math.min(100, (Number(game.damageShare) || 0) * 2.5)}%` }} />
          </span>
          <small>{game.gameMode === 'CLASSIC' && game.cs != null ? `补刀 ${game.cs}` : `时长 ${formatClock(game.durationSec)}`}</small>
        </span>

        <span className="rd-match-meta">
          <b>{formatClock(game.durationSec)}</b>
          <small>{fmtDateTime(game.creation)}</small>
        </span>

        <span className="rd-match-tags">
          {tags.map((tag, tagIndex) => (
            <span key={`${tag.label}-${tagIndex}`} className={`rd-tag is-${matchTagColor(tag, tagIndex)}`} title={tag.content || undefined}>
              {tag.label}
            </span>
          ))}
          {extraTags > 0 ? <span className="rd-tag is-more">+{extraTags}</span> : null}
        </span>

        <span className="rd-match-chevron" aria-hidden="true">
          <IconChevron className={expanded ? 'is-open' : ''} />
        </span>
      </button>

      <div className="rd-match-expand" aria-hidden={!expanded}>
        <div className="rd-match-expand-inner">
          {expanded || state.status !== 'idle' ? (
            state.status === 'loading' ? (
              <MatchDetailSkeleton />
            ) : state.status === 'error' ? (
              <div className="rd-detail-error" role="alert">
                <span>对局详情读取失败：{state.error}</span>
                <button type="button" className="rd-mini-btn" onClick={retry}>
                  重试
                </button>
              </div>
            ) : state.status === 'ready' ? (
              <MatchDetail detail={state.detail} assets={assets} selfPuuid={selfPuuid} />
            ) : null
          ) : null}
        </div>
      </div>
    </div>
  )
}
