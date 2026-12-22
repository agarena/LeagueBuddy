// 房间右上角的两个赛前自动化开关（自动接受对局 / 自动开始匹配），等待时长在设置页配置。
export default function AutomationSwitches({ automation, onChange }) {
  const auto = automation || {}
  const toggle = (key, value) => {
    if (typeof onChange === 'function') onChange({ [key]: value })
  }
  const items = [
    { key: 'autoAccept', label: '自动接受', title: '匹配成功后自动接受对局（等待时间在设置里配置）' },
    { key: 'autoStartMatchmaking', label: '自动开始匹配', title: '成为房主且队伍就绪后自动开始匹配（等待时间在设置里配置）' },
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
          className={'lb-switch' + (auto[item.key] ? ' on' : '')}
          onClick={() => toggle(item.key, !auto[item.key])}
        >
          <i aria-hidden="true" />
          {item.label}
        </button>
      ))}
    </div>
  )
}
