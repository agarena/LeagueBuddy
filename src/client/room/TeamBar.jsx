// 底部「队伍合体」：当前房间成员一起组队的战绩。只统计本人参加过的对局，所以临时加进来的路人显示 0 场。
import { ChampIcon, championNameOf } from '../ui.jsx'
import { pctText, relativeTime, wrClass } from '../../lib/playerCardStats.js'
import { queueLabel } from '../../lib/matchStats.js'

const shortName = (name) => String(name || '').split('#')[0]

export default function TeamBar({ synergy, loading, error, scopeLabel, memberCount, assets, now }) {
  const data = synergy && !loading ? synergy : (synergy || null)
  const games = data ? Number(data.togetherGames) || 0 : 0
  const note = (text) => (
    <div className="lb-team-note">
      <div className="lb-team-title"><span className="dot" />队伍合体战绩 · {scopeLabel}</div>
      {text}
    </div>
  )

  let summary
  if (memberCount < 2) summary = note(<>邀请好友一起排，这里会显示你们<b>一起组队的战绩</b>。</>)
  else if (loading && !data) summary = note('正在统计队伍合体战绩…')
  else if (error) summary = note(`队伍合体战绩读取失败：${error}`)
  else if (!games) {
    summary = note(<>房间里还没有人陪你一起打过{scopeLabel}。<b>一起打过的对局会自动出现在这里</b>（只统计有你在的对局）。</>)
  }

  const pairs = data && Array.isArray(data.pairs) ? data.pairs.filter((p) => p.games > 0).slice(0, 4) : []
  const recent = data && Array.isArray(data.recentTogether) ? data.recentTogether.slice(0, 3) : []
  const full = data && data.fullTeam ? data.fullTeam : null

  return (
    <footer className="lb-team" aria-label="队伍合体战绩">
      {summary ? summary : (
        <div>
          <div className="lb-team-title"><span className="dot" />队伍合体战绩 · {scopeLabel}</div>
          <div className="lb-team-big">
            <span className={'lb-fig wr ' + wrClass(data.togetherWinRate)} title={`只统计有你参加、且至少两名房间成员同队的对局（共 ${data.memberCount} 名房间成员）`}>{pctText(data.togetherWinRate)}</span>
            <div className="meta">
              <b>{games}</b> 场一起组队（≥2 人）
              <br />
              {memberCount >= 5
                ? (full && full.games ? <>5 人齐：{full.games} 场 · {pctText(full.winRate)}</> : '5 人齐：还没有过')
                : `房间 ${memberCount} 人 · 5 人齐的战绩要满 5 人房才统计`}
            </div>
          </div>
        </div>
      )}
      <div className="lb-pairs">
        {pairs.map((pair) => (
          <span key={pair.a + '|' + pair.b} className="lb-pair" title={`${pair.aName} + ${pair.bName}：${pair.games} 场，${pair.wins} 胜`}>
            <b>{shortName(pair.aName)}</b>+<b>{shortName(pair.bName)}</b>
            <span className={'lb-fig ' + wrClass(pair.winRate)}>{pctText(pair.winRate)}</span>
            <i>{pair.games} 场</i>
          </span>
        ))}
      </div>
      <div className="lb-together">
        {recent.map((game) => (
          <div key={game.gameId} className="tg" title={`${game.members.length} 人一起 · ${queueLabel(game.queueId)} · ${game.win ? '胜利' : '失败'}`}>
            <span className={'res ' + (game.win ? 'w' : 'l')}>{game.win ? '胜' : '负'}</span>
            <span className="champs">
              {game.members.map((mate) => (
                <ChampIcon key={mate.puuid} id={mate.championId} size={20} title={`${shortName(mate.name)} · ${championNameOf(assets, mate.championId)}`} />
              ))}
            </span>
            <span>{game.members.length} 人 · {queueLabel(game.queueId)}</span>
            <span className="time">{relativeTime(game.creation, now)}</span>
          </div>
        ))}
      </div>
    </footer>
  )
}
