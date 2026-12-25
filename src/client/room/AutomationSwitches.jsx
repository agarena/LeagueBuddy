// 房间右上角的两个赛前自动化开关（自动接受对局 / 自动开始匹配），等待时长在设置页配置。
export default function AutomationSwitches({ automation, onChange, autoStartPause }) {
  const auto = automation || {}
  const pauseReason = (autoStartPause && autoStartPause.reason) || ''
  const declinedPause = pauseReason === 'declined' || pauseReason === 'cancelled'
  const toggle = (key, value) => {
    if (typeof onChange === 'function') onChange({ [key]: value })
  }
  const items = [
    { key: 'autoAccept', label: '自动接受', title: '匹配成功后自动接受对局（等待时间在设置里配置）' },
    {
      key: 'autoStartMatchmaking',
      label: '自动开始匹配',
      title: declinedPause
        ? (pauseReason === 'cancelled'
          ? '已退出匹配，自动匹配已临时暂停；开关仍保持开启，下次开始匹配后恢复'
          : '你手动拒绝了上一场对局，自动匹配已临时暂停；开关仍保持开启，下次开始匹配后恢复')
        : '成为房主且队伍就绪后自动开始匹配（等待时间在设置里配置）',
      note: declinedPause ? (pauseReason === 'cancelled' ? '已退出匹配 · 临时停止' : '手动拒绝 · 临时停止') : '',
    },
    {
      key: 'queueMusic',
      label: '匹配音乐',
      title: '开启时匹配中播放客户端音乐；关闭后匹配中自动静音客户端（停掉匹配中循环音乐），匹配结束自动恢复',
    },
  ]
  return (
    <div className="lb-switches" role="group" aria-label="赛前自动化">
      {items.map((item) => (
        <button
          key={item.key}
          type="button"
          role="switch"
          aria-checked={!!auto[item.key]}
          aria-label={item.label}
          title={item.title}
          className={'lb-switch' + (auto[item.key] ? ' on' : '') + (item.note ? ' is-paused' : '')}
          onClick={() => toggle(item.key, !auto[item.key])}
        >
          <i aria-hidden="true" />
          {item.label}
          {item.note ? <em className="lb-switch-note">{item.note}</em> : null}
        </button>
      ))}
    </div>
  )
}
