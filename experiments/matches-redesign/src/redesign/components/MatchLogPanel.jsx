import Panel from './Panel.jsx'
import MatchRow from './MatchRow.jsx'
import { IconArrowRight } from './Icons.jsx'

export default function MatchLogPanel({ dash, assets, loadDetail, onOpenArchive }) {
  const rows = dash.gamesAll.slice(0, 6)

  return (
    <Panel
      code="M6"
      title="对局日志"
      en="MATCH LOG"
      className="rd-panel-log"
      delay={460}
      meta={
        <>
          <span className="rd-chip is-line">RECENT {rows.length}</span>
          <button type="button" className="rd-more-btn" onClick={onOpenArchive}>
            <span>全部对局档案</span>
            <IconArrowRight size={13} />
          </button>
        </>
      }
    >
      <div className="rd-log-list" role="list">
        {rows.map((game, index) => (
          <MatchRow
            key={game.gameId}
            game={game}
            index={index}
            assets={assets}
            selfPuuid={dash.meta?.puuid}
            loadDetail={loadDetail}
          />
        ))}
        {!rows.length ? <div className="rd-empty-line">当前模式下没有可展示的对局。</div> : null}
      </div>
      <div className="rd-log-foot">
        <span>点击任意对局展开 10 人复盘记分板 · 卡片展示双方阵容、双招/符文、KDA、伤害、补兵、装备与标签</span>
        <span className="rd-log-foot-note">逐局数据来自本地对局库快照 · 不发起网络请求</span>
      </div>
    </Panel>
  )
}
